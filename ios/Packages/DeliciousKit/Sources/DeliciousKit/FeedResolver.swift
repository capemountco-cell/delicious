import Foundation

public enum ResolveError: LocalizedError, Equatable {
    case invalidURL
    case noVideos
    case http(Int)
    case network(String)

    public var errorDescription: String? {
        switch self {
        case .invalidURL: return "That doesn't look like a link."
        case .noVideos: return "No playable videos were found at that link."
        case .http(let code): return "The site answered with an error (\(code))."
        case .network(let message): return message
        }
    }
}

/// Turns a link into a feed of playable videos.
///
/// It asks the Delicious server first (it caches results and has more room for slow sites), and
/// parses on the device when the server is off, unreachable, or found nothing.
public struct FeedResolver: Sendable {
    public let http: HTTPClient
    public let server: DeliciousAPI?

    public init(http: HTTPClient, server: DeliciousAPI?) {
        self.http = http
        self.server = server
    }

    public func resolve(_ url: URL) async throws -> ResolvedFeed {
        if let server, let feed = try? await server.resolve(url), !feed.videos.isEmpty {
            return feed
        }
        return try await resolveLocally(url)
    }

    public func resolveLocally(_ input: URL) async throws -> ResolvedFeed {
        let url = MediaURL.normalize(input)

        if MediaURL.isDirect(url) {
            return ResolvedFeed(sourceURL: input, title: url.lastPathComponent, videos: [FeedVideo(url: url, title: nil, referer: nil)])
        }

        if let video = RedditResolver.directVideo(for: url) {
            return ResolvedFeed(sourceURL: input, title: "Reddit video", videos: [video])
        }

        if RedditResolver.handles(url) {
            var target = url
            if RedditResolver.needsRedirect(url), let r = try? await http.get(url, headers: ["User-Agent": UserAgent.mobileSafari]) {
                target = r.finalURL
            }
            if let jsonURL = RedditResolver.jsonURL(for: target),
               let r = try? await http.get(jsonURL, headers: ["User-Agent": UserAgent.app, "Accept": "application/json"]),
               r.status == 200 {
                let parsed = RedditResolver.parse(r.data)
                if !parsed.videos.isEmpty {
                    return ResolvedFeed(sourceURL: input, title: parsed.title ?? "Reddit", videos: parsed.videos)
                }
            }
        }

        if let api = XResolver.apiURL(for: url) {
            let parsed = try await fetchJSON(api) { XResolver.parse($0, source: url) }
            if let parsed { return ResolvedFeed(sourceURL: input, title: parsed.title ?? "Post on X", videos: parsed.videos) }
        }

        if let api = StreamableResolver.apiURL(for: url) {
            let parsed = try await fetchJSON(api) { StreamableResolver.parse($0, source: url) }
            if let parsed { return ResolvedFeed(sourceURL: input, title: parsed.title ?? "Streamable", videos: parsed.videos) }
        }

        if let api = TikTokResolver.apiURL(for: url) {
            let parsed = try await fetchJSON(api) { TikTokResolver.parse($0, source: url) }
            if let parsed { return ResolvedFeed(sourceURL: input, title: parsed.title ?? "TikTok", videos: parsed.videos) }
        }

        return try await resolvePage(url, sourceURL: input)
    }

    /// Generic web page: fetch it and look for videos in the markup.
    func resolvePage(_ url: URL, sourceURL: URL) async throws -> ResolvedFeed {
        let result: HTTPResult
        do {
            result = try await http.get(url, headers: [
                "User-Agent": UserAgent.mobileSafari,
                "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.9",
            ])
        } catch {
            throw ResolveError.network(error.localizedDescription)
        }

        // A link without a file extension can still be a video.
        if MediaURL.isVideoContentType(result.contentType) {
            return ResolvedFeed(sourceURL: sourceURL, title: url.lastPathComponent, videos: [FeedVideo(url: result.finalURL)])
        }
        guard (200..<400).contains(result.status) else { throw ResolveError.http(result.status) }

        let html = String(data: result.data, encoding: .utf8) ?? String(data: result.data, encoding: .isoLatin1) ?? ""
        let page = HTMLVideoExtractor.extract(html: html, pageURL: result.finalURL)
        guard !page.videos.isEmpty else { throw ResolveError.noVideos }
        return ResolvedFeed(
            sourceURL: sourceURL,
            title: page.title ?? URLInput.displayHost(url.host ?? "Videos"),
            videos: page.videos
        )
    }

    private func fetchJSON(_ url: URL, parse: (Data) -> (title: String?, videos: [FeedVideo])) async throws -> (title: String?, videos: [FeedVideo])? {
        guard let r = try? await http.get(url, headers: ["User-Agent": UserAgent.app, "Accept": "application/json"]),
              r.status == 200 else { return nil }
        let parsed = parse(r.data)
        return parsed.videos.isEmpty ? nil : parsed
    }
}

/// Client for the `delicious-api` edge function. It carries only the project's publishable key,
/// which is public by design; the server holds every secret.
public struct DeliciousAPI: Sendable {
    public let endpoint: URL
    public let publishableKey: String
    public let http: HTTPClient

    public init(endpoint: URL, publishableKey: String, http: HTTPClient) {
        self.endpoint = endpoint
        self.publishableKey = publishableKey
        self.http = http
    }

    struct Response: Decodable {
        struct Video: Decodable {
            var url: String
            var title: String?
            var poster: String?
            var referer: String?
        }
        var title: String?
        var videos: [Video]
    }

    public func requestURL(for url: URL) -> URL? {
        var comps = URLComponents(url: endpoint, resolvingAgainstBaseURL: false)
        comps?.queryItems = [URLQueryItem(name: "url", value: url.absoluteString)]
        return comps?.url
    }

    public func resolve(_ url: URL) async throws -> ResolvedFeed {
        guard let request = requestURL(for: url) else { throw ResolveError.invalidURL }
        var headers = ["Accept": "application/json"]
        if !publishableKey.isEmpty {
            headers["apikey"] = publishableKey
        }
        let r = try await http.get(request, headers: headers)
        guard r.status == 200 else { throw ResolveError.http(r.status) }
        let decoded = try JSONDecoder().decode(Response.self, from: r.data)
        let videos = decoded.videos.compactMap { v -> FeedVideo? in
            guard let u = URL(string: v.url), u.scheme?.hasPrefix("http") == true else { return nil }
            return FeedVideo(url: u, title: v.title, poster: v.poster.flatMap(URL.init(string:)), referer: v.referer.flatMap(URL.init(string:)))
        }
        return ResolvedFeed(sourceURL: url, title: decoded.title ?? URLInput.displayHost(url.host ?? "Videos"), videos: videos)
    }
}
