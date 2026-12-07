import DeliciousKit
import Foundation
import Observation

/// State of the generated feed: the posts loaded so far, likes on this iPhone (which fill Saved),
/// and engagement waiting to be sent. The server ranks each page from this iPhone's likes and watching.
@MainActor
@Observable
final class GeneratedModel {
    private(set) var posts: [Post] = []
    private(set) var isLoading = false
    private(set) var reachedEnd = false
    private(set) var errorMessage: String?
    /// Liked post ids, newest first.
    private(set) var likedIDs: [String]
    /// The liked posts themselves, for Saved.
    private(set) var savedPosts: [Post] = []
    private(set) var savedLoaded = false
    private(set) var savedError: String?
    /// Whether videos are behind the paywall for this iPhone, as the server last said.
    private(set) var access = Access()

    var liked: Set<String> { Set(likedIDs) }

    /// What this session has shown about the viewer's taste, learned on the spot.
    @ObservationIgnored private(set) var session = SessionTaste()
    /// Index of the post on screen in the feed; everything after it can be re-ranked.
    @ObservationIgnored var currentIndex = 0

    @ObservationIgnored private var batcher = EventBatcher()
    @ObservationIgnored private var flushTask: Task<Void, Never>?
    @ObservationIgnored private let api: GeneratedAPI?
    @ObservationIgnored private let defaults: UserDefaults

    static let likedKey = "delicious.liked"
    static let deviceKey = "delicious.deviceId"

    init(api: GeneratedAPI? = GeneratedModel.defaultAPI(), defaults: UserDefaults = .standard) {
        self.api = api
        self.defaults = defaults
        self.likedIDs = defaults.stringArray(forKey: Self.likedKey) ?? []
    }

    nonisolated static func defaultAPI() -> GeneratedAPI? {
        guard let raw = Bundle.main.infoDictionary?["DLAppEndpoint"] as? String,
              let url = URL(string: raw), url.host != nil else { return nil }
        return GeneratedAPI(base: url, http: URLSessionHTTPClient(timeout: 30))
    }

    /// Anonymous id for this install, so the admin page can count viewers.
    var deviceID: String {
        if let id = defaults.string(forKey: Self.deviceKey) { return id }
        let id = "ios-" + UUID().uuidString.lowercased()
        defaults.set(id, forKey: Self.deviceKey)
        return id
    }

    // MARK: Loading

    func loadMore() async {
        guard let api, !isLoading, !reachedEnd else { return }
        isLoading = true
        defer { isLoading = false }
        do {
            let page = try await api.feed(deviceID: deviceID, exclude: posts.map(\.id))
            if let a = page.access { setAccess(a) }
            let before = posts.count
            // New posts, or once everything's been seen, earlier ones coming round again.
            posts = curated(PostList.extending(posts, with: page.posts))
            // Only "the end" when there are no posts at all yet; otherwise the feed never ends.
            reachedEnd = page.nextBefore == nil && posts.isEmpty
            errorMessage = nil
            if posts.count == before, !posts.isEmpty { retrySoon() }
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
            if !posts.isEmpty { retrySoon() }
        }
    }

