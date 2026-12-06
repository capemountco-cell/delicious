import XCTest
@testable import DeliciousKit

final class ResolverTests: XCTestCase {
    // MARK: Reddit

    func testRedditJSONURL() {
        XCTAssertEqual(
            RedditResolver.jsonURL(for: URL(string: "https://reddit.com/r/oddlysatisfying/top/?t=week")!)?.absoluteString,
            "https://www.reddit.com/r/oddlysatisfying/top.json?t=week&raw_json=1&limit=100"
        )
        XCTAssertEqual(
            RedditResolver.jsonURL(for: URL(string: "https://redd.it/1abcde")!)?.absoluteString,
            "https://www.reddit.com/comments/1abcde.json?raw_json=1&limit=100"
        )
        XCTAssertTrue(RedditResolver.needsRedirect(URL(string: "https://www.reddit.com/r/aww/s/XyZ123")!))
        XCTAssertFalse(RedditResolver.needsRedirect(URL(string: "https://www.reddit.com/r/aww/")!))
    }

    func testVRedditIsDirectHLS() {
        let v = RedditResolver.directVideo(for: URL(string: "https://v.redd.it/k3j2h1")!)
        XCTAssertEqual(v?.url.absoluteString, "https://v.redd.it/k3j2h1/HLSPlaylist.m3u8")
    }

    static let redditListing = """
    {"kind":"Listing","data":{"children":[
      {"kind":"t3","data":{"title":"Cat &amp; box","subreddit_name_prefixed":"r/aww","permalink":"/r/aww/comments/1/cat/",
        "secure_media":{"reddit_video":{"hls_url":"https://v.redd.it/aaa/HLSPlaylist.m3u8?a=1","fallback_url":"https://v.redd.it/aaa/DASH_720.mp4"}},
        "preview":{"images":[{"source":{"url":"https://preview.redd.it/aaa.jpg?s=1&amp;w=2"}}]}}},
      {"kind":"t3","data":{"title":"Just a picture","subreddit_name_prefixed":"r/aww","url":"https://i.redd.it/pic.jpg"}},
      {"kind":"t3","data":{"title":"Imgur gif","subreddit_name_prefixed":"r/aww","url_overridden_by_dest":"https://i.imgur.com/zzz.gifv"}},
      {"kind":"t3","data":{"title":"Crosspost","subreddit_name_prefixed":"r/aww",
        "crosspost_parent_list":[{"media":{"reddit_video":{"fallback_url":"https://v.redd.it/bbb/DASH_480.mp4"}}}]}},
      {"kind":"t3","data":{"title":"Gif preview","subreddit_name_prefixed":"r/aww",
        "preview":{"reddit_video_preview":{"fallback_url":"https://v.redd.it/ccc/DASH_360.mp4"}}}}
    ]}}
    """

    func testRedditListingParse() {
        let parsed = RedditResolver.parse(Data(Self.redditListing.utf8))
        XCTAssertEqual(parsed.title, "r/aww")
        XCTAssertEqual(parsed.videos.map(\.url.absoluteString), [
            "https://v.redd.it/aaa/HLSPlaylist.m3u8?a=1",
            "https://i.imgur.com/zzz.mp4",
            "https://v.redd.it/bbb/DASH_480.mp4",
            "https://v.redd.it/ccc/DASH_360.mp4",
        ])
        XCTAssertEqual(parsed.videos[0].title, "Cat & box")
        XCTAssertEqual(parsed.videos[0].poster?.absoluteString, "https://preview.redd.it/aaa.jpg?s=1&w=2")
        XCTAssertEqual(parsed.videos[0].referer?.absoluteString, "https://www.reddit.com/r/aww/comments/1/cat/")
    }

    func testRedditPostArrayParseUsesPostTitle() {
        let json = """
        [{"kind":"Listing","data":{"children":[{"kind":"t3","data":{"title":"One post","subreddit_name_prefixed":"r/x",
          "media":{"reddit_video":{"hls_url":"https://v.redd.it/one/HLSPlaylist.m3u8"}}}}]}},
         {"kind":"Listing","data":{"children":[{"kind":"t1","data":{"body":"comment"}}]}}]
        """
        let parsed = RedditResolver.parse(Data(json.utf8))
        XCTAssertEqual(parsed.title, "One post")
        XCTAssertEqual(parsed.videos.count, 1)
    }

    // MARK: X, Streamable, TikTok

