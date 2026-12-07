import Foundation

/// What a web page says about itself and the videos on it.
public struct ExtractedPage: Equatable, Sendable {
    public var title: String?
    public var poster: URL?
    public var videos: [FeedVideo]
}

/// Finds playable videos in an HTML page: Open Graph / Twitter meta tags, `<video>` and
/// `<source>` elements, links to video files, and video URLs inside inline scripts and JSON.
public enum HTMLVideoExtractor {
    public static let maxVideos = 300

    public static func extract(html: String, pageURL: URL) -> ExtractedPage {
        var base = pageURL
        var pageTitle: String?
        var pagePoster: URL?
        var ogVideoType: String?
        var ogVideos: [String] = []
        // (raw url, poster raw)
        var tagVideos: [(String, String?)] = []

        for tag in tags(in: html) {
            let attrs = tag.attributes
            switch tag.name {
            case "base":
                if let href = attrs["href"], let u = resolve(href, base: pageURL) { base = u }
            case "meta":
                let key = (attrs["property"] ?? attrs["name"] ?? attrs["itemprop"] ?? "").lowercased()
                guard let content = attrs["content"], !content.isEmpty else { continue }
                switch key {
                case "og:title", "twitter:title":
                    if pageTitle == nil { pageTitle = content }
                case "og:image", "og:image:url", "og:image:secure_url", "twitter:image", "twitter:image:src", "thumbnailurl":
                    if pagePoster == nil { pagePoster = resolve(content, base: base) }
                case "og:video", "og:video:url", "og:video:secure_url", "twitter:player:stream", "contenturl":
                    ogVideos.append(content)
                case "og:video:type", "twitter:player:stream:content_type":
                    ogVideoType = content.lowercased()
                default:
                    break
                }
            case "video":
                let poster = attrs["poster"] ?? attrs["data-poster"]
                for key in ["src", "data-src"] {
                    if let src = attrs[key] { tagVideos.append((src, poster)) }
                }
                if let poster, tagVideos.isEmpty, pagePoster == nil { pagePoster = resolve(poster, base: base) }
            case "source":
                // Only types AVPlayer plays (skips WebM, DASH manifests, …).
                if let type = attrs["type"]?.lowercased(), !type.isEmpty, !MediaURL.isVideoContentType(type) { continue }
                for key in ["src", "data-src"] {
                    if let src = attrs[key] { tagVideos.append((src, nil)) }
                }
            case "a":
                if let href = attrs["href"], let u = resolve(href, base: base), MediaURL.isDirect(u) {
                    tagVideos.append((href, nil))
                }
            default:
                break
            }
        }

        if pageTitle == nil, let t = firstMatch(#"<title[^>]*>([\s\S]*?)</title>"#, in: html) {
            pageTitle = t
        }
        pageTitle = pageTitle.map { decodeEntities($0).trimmingCharacters(in: .whitespacesAndNewlines) }.flatMap { $0.isEmpty ? nil : $0 }

        let ogTypeIsVideo = MediaURL.isVideoContentType(ogVideoType)
        var seen = Set<String>()
        var videos: [FeedVideo] = []

        func add(_ raw: String, poster: String?, trustExtensionless: Bool) {
            guard videos.count < maxVideos, let url = resolve(raw, base: base) else { return }
            let normalized = MediaURL.normalize(url)
            guard !MediaURL.isUnplayable(normalized) else { return }
            guard MediaURL.isDirect(normalized) || trustExtensionless else { return }
            let key = dedupeKey(normalized)
            guard seen.insert(key).inserted else { return }
            videos.append(FeedVideo(
                url: normalized,
                title: pageTitle,
                poster: poster.flatMap { resolve($0, base: base) },
                referer: pageURL
            ))
        }

        for raw in ogVideos { add(raw, poster: nil, trustExtensionless: ogTypeIsVideo) }
        for (raw, poster) in tagVideos { add(raw, poster: poster, trustExtensionless: !looksLikePage(raw)) }
        for raw in inlineMediaURLs(in: html) { add(raw, poster: nil, trustExtensionless: false) }

        // With one video, the page's preview image is that video's poster.
        if videos.count == 1, videos[0].poster == nil { videos[0].poster = pagePoster }

        return ExtractedPage(title: pageTitle, poster: pagePoster, videos: videos)
    }

    // MARK: - Tags

    struct Tag {
        var name: String
        var attributes: [String: String]
    }

    private static let tagRegex = try! NSRegularExpression(
        pattern: #"<(meta|video|source|a|base)\b([^>]*)>"#,
        options: [.caseInsensitive]
    )
    private static let attrRegex = try! NSRegularExpression(
        pattern: #"([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))"#
    )

    static func tags(in html: String) -> [Tag] {
        let ns = html as NSString
        return tagRegex.matches(in: html, range: NSRange(location: 0, length: ns.length)).map { m in
            let name = ns.substring(with: m.range(at: 1)).lowercased()
            let attrText = ns.substring(with: m.range(at: 2))
            return Tag(name: name, attributes: attributes(in: attrText))
        }
    }

