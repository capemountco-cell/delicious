import XCTest
@testable import DeliciousKit

final class LibraryTests: XCTestCase {
    func video(_ n: Int) -> FeedVideo { FeedVideo(url: URL(string: "https://cdn.example.com/\(n).mp4")!) }

    func resolved(_ source: String, _ ids: [Int], title: String = "T") -> ResolvedFeed {
        ResolvedFeed(sourceURL: URL(string: source)!, title: title, videos: ids.map(video))
    }

    func testUpsertAddsNewestFirst() {
        let t0 = Date(timeIntervalSince1970: 0)
        var (feeds, _) = LibraryOps.upsert(resolved("https://a.com/x", [1]), into: [], now: t0)
        (feeds, _) = LibraryOps.upsert(resolved("https://b.com/y", [2]), into: feeds, now: t0.addingTimeInterval(1))
        XCTAssertEqual(feeds.map(\.sourceURL.host), ["b.com", "a.com"])
    }

    func testUpsertSameLinkRefreshesAndKeepsPosition() {
        let t0 = Date(timeIntervalSince1970: 0)
        var (feeds, first) = LibraryOps.upsert(resolved("https://www.a.com/x/", [1, 2, 3], title: "Old"), into: [], now: t0)
        feeds = LibraryOps.setLastIndex(2, feedID: first.id, in: feeds) // on video 3
        let (after, feed) = LibraryOps.upsert(resolved("https://a.com/x", [0, 1, 2, 3, 4], title: "New"), into: feeds, now: t0.addingTimeInterval(5))
        XCTAssertEqual(after.count, 1)
        XCTAssertEqual(feed.id, first.id)
        XCTAssertEqual(feed.title, "New")
        XCTAssertEqual(feed.lastIndex, 3) // video 3 moved to index 3
        XCTAssertEqual(feed.createdAt, t0)
        XCTAssertEqual(feed.updatedAt, t0.addingTimeInterval(5))
    }

    func testUpsertResetsPositionWhenVideoGone() {
        var (feeds, first) = LibraryOps.upsert(resolved("https://a.com/x", [1, 2]), into: [], now: Date())
        feeds = LibraryOps.setLastIndex(1, feedID: first.id, in: feeds)
        let (_, feed) = LibraryOps.upsert(resolved("https://a.com/x", [7, 8]), into: feeds, now: Date())
        XCTAssertEqual(feed.lastIndex, 0)
    }

    func testSetLastIndexClamps() {
        let (feeds, feed) = LibraryOps.upsert(resolved("https://a.com/x", [1, 2]), into: [], now: Date())
        XCTAssertEqual(LibraryOps.setLastIndex(99, feedID: feed.id, in: feeds)[0].lastIndex, 1)
        XCTAssertEqual(LibraryOps.setLastIndex(-3, feedID: feed.id, in: feeds)[0].lastIndex, 0)
    }

    func testTouchAndRemove() {
        var (feeds, a) = LibraryOps.upsert(resolved("https://a.com", [1]), into: [], now: Date())
        (feeds, _) = LibraryOps.upsert(resolved("https://b.com", [2]), into: feeds, now: Date())
        feeds = LibraryOps.touch(a.id, in: feeds, now: Date())
        XCTAssertEqual(feeds.first?.id, a.id)
        feeds = LibraryOps.remove(a.id, from: feeds)
        XCTAssertEqual(feeds.map(\.sourceURL.host), ["b.com"])
    }

    func testStoreRoundTrip() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let store = LibraryStore(fileURL: dir.appendingPathComponent("library.json"))
        XCTAssertEqual(store.load(), [])
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let (feeds, _) = LibraryOps.upsert(
            ResolvedFeed(sourceURL: URL(string: "https://a.com/x")!, title: "Saved", videos: [
                FeedVideo(url: URL(string: "https://cdn/1.mp4")!, title: "One", poster: URL(string: "https://cdn/1.jpg"), referer: URL(string: "https://a.com/x")),
            ]),
            into: [], now: now
        )
        try store.save(feeds)
        XCTAssertEqual(store.load(), feeds)
        try? FileManager.default.removeItem(at: dir)
    }

    func testCorruptFileLoadsEmpty() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".json")
        try Data("{nope".utf8).write(to: file)
        XCTAssertEqual(LibraryStore(fileURL: file).load(), [])
    }

    func testPreloadWindow() {
        XCTAssertEqual(PreloadWindow.indices(around: 0, count: 5), [0, 1])
        XCTAssertEqual(PreloadWindow.indices(around: 2, count: 5), [2, 3, 1])
        XCTAssertEqual(PreloadWindow.indices(around: 4, count: 5, radius: 2), [4, 3, 2])
        XCTAssertEqual(PreloadWindow.indices(around: 9, count: 3), [2, 1])
        XCTAssertEqual(PreloadWindow.indices(around: 0, count: 0), [])
    }

    func testSoundIsOffByDefault() {
        let defaults = UserDefaults(suiteName: "test-\(UUID().uuidString)")!
        XCTAssertFalse(Settings.soundOnDefault)
        XCTAssertFalse(Settings.soundOn(in: defaults))
        XCTAssertTrue(Settings.isMuted(soundOn: Settings.soundOn(in: defaults)))
        defaults.set(true, forKey: Settings.soundOnKey)
        XCTAssertFalse(Settings.isMuted(soundOn: Settings.soundOn(in: defaults)))
    }
}
