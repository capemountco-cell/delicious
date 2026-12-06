import XCTest
@testable import DeliciousKit

final class TasteTests: XCTestCase {
    private func traits(scene: String, outfit: String, hair: String = "h1") -> [String: String] {
        ["scene": scene, "outfit": outfit, "hair": hair, "skin": "s", "figure": "f", "pose": "p"]
    }

    func testPassiveWatchingWeights() {
        XCTAssertLessThan(Taste.weight(.watch, valueMs: 1200, durationMs: 6000), -1, "under 3 s is a no")
        XCTAssertLessThan(Taste.weight(.watch, valueMs: 2900, durationMs: 10000), 0)
        XCTAssertGreaterThan(Taste.weight(.watch, valueMs: 5000, durationMs: 10000), 0)
        XCTAssertGreaterThan(Taste.weight(.watch, valueMs: 10000, durationMs: 10000), Taste.weight(.watch, valueMs: 5000, durationMs: 10000))
        XCTAssertEqual(Taste.weight(.like) + Taste.weight(.unlike), 0)
        XCTAssertGreaterThan(Taste.weight(.audio), 0)
        XCTAssertLessThan(Taste.weight(.notInterested), -Taste.weight(.like))
    }

    func testRerankMovesLikedLooksUpAndSkippedLooksDown() {
        let a = traits(scene: "pool", outfit: "bikini")
        let b = traits(scene: "club", outfit: "dress")
        let upcoming = [
            Post(id: "like-b", traits: traits(scene: "club", outfit: "dress", hair: "h2"), score: 1),
            Post(id: "like-a", traits: traits(scene: "pool", outfit: "bikini", hair: "h3"), score: 0.5),
        ]
        var session = SessionTaste()
        session.learn(.watch, traits: b, valueMs: 900, durationMs: 6000)
        session.learn(.like, traits: a)
        XCTAssertEqual(session.rerank(upcoming, seed: "dev", offset: 0).map(\.id), ["like-a", "like-b"])
    }

    func testConsecutivePostsStayDifferent() {
        var session = SessionTaste()
        let fav = traits(scene: "pool", outfit: "bikini")
        session.learn(.like, traits: fav)
        let twins = (0..<4).map { Post(id: "twin\($0)", traits: traits(scene: "pool", outfit: "bikini", hair: "t\($0)"), score: 2) }
        let others = (0..<4).map { Post(id: "other\($0)", traits: traits(scene: "s\($0)", outfit: "o\($0)", hair: "x\($0)"), score: 1.5) }
        let order = session.rerank(twins + others, seed: "dev", offset: 0).map(\.id)
        XCTAssertEqual(order.count, 8)
        XCTAssertTrue(order[0].hasPrefix("twin"))
        for i in 2..<order.count {
            XCTAssertFalse(order[(i - 2)...i].allSatisfy { $0.hasPrefix("twin") }, "never three alike in a row")
        }
    }

    func testDecodesTraitsAndScore() throws {
        let json = #"{"id":"a","image_url":"https://cdn.example.com/a.png","traits":{"scene":"pool"},"score":1.25}"#
        let post = try JSONDecoder().decode(Post.self, from: Data(json.utf8))
        XCTAssertEqual(post.traits?["scene"], "pool")
        XCTAssertEqual(post.score, 1.25)
        let bare = try JSONDecoder().decode(Post.self, from: Data(#"{"id":"b"}"#.utf8))
        XCTAssertNil(bare.traits)
    }

    func testUnitMatchesServerHash() {
        // Same FNV-1a as the server's unit(); the value for "x" is fixed.
        XCTAssertEqual(Taste.unit("x"), Double(UInt32(0xfd0c5087)) / 4_294_967_296, accuracy: 1e-12)
    }

    func testSceneRepeatsDecayToAFloorAndSharesLead() {
        XCTAssertEqual(Taste.repeatPenalty(0), 0)
        XCTAssertLessThan(Taste.repeatPenalty(1), Taste.repeatPenalty(2))
        XCTAssertLessThanOrEqual(Taste.repeatPenalty(30), 1.125 + 1e-9)
        XCTAssertGreaterThan(Taste.weight(.share), Taste.weight(.like))
    }
}
