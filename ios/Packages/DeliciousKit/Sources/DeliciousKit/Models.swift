import Foundation

/// One playable video in a feed.
public struct FeedVideo: Codable, Hashable, Identifiable, Sendable {
    public var url: URL
    public var title: String?
    public var poster: URL?
    /// Page the video was found on. Sent as the Referer header, which some hosts require.
    public var referer: URL?

    public var id: String { url.absoluteString }

    public init(url: URL, title: String? = nil, poster: URL? = nil, referer: URL? = nil) {
        self.url = url
        self.title = title
        self.poster = poster
        self.referer = referer
    }
}

/// What a link resolves to: a title and the videos found behind it.
public struct ResolvedFeed: Codable, Hashable, Sendable {
    public var sourceURL: URL
    public var title: String
    public var videos: [FeedVideo]

    public init(sourceURL: URL, title: String, videos: [FeedVideo]) {
        self.sourceURL = sourceURL
        self.title = title
        self.videos = videos
    }
}

/// A saved link and its videos, kept in the library.
public struct Feed: Codable, Hashable, Identifiable, Sendable {
    public var id: UUID
    public var sourceURL: URL
    public var title: String
    public var videos: [FeedVideo]
    public var createdAt: Date
    public var updatedAt: Date
    /// Index of the video last on screen, so the feed reopens where it was left.
    public var lastIndex: Int

    public init(
        id: UUID = UUID(),
        sourceURL: URL,
        title: String,
        videos: [FeedVideo],
        createdAt: Date,
        updatedAt: Date,
        lastIndex: Int = 0
    ) {
        self.id = id
        self.sourceURL = sourceURL
        self.title = title
        self.videos = videos
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.lastIndex = lastIndex
    }

    public var poster: URL? { videos.first(where: { $0.poster != nil })?.poster }
    public var host: String { sourceURL.host.map(URLInput.displayHost) ?? sourceURL.absoluteString }
}
