import Foundation

// The auto-generated feed: original anime characters made on the server (image first, then video).

/// One post in the generated feed. A post shows its image until its video is ready.
public struct Post: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var kind: String
    public var videoURL: URL?
    public var imageURL: URL?
    public var caption: String?
    public var hasVoice: Bool
    public var likes: Int
    public var createdAt: String
    /// What she looks like and where (scene, outfit, hair…), for re-ranking on the phone.
    public var traits: [String: String]?
    /// The server's score for this viewer.
    public var score: Double?
    /// The post has a video, even when it is held back behind the paywall (then `videoURL` is nil).
    public var hasVideo: Bool = false
    /// How many times the feed has come round to this post before (0 the first time).
    public var round: Int = 0

    /// This post's place in the feed: its id, or id#n when the feed has come round to it again.
    public var feedKey: String { round == 0 ? id : "\(id)#\(round)" }

    enum CodingKeys: String, CodingKey {
        case id, kind, caption, likes, traits, score
        case videoURL = "video_url"
        case imageURL = "image_url"
        case hasVoice = "has_voice"
        case hasVideo = "has_video"
        case createdAt = "created_at"
    }

    public init(id: String, kind: String = "image", videoURL: URL? = nil, imageURL: URL? = nil, caption: String? = nil, hasVoice: Bool = false, likes: Int = 0, createdAt: String = "", traits: [String: String]? = nil, score: Double? = nil) {
        self.id = id
        self.kind = kind
        self.videoURL = videoURL
        self.imageURL = imageURL
        self.caption = caption
        self.hasVoice = hasVoice
        self.likes = likes
        self.createdAt = createdAt
        self.traits = traits
        self.score = score
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        kind = try c.decodeIfPresent(String.self, forKey: .kind) ?? "image"
        videoURL = try c.decodeIfPresent(String.self, forKey: .videoURL).flatMap { URL(string: $0) }
        imageURL = try c.decodeIfPresent(String.self, forKey: .imageURL).flatMap { URL(string: $0) }
        caption = try c.decodeIfPresent(String.self, forKey: .caption)
        hasVoice = try c.decodeIfPresent(Bool.self, forKey: .hasVoice) ?? false
        likes = max(0, try c.decodeIfPresent(Int.self, forKey: .likes) ?? 0)
        createdAt = try c.decodeIfPresent(String.self, forKey: .createdAt) ?? ""
        traits = try? c.decodeIfPresent([String: String].self, forKey: .traits)
        score = try? c.decodeIfPresent(Double.self, forKey: .score)
        hasVideo = try c.decodeIfPresent(Bool.self, forKey: .hasVideo) ?? (videoURL != nil)
    }

    /// Videos play, images get a slow drift; a post with neither is skipped.
    public var isPlayable: Bool { videoURL != nil || imageURL != nil }
}

public struct PostPage: Decodable, Sendable {
    public var posts: [Post]
    public var nextBefore: String?
    /// The paywall state for this device, sent with every page.
    public var access: Access?

    enum CodingKeys: String, CodingKey {
        case posts, access
        case nextBefore = "next_before"
    }
}

/// Whether videos are behind the paywall for this device (a 30-day pass paid in USDC on Solana).
public struct Access: Codable, Hashable, Sendable {
    public var paywall: Bool
    public var subscribed: Bool
    public var expiresAt: String?
    public var price: Double
    public var currency: String

    enum CodingKeys: String, CodingKey {
        case paywall, subscribed, price, currency
        case expiresAt = "expires_at"
    }

    public init(paywall: Bool = false, subscribed: Bool = false, expiresAt: String? = nil, price: Double = 0.99, currency: String = "USDC") {
        self.paywall = paywall
        self.subscribed = subscribed
        self.expiresAt = expiresAt
        self.price = price
        self.currency = currency
    }

    /// Stills show a play button that opens the paywall.
    public var isLocked: Bool { paywall && !subscribed }
}

/// A Solana Pay request: the QR code and wallet link carry `url`; the server watches for the transfer.
public struct Payment: Decodable, Hashable, Sendable {
    public var id: String
    public var status: String
    public var amount: Double
    public var currency: String
    public var recipient: String
    public var url: String
    public var expiresAt: String
    /// Sent once the payment is checked: the device's new paywall state.
    public var access: Access?

