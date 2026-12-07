import XCTest
@testable import DeliciousKit

final class GeneratedTests: XCTestCase {
    private let base = URL(string: "https://api.example.com/functions/v1/delicious-app")!

    func testDecodesFeedPage() async throws {
        let http = StubHTTP()
        let api = GeneratedAPI(base: base, http: http)
        http.on(api.feedURL(deviceID: "dev").absoluteString, """
        {"posts":[
          {"id":"a","kind":"video","video_url":"https://cdn.example.com/a.mp4","image_url":"https://cdn.example.com/a.png","caption":"Hi","has_voice":true,"likes":3,"created_at":"2026-12-06T13:00:00Z"},
          {"id":"b","kind":"image","video_url":null,"image_url":"https://cdn.example.com/b.png","caption":null,"has_voice":false,"likes":-2,"created_at":"2026-12-06T12:00:00Z"}
        ],"next_before":"2026-12-06T12:00:00Z"}
        """, contentType: "application/json")
        let page = try await api.feed(deviceID: "dev")
        XCTAssertEqual(page.posts.count, 2)
        XCTAssertEqual(page.posts[0].videoURL?.absoluteString, "https://cdn.example.com/a.mp4")
        XCTAssertTrue(page.posts[0].hasVoice)
        XCTAssertNil(page.posts[1].videoURL)
        XCTAssertEqual(page.posts[1].likes, 0, "negative counts are clamped")
        XCTAssertEqual(page.nextBefore, "2026-12-06T12:00:00Z")
    }