    func testXStatusAndParse() {
        XCTAssertEqual(XResolver.statusID(URL(string: "https://x.com/someone/status/1234567890?s=20")!), "1234567890")
        XCTAssertEqual(XResolver.statusID(URL(string: "https://mobile.twitter.com/a/status/42")!), "42")
        XCTAssertNil(XResolver.statusID(URL(string: "https://x.com/someone")!))
        XCTAssertNil(XResolver.statusID(URL(string: "https://example.com/a/status/1")!))

        let json = """
        {"code":200,"tweet":{"text":"look","author":{"name":"Chef"},"media":{"videos":[
          {"type":"video","url":"https://video.twimg.com/ext_tw_video/1/vid/720x1280/a.mp4","thumbnail_url":"https://pbs.twimg.com/a.jpg"},
          {"type":"gif","url":"https://video.twimg.com/tweet_video/b.mp4"}]}}}
        """
        let parsed = XResolver.parse(Data(json.utf8), source: URL(string: "https://x.com/a/status/1")!)
        XCTAssertEqual(parsed.title, "Chef: look")
        XCTAssertEqual(parsed.videos.count, 2)
        XCTAssertEqual(parsed.videos[0].poster?.absoluteString, "https://pbs.twimg.com/a.jpg")
    }

    func testStreamable() {
        XCTAssertEqual(StreamableResolver.apiURL(for: URL(string: "https://streamable.com/e/abc12")!)?.absoluteString, "https://api.streamable.com/videos/abc12")
        let json = #"{"title":"Goal","thumbnail_url":"//cdn-cf-east.streamable.com/image/abc12.jpg","files":{"mp4":{"url":"//cdn-cf-east.streamable.com/video/mp4/abc12.mp4?token=x"}}}"#
        let parsed = StreamableResolver.parse(Data(json.utf8), source: URL(string: "https://streamable.com/abc12")!)
        XCTAssertEqual(parsed.videos.first?.url.absoluteString, "https://cdn-cf-east.streamable.com/video/mp4/abc12.mp4?token=x")
        XCTAssertEqual(parsed.title, "Goal")
    }

    func testTikTok() {
        let video = URL(string: "https://www.tiktok.com/@chef/video/7300000000000000000")!
        let profile = URL(string: "https://www.tiktok.com/@chef?lang=en")!
        XCTAssertNil(TikTokResolver.profileName(video))
        XCTAssertEqual(TikTokResolver.profileName(profile), "chef")
        XCTAssertTrue(TikTokResolver.apiURL(for: video)!.absoluteString.hasPrefix("https://www.tikwm.com/api/?url="))
        XCTAssertEqual(TikTokResolver.apiURL(for: profile)?.absoluteString, "https://www.tikwm.com/api/user/posts?unique_id=chef&count=35")

        let single = #"{"code":0,"data":{"title":"Noodles","play":"https://v16.tiktokcdn.com/a.mp4","cover":"https://p16.tiktokcdn.com/a.jpg"}}"#
        XCTAssertEqual(TikTokResolver.parse(Data(single.utf8), source: video).videos.map(\.url.absoluteString), ["https://v16.tiktokcdn.com/a.mp4"])

        let list = #"{"code":0,"data":{"videos":[{"title":"1","play":"/video/media/play/1.mp4"},{"title":"2","hdplay":"https://cdn.x/2.mp4","play":"https://cdn.x/2sd.mp4"}]}}"#
        let parsed = TikTokResolver.parse(Data(list.utf8), source: profile)
        XCTAssertEqual(parsed.title, "@chef")
        XCTAssertEqual(parsed.videos.map(\.url.absoluteString), ["https://www.tikwm.com/video/media/play/1.mp4", "https://cdn.x/2.mp4"])
    }

    // MARK: FeedResolver end to end (stubbed network)

    func testDirectFileNeedsNoNetwork() async throws {
        let http = StubHTTP()
        let feed = try await FeedResolver(http: http, server: nil).resolve(URL(string: "https://cdn.example.com/a/loop.mp4")!)
        XCTAssertEqual(feed.videos.map(\.url.absoluteString), ["https://cdn.example.com/a/loop.mp4"])
        XCTAssertTrue(http.requested.isEmpty)
    }