    enum CodingKeys: String, CodingKey {
        case id, status, amount, currency, recipient, url, access
        case expiresAt = "expires_at"
    }

    public var isPaid: Bool { status == "paid" }
    public var isExpired: Bool { status == "expired" }
}

/// Engagement sent to the server, so the admin page can show what people watch.
public struct EngagementEvent: Codable, Hashable, Sendable {
    public enum Kind: String, Codable, Sendable {
        case view, watch, complete, like, unlike, share, audio
        case notInterested = "not_interested"
    }

    public var postID: String
    public var type: Kind
    public var valueMs: Int?
    /// Length of the video, so the server can tell a quick skip from watching it through.
    public var durationMs: Int?

    enum CodingKeys: String, CodingKey {
        case postID = "post_id"
        case type
        case valueMs = "value_ms"
        case durationMs = "duration_ms"
    }

    public init(postID: String, type: Kind, valueMs: Int? = nil, durationMs: Int? = nil) {
        self.postID = postID
        self.type = type
        self.valueMs = valueMs
        self.durationMs = durationMs
    }
}

/// Collects events and hands them out in batches the server accepts (at most 50).
public struct EventBatcher: Sendable {
    public let maxBatch: Int
    public private(set) var pending: [EngagementEvent] = []

    public init(maxBatch: Int = 50) {
        self.maxBatch = maxBatch
    }

    /// Adds an event. Watch times under 0.3 s (a flick past a post) are dropped.
    public mutating func add(_ event: EngagementEvent) {
        if event.type == .watch, (event.valueMs ?? 0) < 300 { return }
        pending.append(event)
    }

    public var isFull: Bool { pending.count >= maxBatch }

    /// Removes and returns everything pending, split into batches.
    public mutating func drain() -> [[EngagementEvent]] {
        var batches: [[EngagementEvent]] = []
        while !pending.isEmpty {
            let n = min(maxBatch, pending.count)
            batches.append(Array(pending.prefix(n)))
            pending.removeFirst(n)
        }
        return batches
    }
}

public enum PostList {
    /// A post seen within this many swipes isn't shown again yet.
    public static let repeatGap = 8

    /// The feed never ends: new posts are added, and once everything has been seen the server
    /// sends earlier ones again. A repeat is skipped if it was shown within the last `gap` posts,
    /// and gets the next `round`, so it is a separate page (same rules as the web app).
    public static func extending(_ list: [Post], with page: [Post], gap: Int = repeatGap) -> [Post] {
        var out = list
        for p in page where p.isPlayable {
            let earlier = out.indices.filter { out[$0].id == p.id }
            if let last = earlier.last, last >= out.count - gap { continue }
            var copy = p
            copy.round = earlier.count
            out.append(copy)
        }
        return out
    }

    /// Adds a page to the end of the list, skipping posts already in it.
    public static func appending(_ page: [Post], to list: [Post]) -> [Post] {
        var seen = Set(list.map(\.id))
        var out = list
        for p in page where p.isPlayable && !seen.contains(p.id) {
            seen.insert(p.id)
            out.append(p)
        }
        return out
    }
}

public enum GeneratedError: LocalizedError, Equatable {
    case server(String)
    case http(Int)

    public var errorDescription: String? {
        switch self {
        case .server(let message): return message
        case .http(let status): return "The feed isn't available right now (\(status))."
        }
    }
}

/// Client for the delicious-app server function.
public struct GeneratedAPI: Sendable {
    public let base: URL
    public let http: HTTPClient
    public let platform = "ios"

    public init(base: URL, http: HTTPClient) {
        self.base = base
        self.http = http
    }

    private struct ErrorBody: Decodable { var error: String? }

    private func check(_ r: HTTPResult) throws {
        guard (200..<300).contains(r.status) else {
            if let message = (try? JSONDecoder().decode(ErrorBody.self, from: r.data))?.error, !message.isEmpty {
                throw GeneratedError.server(message)
            }
            throw GeneratedError.http(r.status)
        }
    }