    func testFeedURLCarriesDeviceAndExclusions() {
        let api = GeneratedAPI(base: base, http: StubHTTP())
        let url = api.feedURL(deviceID: "ios-1", exclude: ["a", "b"])
        XCTAssertEqual(url.path, "/functions/v1/delicious-app/feed")
        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        XCTAssertEqual(items.first(where: { $0.name == "device_id" })?.value, "ios-1")
        XCTAssertEqual(items.first(where: { $0.name == "exclude" })?.value, "a,b")
        XCTAssertEqual(items.first(where: { $0.name == "limit" })?.value, "10")
        XCTAssertNil(URLComponents(url: api.feedURL(deviceID: "x"), resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "exclude" }))
    }

    func testPostsByIDKeepOrder() async throws {
        let http = StubHTTP()
        let api = GeneratedAPI(base: base, http: http)
        http.on(api.postsURL(ids: ["b", "a"]).absoluteString, """
        {"posts":[{"id":"b","image_url":"https://cdn.example.com/b.png"},{"id":"a","image_url":"https://cdn.example.com/a.png"}]}
        """, contentType: "application/json")
        let posts = try await api.posts(ids: ["b", "a"])
        XCTAssertEqual(posts.map(\.id), ["b", "a"])
        let none = try await api.posts(ids: [])
        XCTAssertTrue(none.isEmpty)
    }

    func testLockedFeedCarriesAccess() async throws {
        let http = StubHTTP()
        let api = GeneratedAPI(base: base, http: http)
        http.on(api.feedURL(deviceID: "dev").absoluteString, """
        {"posts":[
          {"id":"a","kind":"image","video_url":null,"has_video":true,"image_url":"https://cdn.example.com/a.png"},
          {"id":"b","kind":"video","video_url":"https://cdn.example.com/b.mp4","image_url":"https://cdn.example.com/b.png"}
        ],"next_before":null,"access":{"paywall":true,"subscribed":false,"expires_at":null,"price":0.99,"currency":"USDC"}}
        """, contentType: "application/json")
        let page = try await api.feed(deviceID: "dev")
        XCTAssertTrue(page.posts[0].hasVideo)
        XCTAssertNil(page.posts[0].videoURL)
        XCTAssertTrue(page.posts[1].hasVideo, "a post with a video URL has a video")
        let access = try XCTUnwrap(page.access)
        XCTAssertTrue(access.isLocked)
        XCTAssertEqual(access.price, 0.99)
        XCTAssertFalse(Access(paywall: true, subscribed: true).isLocked)
        XCTAssertFalse(Access().isLocked)
    }

    func testPaymentRequestAndCheck() async throws {
        let http = StubHTTP()
        let api = GeneratedAPI(base: base, http: http)
        let id = "6f1c2d9e-0000-4000-8000-000000000001"
        http.on(base.appendingPathComponent("pay").absoluteString, """
        {"id":"\(id)","status":"pending","amount":0.99,"currency":"USDC","network":"Solana","recipient":"Wallet111","reference":"Ref111","url":"solana:Wallet111?amount=0.99","expires_at":"2026-12-07T12:30:00.000Z"}
        """, contentType: "application/json")
        http.on(api.paymentURL(id: id, deviceID: "dev").absoluteString, """
        {"id":"\(id)","status":"paid","amount":0.99,"currency":"USDC","recipient":"Wallet111","url":"solana:Wallet111?amount=0.99","expires_at":"2026-12-07T12:30:00.000Z",
         "access":{"paywall":true,"subscribed":true,"expires_at":"2027-01-06T12:00:00.000Z","price":0.99,"currency":"USDC"}}
        """, contentType: "application/json")
        let p = try await api.startPayment(deviceID: "dev")
        XCTAssertEqual(p.url, "solana:Wallet111?amount=0.99")
        XCTAssertFalse(p.isPaid)
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: http.postedBodies[0]) as? [String: Any])
        XCTAssertEqual(body["device_id"] as? String, "dev")
        let checked = try await api.checkPayment(id: id, deviceID: "dev")
        XCTAssertTrue(checked.isPaid)
        XCTAssertEqual(checked.access?.subscribed, true)
        XCTAssertEqual(api.paymentURL(id: id, deviceID: "dev").path, "/functions/v1/delicious-app/pay/\(id)")
        let items = URLComponents(url: api.postsURL(ids: ["a"], deviceID: "dev"), resolvingAgainstBaseURL: false)?.queryItems ?? []
        XCTAssertEqual(items.first(where: { $0.name == "device_id" })?.value, "dev")
    }

    func testServerErrorMessageIsShown() async {
        let http = StubHTTP()
        let api = GeneratedAPI(base: base, http: http)
        http.on(base.appendingPathComponent("audio").absoluteString, #"{"error":"Voice limit reached for today"}"#, status: 429, contentType: "application/json")
        do {
            _ = try await api.voice(postID: "p", deviceID: "d")
            XCTFail("expected an error")
        } catch {
            XCTAssertEqual(error as? GeneratedError, .server("Voice limit reached for today"))
        }
    }

    func testVoiceAndEventsPostJSON() async throws {
        let http = StubHTTP()
        let api = GeneratedAPI(base: base, http: http)
        http.on(base.appendingPathComponent("audio").absoluteString, #"{"url":"https://cdn.example.com/v.mp3","text":"Hey you"}"#, contentType: "application/json")
        http.on(base.appendingPathComponent("events").absoluteString, #"{"accepted":1}"#, contentType: "application/json")
        let voice = try await api.voice(postID: "p1", deviceID: "dev")
        XCTAssertEqual(voice.url.absoluteString, "https://cdn.example.com/v.mp3")
        XCTAssertEqual(voice.text, "Hey you")
        try await api.send([EngagementEvent(postID: "p1", type: .watch, valueMs: 4200)], deviceID: "dev")

        let bodies = http.postedBodies
        XCTAssertEqual(bodies.count, 2)
        let audio = try XCTUnwrap(JSONSerialization.jsonObject(with: bodies[0]) as? [String: Any])
        XCTAssertEqual(audio["post_id"] as? String, "p1")
        XCTAssertEqual(audio["platform"] as? String, "ios")
        let events = try XCTUnwrap(JSONSerialization.jsonObject(with: bodies[1]) as? [String: Any])
        XCTAssertEqual(events["device_id"] as? String, "dev")
        let first = try XCTUnwrap((events["events"] as? [[String: Any]])?.first)
        XCTAssertEqual(first["post_id"] as? String, "p1")
        XCTAssertEqual(first["type"] as? String, "watch")
        XCTAssertEqual(first["value_ms"] as? Int, 4200)
    }

    func testBatcherSplitsAndDropsFlicks() {
        var b = EventBatcher(maxBatch: 3)
        for i in 0..<7 { b.add(EngagementEvent(postID: "\(i)", type: .view)) }
        b.add(EngagementEvent(postID: "x", type: .watch, valueMs: 120))
        b.add(EngagementEvent(postID: "x", type: .watch))
        XCTAssertTrue(b.isFull)
        let batches = b.drain()
        XCTAssertEqual(batches.map(\.count), [3, 3, 1])
        XCTAssertTrue(b.pending.isEmpty)
        XCTAssertTrue(b.drain().isEmpty)
    }

    func testAppendingSkipsDuplicatesAndEmptyPosts() {
        let a = Post(id: "a", imageURL: URL(string: "https://x/a.png"))
        let b = Post(id: "b", videoURL: URL(string: "https://x/b.mp4"))
        let empty = Post(id: "c")
        let list = PostList.appending([a, b, a, empty], to: [a])
        XCTAssertEqual(list.map(\.id), ["a", "b"])
    }

    func testCompactCounts() {
        XCTAssertEqual(CountFormat.compact(0), "0")
        XCTAssertEqual(CountFormat.compact(999), "999")
        XCTAssertEqual(CountFormat.compact(1234), "1.2K")
        XCTAssertEqual(CountFormat.compact(1000), "1K")
        XCTAssertEqual(CountFormat.compact(25_400), "25K")
        XCTAssertEqual(CountFormat.compact(2_000_000), "2M")
    }

    func testFeedNeverEndsAndRepeatsAreSpacedOut() {
        let ids = (0..<10).map { "p\($0)" }
        let page = ids.map { Post(id: $0, imageURL: URL(string: "https://cdn.example.com/\($0).png")) }
        var list = PostList.extending([], with: page)
        XCTAssertEqual(list.map(\.feedKey), ids)
        // The two just seen are skipped; everything else comes round again, 8+ swipes apart.
        list = PostList.extending(list, with: [page[9], page[8]] + page)
        XCTAssertEqual(list.dropFirst(10).map(\.feedKey), ids.map { $0 + "#1" })
        for i in PostList.repeatGap..<list.count {
            XCTAssertFalse(list[(i - PostList.repeatGap)..<i].contains { $0.id == list[i].id }, "repeat too soon at \(i)")
        }
        XCTAssertEqual(Set(list.map(\.feedKey)).count, list.count)
        XCTAssertEqual(list[10].id, "p0", "a repeat keeps its real id for engagement")
    }
}
