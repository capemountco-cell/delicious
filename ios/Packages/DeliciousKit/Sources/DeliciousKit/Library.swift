import Foundation

/// Pure operations on the list of saved feeds. Newest activity first.
public enum LibraryOps {
    /// Adds a freshly resolved link, or refreshes the saved feed for the same link.
    /// Returns the updated list and the feed to open.
    public static func upsert(_ resolved: ResolvedFeed, into feeds: [Feed], now: Date) -> (feeds: [Feed], feed: Feed) {
        var feeds = feeds
        let key = URLInput.canonicalKey(resolved.sourceURL)
        if let i = feeds.firstIndex(where: { URLInput.canonicalKey($0.sourceURL) == key }) {
            var feed = feeds.remove(at: i)
            // Keep the position on the same video if it is still there.
            let current = feed.videos.indices.contains(feed.lastIndex) ? feed.videos[feed.lastIndex].url : nil
            feed.title = resolved.title
            feed.videos = resolved.videos
            feed.updatedAt = now
            feed.lastIndex = current.flatMap { url in resolved.videos.firstIndex(where: { $0.url == url }) } ?? 0
            feeds.insert(feed, at: 0)
            return (feeds, feed)
        }
        let feed = Feed(sourceURL: resolved.sourceURL, title: resolved.title, videos: resolved.videos, createdAt: now, updatedAt: now)
        feeds.insert(feed, at: 0)
        return (feeds, feed)
    }

    public static func setLastIndex(_ index: Int, feedID: UUID, in feeds: [Feed]) -> [Feed] {
        var feeds = feeds
        guard let i = feeds.firstIndex(where: { $0.id == feedID }) else { return feeds }
        feeds[i].lastIndex = PreloadWindow.clamp(index, count: feeds[i].videos.count)
        return feeds
    }

    /// Moves a feed to the top when it is opened.
    public static func touch(_ feedID: UUID, in feeds: [Feed], now: Date) -> [Feed] {
        var feeds = feeds
        guard let i = feeds.firstIndex(where: { $0.id == feedID }) else { return feeds }
        var feed = feeds.remove(at: i)
        feed.updatedAt = now
        feeds.insert(feed, at: 0)
        return feeds
    }

    public static func remove(_ feedID: UUID, from feeds: [Feed]) -> [Feed] {
        feeds.filter { $0.id != feedID }
    }
}

/// Saves the library as one JSON file in Application Support.
public struct LibraryStore: Sendable {
    public let fileURL: URL

    public init(fileURL: URL) {
        self.fileURL = fileURL
    }

    public static func appDefault() -> LibraryStore {
        let dir = (try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true))
            ?? FileManager.default.temporaryDirectory
        return LibraryStore(fileURL: dir.appendingPathComponent("library.json"))
    }

    struct File: Codable {
        var version: Int
        var feeds: [Feed]
    }

    public func load() -> [Feed] {
        guard let data = try? Data(contentsOf: fileURL) else { return [] }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return (try? decoder.decode(File.self, from: data))?.feeds ?? []
    }

    public func save(_ feeds: [Feed]) throws {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        let data = try encoder.encode(File(version: 1, feeds: feeds))
        try FileManager.default.createDirectory(at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: fileURL, options: [.atomic])
    }
}

/// Which videos to keep loaded around the one on screen.
public enum PreloadWindow {
    public static func clamp(_ index: Int, count: Int) -> Int {
        guard count > 0 else { return 0 }
        return min(max(index, 0), count - 1)
    }

    /// The current index first, then its neighbours, nearest first.
    public static func indices(around index: Int, count: Int, radius: Int = 1) -> [Int] {
        guard count > 0 else { return [] }
        let center = clamp(index, count: count)
        var out = [center]
        if radius > 0 {
            for d in 1...radius {
                if center + d < count { out.append(center + d) }
                if center - d >= 0 { out.append(center - d) }
            }
        }
        return out
    }
}

/// Settings keys and defaults, shared by the app and the tests.
public enum Settings {
    public static let soundOnKey = "delicious.soundOn"
    /// Videos play by themselves unless switched off (then tap to play).
    public static let autoplayKey = "delicious.autoplay"
    public static let autoplayDefault = true
    public static let serverParsingKey = "delicious.serverParsing"
    public static let resumeKey = "delicious.resume"

    /// Sound is off unless the user turns it on in Settings.
    public static let soundOnDefault = false
    public static let serverParsingDefault = true
    public static let resumeDefault = true

    public static func isMuted(soundOn: Bool) -> Bool { !soundOn }

    public static func soundOn(in defaults: UserDefaults) -> Bool {
        defaults.object(forKey: soundOnKey) as? Bool ?? soundOnDefault
    }
}