    static func attributes(in text: String) -> [String: String] {
        let ns = text as NSString
        var out: [String: String] = [:]
        for m in attrRegex.matches(in: text, range: NSRange(location: 0, length: ns.length)) {
            let key = ns.substring(with: m.range(at: 1)).lowercased()
            var value = ""
            for i in 2...4 where m.range(at: i).location != NSNotFound {
                value = ns.substring(with: m.range(at: i))
                break
            }
            if out[key] == nil { out[key] = decodeEntities(value) }
        }
        return out
    }

    // MARK: - Inline URLs

    private static let inlineRegex = try! NSRegularExpression(
        pattern: #"https?://[^\s"'<>\\]+?\.(?:mp4|m4v|mov|m3u8)\b(?:\?[^\s"'<>\\]*)?"#,
        options: [.caseInsensitive]
    )

    /// Absolute video URLs anywhere in the page, including JSON-escaped ones (`https:\/\/…`).
    static func inlineMediaURLs(in html: String) -> [String] {
        let text = unescapeJS(decodeEntities(html))
        let ns = text as NSString
        return inlineRegex.matches(in: text, range: NSRange(location: 0, length: ns.length)).map {
            ns.substring(with: $0.range)
        }
    }

    // MARK: - Helpers

    static func resolve(_ raw: String, base: URL) -> URL? {
        var s = unescapeJS(decodeEntities(raw)).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty else { return nil }
        let lower = s.lowercased()
        if lower.hasPrefix("blob:") || lower.hasPrefix("data:") || lower.hasPrefix("javascript:") || lower.hasPrefix("#") { return nil }
        if s.hasPrefix("//") { s = (base.scheme ?? "https") + ":" + s }
        let url = URL(string: s, relativeTo: base)
            ?? s.addingPercentEncoding(withAllowedCharacters: .urlFragmentAllowed).flatMap { URL(string: $0, relativeTo: base) }
        guard let absolute = url?.absoluteURL, let scheme = absolute.scheme?.lowercased(),
              scheme == "http" || scheme == "https", absolute.host != nil else { return nil }
        return absolute
    }

    static func dedupeKey(_ url: URL) -> String {
        var comps = URLComponents(url: url, resolvingAgainstBaseURL: false)
        comps?.fragment = nil
        comps?.scheme = "https"
        return comps?.string ?? url.absoluteString
    }

    private static func looksLikePage(_ raw: String) -> Bool {
        let lower = raw.lowercased()
        return lower.contains(".html") || lower.contains(".php") || lower.contains("/embed")
    }

    private static func firstMatch(_ pattern: String, in text: String) -> String? {
        guard let re = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { return nil }
        let ns = text as NSString
        guard let m = re.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)), m.numberOfRanges > 1 else { return nil }
        return ns.substring(with: m.range(at: 1))
    }

    public static func decodeEntities(_ s: String) -> String {
        guard s.contains("&") else { return s }
        var out = s
        let named = ["&quot;": "\"", "&#34;": "\"", "&apos;": "'", "&#39;": "'", "&#x27;": "'",
                     "&lt;": "<", "&gt;": ">", "&nbsp;": " ", "&#x2F;": "/", "&#x2f;": "/", "&#47;": "/"]
        for (k, v) in named { out = out.replacingOccurrences(of: k, with: v) }
        // Numeric entities left over.
        if out.contains("&#"), let re = try? NSRegularExpression(pattern: #"&#(x?)([0-9a-fA-F]+);"#) {
            let ns = out as NSString
            var result = ""
            var last = 0
            for m in re.matches(in: out, range: NSRange(location: 0, length: ns.length)) {
                result += ns.substring(with: NSRange(location: last, length: m.range.location - last))
                let hex = ns.substring(with: m.range(at: 1)) == "x"
                let digits = ns.substring(with: m.range(at: 2))
                if let code = UInt32(digits, radix: hex ? 16 : 10), let scalar = Unicode.Scalar(code) {
                    result.unicodeScalars.append(scalar)
                } else {
                    result += ns.substring(with: m.range)
                }
                last = m.range.location + m.range.length
            }
            result += ns.substring(from: last)
            out = result
        }
        return out.replacingOccurrences(of: "&amp;", with: "&")
    }

    public static func unescapeJS(_ s: String) -> String {
        guard s.contains("\\") else { return s }
        return s
            .replacingOccurrences(of: "\\/", with: "/")
            .replacingOccurrences(of: "\\u002F", with: "/")
            .replacingOccurrences(of: "\\u002f", with: "/")
            .replacingOccurrences(of: "\\u0026", with: "&")
            .replacingOccurrences(of: "\\u003D", with: "=")
            .replacingOccurrences(of: "\\u003d", with: "=")
    }
}
