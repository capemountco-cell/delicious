import Foundation

/// Small helpers to walk untyped JSON.
enum JSON {
    static func parse(_ data: Data) -> Any? { try? JSONSerialization.jsonObject(with: data) }
    static func dict(_ any: Any?, _ key: String) -> [String: Any]? { (any as? [String: Any])?[key] as? [String: Any] }
    static func string(_ any: Any?, _ key: String) -> String? {
        guard let s = (any as? [String: Any])?[key] as? String, !s.isEmpty else { return nil }
        return s
    }
    static func array(_ any: Any?, _ key: String) -> [Any]? { (any as? [String: Any])?[key] as? [Any] }
    static func url(_ s: String?, base: URL? = nil) -> URL? {
        guard var s, !s.isEmpty else { return nil }
        s = HTMLVideoExtractor.decodeEntities(s)
        if s.hasPrefix("//") { s = "https:" + s }
        guard let u = URL(string: s, relativeTo: base)?.absoluteURL, u.scheme?.hasPrefix("http") == true else { return nil }
        return u
    }
}

// MARK: - Reddit

/// Reddit posts, subreddits, user pages and v.redd.it links, through Reddit's public `.json` views.
public enum RedditResolver {
    public static func handles(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        return host == "reddit.com" || host.hasSuffix(".reddit.com") || host == "redd.it" || host == "v.redd.it"
    }

    /// v.redd.it/<id> plays directly as an HLS stream (with sound).
    public static func directVideo(for url: URL) -> FeedVideo? {
        guard url.host?.lowercased() == "v.redd.it" else { return nil }
        let id = url.pathComponents.dropFirst().first ?? ""
        guard !id.isEmpty, let hls = URL(string: "https://v.redd.it/\(id)/HLSPlaylist.m3u8") else { return nil }
        return FeedVideo(url: hls, referer: URL(string: "https://www.reddit.com/"))
    }

    /// Share links (`/r/x/s/abc`) must be followed to their post first.
    public static func needsRedirect(_ url: URL) -> Bool {
        url.pathComponents.contains("s") && url.pathComponents.count >= 4
    }

    public static func jsonURL(for url: URL) -> URL? {
        guard var comps = URLComponents(url: url, resolvingAgainstBaseURL: false), let host = comps.host?.lowercased() else { return nil }
        var path = comps.path
        if host == "redd.it" {
            let id = url.pathComponents.dropFirst().first ?? ""
            guard !id.isEmpty else { return nil }
            path = "/comments/\(id)"
        }
        while path.hasSuffix("/") { path.removeLast() }
        if !path.hasSuffix(".json") { path += ".json" }
        comps.scheme = "https"
        comps.host = "www.reddit.com"
        comps.path = path
        comps.fragment = nil
        var items = (comps.queryItems ?? []).filter { $0.name != "raw_json" && $0.name != "limit" }
        items.append(URLQueryItem(name: "raw_json", value: "1"))
        items.append(URLQueryItem(name: "limit", value: "100"))
        comps.queryItems = items
        return comps.url
    }

    public static func parse(_ data: Data) -> (title: String?, videos: [FeedVideo]) {
        guard let root = JSON.parse(data) else { return (nil, []) }
        var posts: [[String: Any]] = []
        func collect(_ node: Any) {
            if let arr = node as? [Any] { arr.forEach(collect); return }
            guard let dict = node as? [String: Any] else { return }
            if dict["kind"] as? String == "Listing" {
                for child in JSON.array(JSON.dict(dict, "data"), "children") ?? [] {
                    if (child as? [String: Any])?["kind"] as? String == "t3", let d = JSON.dict(child, "data") { posts.append(d) }
                }
            }
        }
        collect(root)

        var videos: [FeedVideo] = []
        var seen = Set<String>()
        for post in posts {
            guard let v = video(from: post), seen.insert(v.url.absoluteString).inserted else { continue }
            videos.append(v)
        }
        let title: String?
        if posts.count == 1 {
            title = JSON.string(posts[0], "title")
        } else {
            title = posts.first.flatMap { JSON.string($0, "subreddit_name_prefixed") }
        }
        return (title.map(HTMLVideoExtractor.decodeEntities), videos)
    }

    static func video(from post: [String: Any]) -> FeedVideo? {
        let candidates: [[String: Any]] = [post] + ((post["crosspost_parent_list"] as? [[String: Any]]) ?? [])
        let title = JSON.string(post, "title").map(HTMLVideoExtractor.decodeEntities)
        let permalink = JSON.string(post, "permalink").flatMap { URL(string: "https://www.reddit.com\($0)") }
        for p in candidates {
            let poster = posterURL(p)
            let rv = JSON.dict(JSON.dict(p, "secure_media"), "reddit_video")
                ?? JSON.dict(JSON.dict(p, "media"), "reddit_video")
                ?? JSON.dict(JSON.dict(p, "preview"), "reddit_video_preview")
            if let rv, let url = JSON.url(JSON.string(rv, "hls_url") ?? JSON.string(rv, "fallback_url")) {
                return FeedVideo(url: url, title: title, poster: poster, referer: permalink)
            }
            if let dest = JSON.url(JSON.string(p, "url_overridden_by_dest") ?? JSON.string(p, "url")) {
                let n = MediaURL.normalize(dest)
                if MediaURL.isDirect(n) { return FeedVideo(url: n, title: title, poster: poster, referer: permalink) }
                if let direct = directVideo(for: dest) {
                    return FeedVideo(url: direct.url, title: title, poster: poster, referer: permalink)
                }
            }
        }
        return nil
    }

