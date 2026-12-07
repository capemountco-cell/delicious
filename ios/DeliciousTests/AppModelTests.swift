import DeliciousKit
import XCTest
@testable import Delicious

@MainActor
final class AppModelTests: XCTestCase {
    private func makeModel() -> (AppModel, LibraryStore, UserDefaults) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let store = LibraryStore(fileURL: dir.appendingPathComponent("library.json"))
        let defaults = UserDefaults(suiteName: "tests-\(UUID().uuidString)")!
        return (AppModel(store: store, defaults: defaults), store, defaults)
    }

    func testInvalidTextShowsErrorWithoutResolving() {
        let (model, _, _) = makeModel()
        model.open(text: "just some words")
        XCTAssertFalse(model.isResolving)
        XCTAssertEqual(model.errorMessage, ResolveError.invalidURL.errorDescription)
    }

    func testDirectVideoLinkOpensFullScreenAndIsSaved() async throws {
        let (model, store, defaults) = makeModel()
        defaults.set(false, forKey: Settings.serverParsingKey) // no network in tests
        model.open(text: "watch https://cdn.example.com/clips/loop.mp4")
        XCTAssertTrue(model.isResolving)
        for _ in 0..<100 where model.presented == nil { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertFalse(model.isResolving)
        XCTAssertEqual(model.presented?.videos.first?.url.absoluteString, "https://cdn.example.com/clips/loop.mp4")
        XCTAssertEqual(store.load().count, 1)
    }

    func testLastIndexAndRemovePersist() async throws {
        let (model, store, defaults) = makeModel()
        defaults.set(false, forKey: Settings.serverParsingKey)
        model.open(url: URL(string: "https://cdn.example.com/a.mp4")!)
        for _ in 0..<100 where model.presented == nil { try await Task.sleep(nanoseconds: 20_000_000) }
        let feed = try XCTUnwrap(model.presented)
        model.setLastIndex(0, for: feed.id)
        XCTAssertEqual(store.load().first?.lastIndex, 0)
        model.remove(feed)
        XCTAssertTrue(store.load().isEmpty)
    }

    func testDeepLinkFormats() async throws {
        let (model, _, defaults) = makeModel()
        defaults.set(false, forKey: Settings.serverParsingKey)
        model.handleDeepLink(URL(string: "delicious://open?url=https%3A%2F%2Fcdn.example.com%2Fx.mp4")!)
        for _ in 0..<100 where model.presented == nil { try await Task.sleep(nanoseconds: 20_000_000) }
        XCTAssertEqual(model.presented?.videos.first?.url.absoluteString, "https://cdn.example.com/x.mp4")
    }

    func testServerEndpointIsConfiguredInInfoPlist() {
        XCTAssertNotNil(AppModel.serverAPI(http: URLSessionHTTPClient()))
    }

    func testPlaybackStartsMutedByDefault() {
        let defaults = UserDefaults(suiteName: "tests-\(UUID().uuidString)")!
        XCTAssertTrue(Settings.isMuted(soundOn: Settings.soundOn(in: defaults)))
        let slot = PlayerSlot(video: FeedVideo(url: URL(string: "https://cdn.example.com/a.mp4")!), muted: true)
        XCTAssertTrue(slot.player.isMuted)
        slot.teardown()
    }

    func testFeedPlaybackKeepsOnlyNeighbours() {
        let playback = FeedPlayback()
        let videos = (0..<6).map { FeedVideo(url: URL(string: "https://cdn.example.com/\($0).mp4")!) }
        playback.configure(videos: videos, muted: true)
        playback.focus(on: 0)
        XCTAssertEqual(Set(playback.slots.keys), [0, 1])
        playback.focus(on: 3)
        XCTAssertEqual(Set(playback.slots.keys), [2, 3, 4])
        XCTAssertEqual(playback.current, 3)
        XCTAssertTrue(playback.slots.values.allSatisfy { $0.player.isMuted })
        playback.setMuted(false)
        XCTAssertTrue(playback.slots.values.allSatisfy { !$0.player.isMuted })
        playback.stopAll()
        XCTAssertTrue(playback.slots.isEmpty)
    }
}

@MainActor
final class GeneratedModelTests: XCTestCase {
    private func defaults() -> UserDefaults { UserDefaults(suiteName: "tests-\(UUID().uuidString)")! }

    func testLikesPersistAcrossLaunches() {
        let d = defaults()
        let post = Post(id: "p1", imageURL: URL(string: "https://cdn.example.com/p1.png"))
        let model = GeneratedModel(api: nil, defaults: d)
        XCTAssertFalse(model.isLiked(post))
        model.setLiked(true, for: post)
        XCTAssertTrue(model.isLiked(post))
        XCTAssertTrue(GeneratedModel(api: nil, defaults: d).isLiked(post), "likes are kept on this iPhone")
        model.setLiked(false, for: post)
        XCTAssertFalse(GeneratedModel(api: nil, defaults: d).isLiked(post))
    }

    func testLikesFillSavedNewestFirst() {
        let d = defaults()
        let model = GeneratedModel(api: nil, defaults: d)
        let a = Post(id: "a", imageURL: URL(string: "https://cdn.example.com/a.png"))
        let b = Post(id: "b", imageURL: URL(string: "https://cdn.example.com/b.png"))
        model.setLiked(true, for: a)
        model.setLiked(true, for: b)
        XCTAssertEqual(model.savedPosts.map(\.id), ["b", "a"])
        XCTAssertEqual(GeneratedModel(api: nil, defaults: d).likedIDs, ["b", "a"], "order is kept")
        model.setLiked(false, for: b)
        XCTAssertEqual(model.savedPosts.map(\.id), ["a"])
    }

    func testDeviceIDIsStable() {
        let d = defaults()
        let a = GeneratedModel(api: nil, defaults: d).deviceID
        XCTAssertTrue(a.hasPrefix("ios-"))
        XCTAssertEqual(GeneratedModel(api: nil, defaults: d).deviceID, a)
    }

    func testWithoutServerNothingLoadsOrCrashes() async {
        let model = GeneratedModel(api: nil, defaults: defaults())
        await model.loadMore()
        XCTAssertTrue(model.posts.isEmpty)
        model.record(EngagementEvent(postID: "p", type: .view))
        model.flush()
        model.clearLikes()
        XCTAssertTrue(model.liked.isEmpty)
    }
}
