import DeliciousKit
import Foundation
import Observation

/// App state: the saved feeds, the link being resolved, and the feed on screen.
@MainActor
@Observable
final class AppModel {
    private(set) var feeds: [Feed]
    var presented: Feed?
    private(set) var isResolving = false
    private(set) var resolvingHost: String?
    var errorMessage: String?

    private let store: LibraryStore
    private let defaults: UserDefaults
    private var task: Task<Void, Never>?

    init(store: LibraryStore = .appDefault(), defaults: UserDefaults = .standard) {
        self.store = store
        self.defaults = defaults
        self.feeds = store.load()
    }

    // MARK: Opening links

    /// Finds the link in whatever was typed or pasted and opens it full screen.
    func open(text: String) {
        guard let url = URLInput.extract(from: text) else {
            errorMessage = ResolveError.invalidURL.errorDescription
            return
        }
        open(url: url)
    }

    func open(url: URL) {
        task?.cancel()
        errorMessage = nil
        isResolving = true
        resolvingHost = url.host.map(URLInput.displayHost)
        let resolver = makeResolver()
        task = Task { [weak self] in
            do {
                let resolved = try await resolver.resolve(url)
                guard let self, !Task.isCancelled else { return }
                let (feeds, feed) = LibraryOps.upsert(resolved, into: self.feeds, now: Date())
                self.feeds = feeds
                self.persist()
                self.isResolving = false
                self.presented = feed
            } catch {
                guard let self, !Task.isCancelled else { return }
                self.isResolving = false
                self.errorMessage = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
            }
        }
    }

    func cancelResolving() {
        task?.cancel()
        task = nil
        isResolving = false
    }

    /// `delicious://open?url=https://…`, or any text after `delicious://`.
    func handleDeepLink(_ url: URL) {
        if url.scheme?.lowercased() == "delicious" {
            let comps = URLComponents(url: url, resolvingAgainstBaseURL: false)
            if let inner = comps?.queryItems?.first(where: { $0.name == "url" })?.value {
                open(text: inner)
            } else {
                let rest = url.absoluteString.replacingOccurrences(of: "delicious://", with: "", options: [.caseInsensitive, .anchored])
                open(text: rest.removingPercentEncoding ?? rest)
            }
        } else {
            open(url: url)
        }
    }

    // MARK: Library

    func play(_ feed: Feed) {
        feeds = LibraryOps.touch(feed.id, in: feeds, now: Date())
        persist()
        presented = feeds.first(where: { $0.id == feed.id }) ?? feed
    }

    func refresh(_ feed: Feed) {
        open(url: feed.sourceURL)
    }

    func remove(_ feed: Feed) {
        feeds = LibraryOps.remove(feed.id, from: feeds)
        persist()
    }

    func removeAll() {
        feeds = []
        persist()
    }

    func setLastIndex(_ index: Int, for feedID: UUID) {
        guard feeds.first(where: { $0.id == feedID })?.lastIndex != index else { return }
        feeds = LibraryOps.setLastIndex(index, feedID: feedID, in: feeds)
        persist()
    }

    private func persist() {
        try? store.save(feeds)
    }

    // MARK: Resolver

    private func makeResolver() -> FeedResolver {
        let http = URLSessionHTTPClient()
        let useServer = defaults.object(forKey: Settings.serverParsingKey) as? Bool ?? Settings.serverParsingDefault
        return FeedResolver(http: http, server: useServer ? Self.serverAPI(http: http) : nil)
    }

    static func serverAPI(http: HTTPClient) -> DeliciousAPI? {
        let info = Bundle.main.infoDictionary
        guard let endpoint = (info?["DLAPIEndpoint"] as? String).flatMap(URL.init(string:)), endpoint.host != nil else { return nil }
        return DeliciousAPI(endpoint: endpoint, publishableKey: info?["DLAPIKey"] as? String ?? "", http: http)
    }
}