    private static func posterURL(_ p: [String: Any]) -> URL? {
        if let images = JSON.array(JSON.dict(p, "preview"), "images"), let first = images.first,
           let url = JSON.url(JSON.string(JSON.dict(first, "source"), "url")) {
            return url
        }
        return JSON.url(JSON.string(p, "thumbnail"))
    }
}

// MARK: - X / Twitter

/// Posts on X, through the public FxTwitter API.
public enum XResolver {
    static let hosts: Set<String> = ["x.com", "twitter.com", "mobile.twitter.com", "mobile.x.com", "fxtwitter.com", "vxtwitter.com", "fixupx.com", "fixvx.com"]

    public static func statusID(_ url: URL) -> String? {
        guard let host = url.host?.lowercased(), hosts.contains(URLInput.displayHost(host)) || hosts.contains(host) else { return nil }
        let parts = url.pathComponents
        guard let i = parts.firstIndex(of: "status"), i + 1 < parts.count else { return nil }
        let id = parts[i + 1]
        return id.allSatisfy(\.isNumber) && !id.isEmpty ? id : nil
    }

    public static func apiURL(for url: URL) -> URL? {
        statusID(url).flatMap { URL(string: "https://api.fxtwitter.com/status/\($0)") }
    }

    public static func parse(_ data: Data, source: URL) -> (title: String?, videos: [FeedVideo]) {
        let tweet = JSON.dict(JSON.parse(data), "tweet")
        let media = JSON.dict(tweet, "media")
        let items = (JSON.array(media, "videos") ?? JSON.array(media, "all") ?? [])
        let text = JSON.string(tweet, "text")
        let author = JSON.string(JSON.dict(tweet, "author"), "name")
        let title = [author, text].compactMap { $0 }.joined(separator: ": ")
        let videos: [FeedVideo] = items.compactMap { item in
            let type = JSON.string(item, "type") ?? "video"
            guard type == "video" || type == "gif", let url = JSON.url(JSON.string(item, "url")) else { return nil }
            return FeedVideo(url: url, title: title.isEmpty ? nil : title, poster: JSON.url(JSON.string(item, "thumbnail_url")), referer: source)
        }
        return (title.isEmpty ? nil : title, videos)
    }
}

// MARK: - Streamable

public enum StreamableResolver {
    public static func apiURL(for url: URL) -> URL? {
        guard let host = url.host?.lowercased(), URLInput.displayHost(host) == "streamable.com" else { return nil }
        let parts = url.pathComponents.filter { $0 != "/" && $0 != "e" && $0 != "o" }
        guard let id = parts.first, !id.isEmpty else { return nil }
        return URL(string: "https://api.streamable.com/videos/\(id)")
    }

    public static func parse(_ data: Data, source: URL) -> (title: String?, videos: [FeedVideo]) {
        let root = JSON.parse(data)
        let files = JSON.dict(root, "files")
        let file = JSON.dict(files, "mp4") ?? JSON.dict(files, "mp4-mobile")
        let title = JSON.string(root, "title")
        guard let url = JSON.url(JSON.string(file, "url")) else { return (title, []) }
        return (title, [FeedVideo(url: url, title: title, poster: JSON.url(JSON.string(root, "thumbnail_url")), referer: source)])
    }
}

// MARK: - TikTok

/// TikTok videos and profiles, through the public TikWM API.
public enum TikTokResolver {
    static let api = URL(string: "https://www.tikwm.com")!

    public static func handles(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        return host == "tiktok.com" || host.hasSuffix(".tiktok.com")
    }

    /// `@name` for profile links without a video in them.
    public static func profileName(_ url: URL) -> String? {
        guard handles(url), !url.path.contains("/video/"), !url.path.contains("/photo/") else { return nil }
        guard let first = url.pathComponents.dropFirst().first, first.hasPrefix("@"), first.count > 1 else { return nil }
        return String(first.dropFirst())
    }

    public static func apiURL(for url: URL) -> URL? {
        guard handles(url) else { return nil }
        var comps = URLComponents(url: api, resolvingAgainstBaseURL: false)!
        if let name = profileName(url) {
            comps.path = "/api/user/posts"
            comps.queryItems = [URLQueryItem(name: "unique_id", value: name), URLQueryItem(name: "count", value: "35")]
        } else {
            comps.path = "/api/"
            comps.queryItems = [URLQueryItem(name: "url", value: url.absoluteString), URLQueryItem(name: "hd", value: "1")]
        }
        return comps.url
    }

    public static func parse(_ data: Data, source: URL) -> (title: String?, videos: [FeedVideo]) {
        let dataNode = JSON.dict(JSON.parse(data), "data")
        let items: [Any] = JSON.array(dataNode, "videos") ?? (dataNode.map { [$0] } ?? [])
        var videos: [FeedVideo] = []
        for item in items {
            guard let url = JSON.url(JSON.string(item, "hdplay") ?? JSON.string(item, "play"), base: api) else { continue }
            let title = JSON.string(item, "title")
            videos.append(FeedVideo(url: url, title: title, poster: JSON.url(JSON.string(item, "cover"), base: api), referer: source))
        }
        let title: String? = profileName(source).map { "@\($0)" } ?? videos.first?.title
        return (title, videos)
    }
}