    func testGenericPageResolvesWithMobileUserAgent() async throws {
        let http = StubHTTP()
        http.on("https://blog.example.com/post", #"<title>Clips</title><video src="/v/1.mp4"></video><video src="/v/2.mp4"></video>"#)
        let feed = try await FeedResolver(http: http, server: nil).resolve(URL(string: "https://blog.example.com/post")!)
        XCTAssertEqual(feed.title, "Clips")
        XCTAssertEqual(feed.videos.count, 2)
        XCTAssertEqual(http.headersSeen["https://blog.example.com/post"]?["User-Agent"], UserAgent.mobileSafari)
    }

    func testExtensionlessLinkServingVideo() async throws {
        let http = StubHTTP()
        http.on("https://files.example.com/get?id=9", "binary", contentType: "video/mp4")
        let feed = try await FeedResolver(http: http, server: nil).resolve(URL(string: "https://files.example.com/get?id=9")!)
        XCTAssertEqual(feed.videos.first?.url.absoluteString, "https://files.example.com/get?id=9")
    }

    func testPageWithoutVideosThrows() async {
        let http = StubHTTP()
        http.on("https://example.com/", "<html><body>Nothing here</body></html>")
        do {
            _ = try await FeedResolver(http: http, server: nil).resolve(URL(string: "https://example.com/")!)
            XCTFail("expected an error")
        } catch {
            XCTAssertEqual(error as? ResolveError, .noVideos)
        }
    }

    func testHTTPErrorSurfaces() async {
        let http = StubHTTP()
        http.on("https://example.com/gone", "x", status: 410)
        do {
            _ = try await FeedResolver(http: http, server: nil).resolve(URL(string: "https://example.com/gone")!)
            XCTFail("expected an error")
        } catch {
            XCTAssertEqual(error as? ResolveError, .http(410))
        }
    }

    func testRedditThroughResolver() async throws {
        let http = StubHTTP()
        http.on("https://www.reddit.com/r/aww.json?raw_json=1&limit=100", Self.redditListing, contentType: "application/json")
        let feed = try await FeedResolver(http: http, server: nil).resolve(URL(string: "https://www.reddit.com/r/aww/")!)
        XCTAssertEqual(feed.title, "r/aww")
        XCTAssertEqual(feed.videos.count, 4)
        XCTAssertEqual(http.headersSeen["https://www.reddit.com/r/aww.json?raw_json=1&limit=100"]?["User-Agent"], UserAgent.app)
    }

    func testRedditShareLinkIsFollowed() async throws {
        let http = StubHTTP()
        http.on("https://www.reddit.com/r/aww/s/abc", "<html></html>", finalURL: "https://www.reddit.com/r/aww/comments/1/cat/")
        http.on("https://www.reddit.com/r/aww/comments/1/cat.json?raw_json=1&limit=100", Self.redditListing)
        let feed = try await FeedResolver(http: http, server: nil).resolve(URL(string: "https://www.reddit.com/r/aww/s/abc")!)
        XCTAssertEqual(feed.videos.count, 4)
    }

    // MARK: Server first, device fallback

    let endpoint = URL(string: "https://proj.supabase.co/functions/v1/delicious-api")!

    func testServerAnswerIsUsed() async throws {
        let http = StubHTTP()
        let api = DeliciousAPI(endpoint: endpoint, publishableKey: "pk", http: http)
        let req = api.requestURL(for: URL(string: "https://site.example.com/p")!)!.absoluteString
        http.on(req, #"{"title":"From server","videos":[{"url":"https://cdn.example.com/s.mp4","poster":"https://cdn.example.com/s.jpg"},{"url":"not a url"}]}"#, contentType: "application/json")
        let feed = try await FeedResolver(http: http, server: api).resolve(URL(string: "https://site.example.com/p")!)
        XCTAssertEqual(feed.title, "From server")
        XCTAssertEqual(feed.videos.map(\.url.absoluteString), ["https://cdn.example.com/s.mp4"])
        XCTAssertEqual(http.headersSeen[req]?["apikey"], "pk")
    }

    func testFallsBackToDeviceWhenServerFailsOrFindsNothing() async throws {
        for serverBody in [nil, #"{"title":"x","videos":[]}"#] {
            let http = StubHTTP()
            let api = DeliciousAPI(endpoint: endpoint, publishableKey: "", http: http)
            let req = api.requestURL(for: URL(string: "https://site.example.com/p")!)!.absoluteString
            if let serverBody { http.on(req, serverBody) } else { http.fail(req) }
            http.on("https://site.example.com/p", #"<video src="local.mp4"></video>"#)
            let feed = try await FeedResolver(http: http, server: api).resolve(URL(string: "https://site.example.com/p")!)
            XCTAssertEqual(feed.videos.map(\.url.absoluteString), ["https://site.example.com/local.mp4"])
        }
    }
}
