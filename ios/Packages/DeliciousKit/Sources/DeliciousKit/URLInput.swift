import Foundation

/// Turns whatever the user typed, pasted or shared into a web URL.
public enum URLInput {
    private static let trailingJunk = CharacterSet(charactersIn: ".,;:!?)]}>\"'”’")

    /// Finds the first link in `text`. Accepts full URLs anywhere in the text
    /// ("look at this https://…") and bare domains ("example.com/clip").
    public static func extract(from text: String) -> URL? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }

        let tokens = trimmed.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.map(clean)
        if let token = tokens.first(where: { $0.lowercased().hasPrefix("http://") || $0.lowercased().hasPrefix("https://") }) {
            return validated(token)
        }
        // A bare domain only when the input is a single token.
        guard tokens.count == 1 else { return nil }
        let token = tokens[0]
        guard token.contains("."), !token.hasPrefix("."), !token.contains("@") || token.contains("/") else { return nil }
        return validated("https://" + token)
    }

    private static func clean(_ token: String) -> String {
        var s = token
        s = s.trimmingCharacters(in: CharacterSet(charactersIn: "<(\"'“‘"))
        while let last = s.unicodeScalars.last, trailingJunk.contains(last) {
            // Keep a closing parenthesis that belongs to the URL, e.g. wiki links.
            if last == ")" && s.contains("(") { break }
            s.unicodeScalars.removeLast()
        }
        return s
    }

    private static func validated(_ string: String) -> URL? {
        guard var comps = URLComponents(string: string) ?? URLComponents(string: string.addingPercentEncoding(withAllowedCharacters: .urlFragmentAllowed) ?? "") else { return nil }
        guard let scheme = comps.scheme?.lowercased(), scheme == "http" || scheme == "https" else { return nil }
        guard let host = comps.host, host.contains("."), !host.hasSuffix("."), !host.hasPrefix(".") else { return nil }
        comps.scheme = scheme
        comps.host = host.lowercased()
        return comps.url
    }

    /// "www.reddit.com" → "reddit.com".
    public static func displayHost(_ host: String) -> String {
        let h = host.lowercased()
        for prefix in ["www.", "m.", "mobile."] where h.hasPrefix(prefix) {
            return String(h.dropFirst(prefix.count))
        }
        return h
    }

    /// Key used to recognise the same link again: lowercase host without www, no fragment, no trailing slash.
    public static func canonicalKey(_ url: URL) -> String {
        guard var comps = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return url.absoluteString }
        comps.fragment = nil
        comps.scheme = "https"
        if let host = comps.host { comps.host = displayHost(host) }
        var path = comps.path
        while path.count > 1 && path.hasSuffix("/") { path.removeLast() }
        comps.path = path == "/" ? "" : path
        if comps.queryItems?.isEmpty == true { comps.queryItems = nil }
        return comps.string ?? url.absoluteString
    }
}