    /// The next posts ranked for this device. `exclude` is what the app already has, so nothing repeats.
    public func feedURL(deviceID: String, exclude: [String] = [], limit: Int = 10) -> URL {
        var comps = URLComponents(url: base.appendingPathComponent("feed"), resolvingAgainstBaseURL: false)!
        var items = [URLQueryItem(name: "limit", value: String(limit)), URLQueryItem(name: "device_id", value: deviceID)]
        if !exclude.isEmpty { items.append(URLQueryItem(name: "exclude", value: exclude.suffix(140).joined(separator: ","))) }
        comps.queryItems = items
        return comps.url!
    }

    public func feed(deviceID: String, exclude: [String] = []) async throws -> PostPage {
        let r = try await http.get(feedURL(deviceID: deviceID, exclude: exclude), headers: ["Accept": "application/json"])
        try check(r)
        return try JSONDecoder().decode(PostPage.self, from: r.data)
    }

    public func postsURL(ids: [String], deviceID: String? = nil) -> URL {
        var comps = URLComponents(url: base.appendingPathComponent("posts"), resolvingAgainstBaseURL: false)!
        var items = [URLQueryItem(name: "ids", value: ids.prefix(200).joined(separator: ","))]
        if let deviceID { items.append(URLQueryItem(name: "device_id", value: deviceID)) }
        comps.queryItems = items
        return comps.url!
    }

    /// Posts by id, in the same order (Saved shows your likes). Deleted posts are left out.
    /// With a device id, videos come back unlocked once that device has paid.
    public func posts(ids: [String], deviceID: String? = nil) async throws -> [Post] {
        guard !ids.isEmpty else { return [] }
        let r = try await http.get(postsURL(ids: ids, deviceID: deviceID), headers: ["Accept": "application/json"])
        try check(r)
        struct Body: Decodable { var posts: [Post] }
        return try JSONDecoder().decode(Body.self, from: r.data).posts
    }

    /// Opens (or reuses) a payment request for a 30-day video pass on this device.
    public func startPayment(deviceID: String) async throws -> Payment {
        let body = try JSONSerialization.data(withJSONObject: ["device_id": deviceID])
        let r = try await http.post(base.appendingPathComponent("pay"), body: body, headers: ["Content-Type": "application/json"])
        try check(r)
        return try JSONDecoder().decode(Payment.self, from: r.data)
    }

    public func paymentURL(id: String, deviceID: String) -> URL {
        var comps = URLComponents(url: base.appendingPathComponent("pay").appendingPathComponent(id), resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "device_id", value: deviceID)]
        return comps.url!
    }

    /// Asks the server to look for the transfer on chain; returns the request's status.
    public func checkPayment(id: String, deviceID: String) async throws -> Payment {
        let r = try await http.get(paymentURL(id: id, deviceID: deviceID), headers: ["Accept": "application/json"])
        try check(r)
        return try JSONDecoder().decode(Payment.self, from: r.data)
    }

    public func send(_ events: [EngagementEvent], deviceID: String) async throws {
        struct Body: Encodable {
            var device_id: String
            var platform: String
            var events: [EngagementEvent]
        }
        let data = try JSONEncoder().encode(Body(device_id: deviceID, platform: platform, events: events))
        let r = try await http.post(base.appendingPathComponent("events"), body: data, headers: ["Content-Type": "application/json"])
        try check(r)
    }

    public struct Voice: Decodable, Sendable {
        public var url: URL
        public var text: String?
    }

    /// The post's spoken line. Made on the server the first time anyone asks, then cached.
    public func voice(postID: String, deviceID: String) async throws -> Voice {
        let body = try JSONSerialization.data(withJSONObject: ["post_id": postID, "device_id": deviceID, "platform": platform])
        let r = try await http.post(base.appendingPathComponent("audio"), body: body, headers: ["Content-Type": "application/json"])
        try check(r)
        return try JSONDecoder().decode(Voice.self, from: r.data)
    }
}

/// Compact counts for the like button: 999, 1.2K, 25K, 2M.
public enum CountFormat {
    public static func compact(_ n: Int) -> String {
        if n < 1000 { return String(max(0, n)) }
        if n < 1_000_000 {
            let v = Double(n) / 1000
            return n < 10_000 ? trim(String(format: "%.1f", v)) + "K" : String(Int(v.rounded(.down))) + "K"
        }
        return trim(String(format: "%.1f", Double(n) / 1_000_000)) + "M"
    }

    private static func trim(_ s: String) -> String {
        s.hasSuffix(".0") ? String(s.dropLast(2)) : s
    }
}
