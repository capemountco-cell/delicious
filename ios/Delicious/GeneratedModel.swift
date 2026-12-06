import DeliciousKit
import Foundation
import Observation

/// State of the generated feed: the posts loaded so far, likes on this iPhone, and engagement
/// waiting to be sent.
@MainActor
@Observable
final class GeneratedModel {
    private(set) var posts: [Post] = []
    private(set) var isLoading = false
    private(set) var reachedEnd = false
    private(set) var errorMessage: String?
    private(set) var liked: Set<String>

    @ObservationIgnored private var nextBefore: String?
    @ObservationIgnored private var batcher = EventBatcher()
    @ObservationIgnored private var flushTask: Task<Void, Never>?
    @ObservationIgnored private let api: GeneratedAPI?
    @ObservationIgnored private let defaults: UserDefaults

    static let likedKey = "delicious.liked"
    static let deviceKey = "delicious.deviceId"

    init(api: GeneratedAPI? = GeneratedModel.defaultAPI(), defaults: UserDefaults = .standard) {
        self.api = api
        self.defaults = defaults
        self.liked = Set(defaults.stringArray(forKey: Self.likedKey) ?? [])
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
            let page = try await api.feed(before: nextBefore)
            posts = PostList.appending(page.posts, to: posts)
            nextBefore = page.nextBefore
            reachedEnd = page.nextBefore == nil
            errorMessage = nil
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        }
    }

    /// Starts again from the newest posts.
    func reload() async {
        nextBefore = nil
        reachedEnd = false
        let old = posts
        posts = []
        await loadMore()
        if posts.isEmpty, errorMessage != nil { posts = old }
    }

    // MARK: Likes

    func isLiked(_ post: Post) -> Bool { liked.contains(post.id) }

    func setLiked(_ on: Bool, for post: Post) {
        guard on != isLiked(post) else { return }
        if on { liked.insert(post.id) } else { liked.remove(post.id) }
        defaults.set(Array(liked), forKey: Self.likedKey)
        record(EngagementEvent(postID: post.id, type: on ? .like : .unlike))
    }

    func clearLikes() {
        liked = []
        defaults.removeObject(forKey: Self.likedKey)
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
