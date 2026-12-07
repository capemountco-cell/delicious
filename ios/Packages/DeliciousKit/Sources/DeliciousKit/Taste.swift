import Foundation

// The on-phone half of the recommendation engine (the server has the same rules in recommend.ts).
// Every interaction this session is learned at once, and the posts not yet on screen are re-ordered,
// so the next few swipes reflect what the viewer just did: a like, pressing to hear her voice,
// rewatching, "not interested", and above all passive watch time (leaving within 3 s is a "no").

public enum Taste {
    /// Traits that describe a post, in the order the server sends them.
    public static let traitWeights: [(name: String, weight: Double)] = [
        ("scene", 1.2), ("outfit", 1.2), ("hair", 1), ("skin", 0.8), ("eyes", 0.5), ("figure", 1),
        ("pose", 0.7), ("expression", 0.6), ("camera", 0.4), ("lighting", 0.5), ("extra", 0.3),
    ]
    static let lookTraits: Set<String> = ["scene", "outfit", "hair", "skin", "figure", "pose"]

    /// Posts at least this alike count as look-alikes for the "never three in a row" rule.
    static let thirdAlike = 0.6

    /// Leaving a post sooner than this counts against it.
    public static let quickSkipMs = 3000
    public static let defaultDurationMs = 6000

    /// What one interaction says about a post (same weights as the server).
    public static func weight(_ type: EngagementEvent.Kind, valueMs: Int? = nil, durationMs: Int? = nil) -> Double {
        switch type {
        case .like: return 3
        case .unlike: return -3
        case .share: return 4
        case .audio: return 2
        case .complete: return 1
        case .notInterested: return -6
        case .view: return 0
        case .watch:
            let ms = max(0, valueMs ?? 0)
            let duration = Double((durationMs ?? 0) > 0 ? durationMs! : defaultDurationMs)
            if Double(ms) < min(Double(quickSkipMs), duration * 0.8) { return -1.2 }
            return -0.2 + 1.7 * min(Double(ms) / duration, 1)
        }
    }

    public static func match(_ traits: [String: String]?, _ affinity: [String: Double]) -> Double {
        guard let traits else { return 0 }
        var score = 0.0
        for (name, weight) in traitWeights {
            if let value = traits[name] { score += weight * tanh((affinity["\(name):\(value)"] ?? 0) / 3) }
        }
        return score
    }

    static func novelty(_ traits: [String: String]?, _ affinity: [String: Double]) -> Double {
        guard let traits else { return 0 }
        var n = 0.0
        for (name, weight) in traitWeights {
            if let value = traits[name], abs(affinity["\(name):\(value)"] ?? 0) < 0.5 { n += weight }
        }
        return n
    }

    /// How alike two posts look, 0...1.
    public static func similarity(_ a: [String: String]?, _ b: [String: String]?) -> Double {
        guard let a, let b else { return 0 }
        var same = 0.0
        var total = 0.0
        for (name, weight) in traitWeights where lookTraits.contains(name) {
            total += weight
            if let v = a[name], v == b[name] { same += weight }
        }
        return total > 0 ? same / total : 0
    }

    /// Score cut for the nth post of a scene already in the page: 0, then decaying toward a floor.
    static func repeatPenalty(_ n: Int) -> Double {
        1.5 * (1 - (0.75 * pow(0.5, Double(n)) + 0.25))
    }

    /// A stable number in 0..<1 for a string (FNV-1a over UTF-16, like the server).
    static func unit(_ text: String) -> Double {
        var h: UInt32 = 0x811c9dc5
        for c in text.utf16 { h = (h ^ UInt32(c)) &* 16777619 }
        return Double(h) / 4_294_967_296
    }
}

/// This session's taste, learned from each interaction as it happens.
public struct SessionTaste: Sendable {
    public private(set) var affinity: [String: Double] = [:]
    /// Traits of the last two posts on screen, so the next ones look different.
    public private(set) var recent: [[String: String]] = []

    public init() {}

    public mutating func learn(_ type: EngagementEvent.Kind, traits: [String: String]?, valueMs: Int? = nil, durationMs: Int? = nil) {
        if type == .view, let traits {
            recent.append(traits)
            if recent.count > 2 { recent.removeFirst() }
        }
        // Everything this session is recent, so it counts double (as on the server).
        let w = Taste.weight(type, valueMs: valueMs, durationMs: durationMs) * 2
        guard w != 0, let traits else { return }
        for (name, _) in Taste.traitWeights {
            if let value = traits[name] { affinity["\(name):\(value)", default: 0] += w }
        }
    }

    /// Re-orders the posts not yet on screen: the server's score plus this session's taste, kept
    /// different from the posts just before, with every fifth feed position exploring something new.
    /// `offset` is the feed position of the first upcoming post.
    public func rerank(_ upcoming: [Post], seed: String, offset: Int) -> [Post] {
        var left = upcoming.map { (post: $0, score: ($0.score ?? 0) + 1.5 * Taste.match($0.traits, affinity)) }
        var out: [Post] = []
        var last: [[String: String]?] = recent.suffix(2).map { Optional($0) }
        var scenes: [String: Int] = [:]
        while !left.isEmpty {
            // Only while there is something unseen to explore: among repeats it would pick the same post every time.
            let explore = (offset + out.count) % 5 == 4 && !affinity.isEmpty && left.contains { $0.score >= -6 }
            var best = 0
            var bestValue = -Double.infinity
            for (i, item) in left.enumerated() {
                let sims = last.map { Taste.similarity(item.post.traits, $0) }
                let alike = sims.max() ?? 0
                // Never three look-alikes in a row, however strong the taste for them (unless nothing else is left).
                let third = sims.count == 2 && (sims.min() ?? 0) >= Taste.thirdAlike ? 20.0 : 0
                let value = explore
                    ? Taste.novelty(item.post.traits, affinity) + Taste.unit(seed + "x" + item.post.id) + (item.score < -6 ? -20 : 0) - third
                    : item.score - 2.5 * alike - Taste.repeatPenalty(scenes[item.post.traits?["scene"] ?? ""] ?? 0) - third
                if value > bestValue {
                    bestValue = value
                    best = i
                }
            }
            let pick = left.remove(at: best).post
            out.append(pick)
            if let scene = pick.traits?["scene"] { scenes[scene, default: 0] += 1 }
            last.append(pick.traits)
            if last.count > 2 { last.removeFirst() }
        }
        return out
    }
}