    /// Nothing to add right now (only posts just seen, or no connection): try again shortly.
    /// The spinner at the end of the feed stays meanwhile.
    @ObservationIgnored private var retryTask: Task<Void, Never>?
    private func retrySoon() {
        guard retryTask == nil else { return }
        retryTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 15_000_000_000)
            self?.retryTask = nil
            await self?.loadMore()
        }
    }

    /// Starts again with a fresh ranking.
    func reload() async {
        reachedEnd = false
        let old = posts
        posts = []
        await loadMore()
        if posts.isEmpty, errorMessage != nil { posts = old }
    }

    // MARK: Likes

    func isLiked(_ post: Post) -> Bool { likedIDs.contains(post.id) }

    /// A like saves the post and tells the server straight away, so the next page reflects it.
    func setLiked(_ on: Bool, for post: Post) {
        guard on != isLiked(post) else { return }
        if on {
            likedIDs.insert(post.id, at: 0)
            savedPosts.removeAll { $0.id == post.id }
            savedPosts.insert(post, at: 0)
        } else {
            likedIDs.removeAll { $0 == post.id }
            savedPosts.removeAll { $0.id == post.id }
        }
        defaults.set(likedIDs, forKey: Self.likedKey)
        track(post, EngagementEvent(postID: post.id, type: on ? .like : .unlike))
    }

    func clearLikes() {
        likedIDs = []
        savedPosts = []
        defaults.removeObject(forKey: Self.likedKey)
    }

    /// Fetches the liked posts for Saved, newest like first.
    func loadSaved() async {
        guard let api else { savedLoaded = true; return }
        let ids = likedIDs
        do {
            let found = try await api.posts(ids: ids, deviceID: deviceID)
            // Likes made while the request was out stay, in their place.
            let byID = Dictionary(found.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
            let known = Dictionary(savedPosts.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
            savedPosts = likedIDs.compactMap { byID[$0] ?? known[$0] }
            savedError = nil
        } catch {
            savedError = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        }
        savedLoaded = true
    }

    // MARK: Paywall

    /// When the paywall is on and this iPhone hasn't paid, videos come as stills with a play button.
    func isLocked(_ post: Post) -> Bool { post.videoURL == nil && access.isLocked }

    func startPayment() async throws -> Payment {
        guard let api else { throw GeneratedError.server("Payments aren't available right now.") }
        return try await api.startPayment(deviceID: deviceID)
    }

    func checkPayment(_ payment: Payment) async throws -> Payment {
        guard let api else { throw GeneratedError.server("Payments aren't available right now.") }
        let checked = try await api.checkPayment(id: payment.id, deviceID: deviceID)
        if let a = checked.access { setAccess(a) }
        return checked
    }

    /// Once paid, the posts already loaded get their videos.
    private func setAccess(_ a: Access) {
        let unlocked = access.isLocked && !a.isLocked
        access = a
        if unlocked { Task { await unlockLoaded() } }
    }

    private func unlockLoaded() async {
        guard let api else { return }
        let ids = Array(Set(posts.map(\.id)).union(savedPosts.map(\.id)))
        guard !ids.isEmpty, let found = try? await api.posts(ids: ids, deviceID: deviceID) else { return }
        let byID = Dictionary(found.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        func fill(_ p: Post) -> Post {
            guard p.videoURL == nil, let f = byID[p.id], f.videoURL != nil else { return p }
            var copy = p
            copy.videoURL = f.videoURL
            copy.kind = f.kind
            copy.hasVideo = true
            return copy
        }
        posts = posts.map(fill)
        savedPosts = savedPosts.map(fill)
    }

    // MARK: Curation

    /// Records an interaction: sent to the server (unless `localOnly`, for voice plays, which the
    /// server logs itself) and learned here at once, then the posts after the one on screen are
    /// re-ranked so the next swipes reflect it. Strong signals also fetch fresh candidates.
    func track(_ post: Post, _ event: EngagementEvent, localOnly: Bool = false) {
        if !localOnly { record(event) }
        session.learn(event.type, traits: post.traits, valueMs: event.valueMs, durationMs: event.durationMs)
        guard event.type != .view else { return }
        posts = curated(posts)
        let strong: Set<EngagementEvent.Kind> = [.like, .unlike, .share, .audio, .notInterested]
        if strong.contains(event.type) {
            flush()
            Task { await loadMore() }
        }
    }

    private func curated(_ list: [Post]) -> [Post] {
        let start = min(currentIndex + 1, list.count)
        return Array(list[..<start]) + session.rerank(Array(list[start...]), seed: deviceID, offset: start)
    }

    // MARK: Engagement

    func record(_ event: EngagementEvent) {
        batcher.add(event)
        if batcher.isFull {
            flush()
        } else if flushTask == nil {
            flushTask = Task { [weak self] in
                try? await Task.sleep(nanoseconds: 10_000_000_000)
                self?.flushTask = nil
                self?.flush()
            }
        }
    }

    /// Sends everything pending (also called when the app goes to the background).
    func flush() {
        flushTask?.cancel()
        flushTask = nil
        guard let api else { return }
        let batches = batcher.drain()
        guard !batches.isEmpty else { return }
        let device = deviceID
        Task.detached {
            for batch in batches { try? await api.send(batch, deviceID: device) }
        }
    }

    // MARK: Voice

    func voice(for post: Post) async throws -> GeneratedAPI.Voice {
        guard let api else { throw GeneratedError.server("Voice isn't available right now.") }
        return try await api.voice(postID: post.id, deviceID: deviceID)
    }
}
