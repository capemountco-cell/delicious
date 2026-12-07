import Foundation

/// Rules for URLs that point straight at a video file or stream AVPlayer can play.
public enum MediaURL {
    /// Containers AVPlayer on iOS plays. WebM is left out on purpose: AVPlayer can't play it.
    public static let playableExtensions: Set<String> = ["mp4", "m4v", "mov", "m3u8"]

    public static func isDirect(_ url: URL) -> Bool {
        playableExtensions.contains(url.pathExtension.lowercased())
    }

    public static func isUnplayable(_ url: URL) -> Bool {
        ["webm", "flv", "mkv", "avi", "wmv", "mpd", "ogv"].contains(url.pathExtension.lowercased())
    }

    /// Content types that mean the response itself is a video.
    public static func isVideoContentType(_ contentType: String?) -> Bool {
        guard let type = contentType?.lowercased() else { return false }
        if type.contains("webm") || type.contains("ogg") { return false }
        return type.hasPrefix("video/") || type.contains("mpegurl")
    }

    /// Rewrites links that have a better playable form, e.g. Imgur's .gifv pages to their .mp4.
    public static func normalize(_ url: URL) -> URL {
        guard let host = url.host?.lowercased() else { return url }
        if host.hasSuffix("imgur.com"), url.pathExtension.lowercased() == "gifv" {
            var comps = URLComponents(url: url, resolvingAgainstBaseURL: false)
            comps?.host = "i.imgur.com"
            comps?.path = (url.deletingPathExtension().path) + ".mp4"
            return comps?.url ?? url
        }
        return url
    }
}
