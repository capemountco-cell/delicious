import XCTest
@testable import DeliciousKit

final class HTMLVideoExtractorTests: XCTestCase {
    let page = URL(string: "https://videos.example.com/gallery/today")!

    func testOpenGraphVideoAndMetadata() {
        let html = """
        <html><head>
        <meta property="og:title" content="Sunday &amp; Pasta">
        <meta property="og:image" content="/img/cover.jpg">
        <meta property="og:video:secure_url" content="https://cdn.example.com/v/pasta.mp4">
        </head><body></body></html>
        """
        let result = HTMLVideoExtractor.extract(html: html, pageURL: page)
        XCTAssertEqual(result.title, "Sunday & Pasta")
        XCTAssertEqual(result.videos.map(\.url.absoluteString), ["https://cdn.example.com/v/pasta.mp4"])
        XCTAssertEqual(result.videos.first?.poster?.absoluteString, "https://videos.example.com/img/cover.jpg")
        XCTAssertEqual(result.videos.first?.referer, page)
    }

    func testVideoAndSourceTagsResolveRelativeAndSkipWebM() {
        let html = """
        <video poster="p1.jpg" src="clips/one.mp4"></video>
        <video controls>
          <source src="/two.webm" type="video/webm">
          <source src="/two.mpd" type="application/dash+xml">
          <source src="/two.ogv">
          <source src='/two.mp4' type='video/mp4'>
        </video>
        <video data-src="//cdn.example.com/three.m3u8"></video>
        """
        let result = HTMLVideoExtractor.extract(html: html, pageURL: page)
        XCTAssertEqual(result.videos.map(\.url.absoluteString), [
            "https://videos.example.com/gallery/clips/one.mp4",
            "https://videos.example.com/two.mp4",
            "https://cdn.example.com/three.m3u8",
        ])
        XCTAssertEqual(result.videos.first?.poster?.absoluteString, "https://videos.example.com/gallery/p1.jpg")
    }

    func testExtensionlessVideoSrcIsTrusted() {
        let html = #"<video src="https://stream.example.com/play/12345"></video>"#
        let result = HTMLVideoExtractor.extract(html: html, pageURL: page)
        XCTAssertEqual(result.videos.map(\.url.absoluteString), ["https://stream.example.com/play/12345"])
    }

    func testOGVideoPlayerPageIsIgnored() {
        let html = #"<meta property="og:video" content="https://www.youtube.com/embed/abc">"#
        XCTAssertTrue(HTMLVideoExtractor.extract(html: html, pageURL: page).videos.isEmpty)
    }

    func testOGVideoWithVideoTypeIsTrusted() {
        let html = """
        <meta property="og:video" content="https://cdn.example.com/stream/77">
        <meta property="og:video:type" content="video/mp4">
        """
        XCTAssertEqual(HTMLVideoExtractor.extract(html: html, pageURL: page).videos.count, 1)
    }

    func testLinksToFilesAndDirectoryListings() {
        let html = """
        <a href="a.mp4">a.mp4</a> <a href="b.MOV">b</a> <a href="notes.txt">notes</a> <a href="/about">About</a>
        """
        let result = HTMLVideoExtractor.extract(html: html, pageURL: URL(string: "https://files.example.com/media/")!)
        XCTAssertEqual(result.videos.map(\.url.absoluteString), [
            "https://files.example.com/media/a.mp4",
            "https://files.example.com/media/b.MOV",
        ])
    }

    func testEscapedURLsInScripts() {
        let html = """
        <script>window.__DATA__ = {"items":[{"video_url":"https:\\/\\/cdn.example.com\\/x\\/1.mp4?sig=a\\u0026e=2"},{"hls":"https:\\u002F\\u002Fcdn.example.com\\u002Fx\\u002F2.m3u8"}]}</script>
        <script>var other = "https://cdn.example.com/x/3.mp4";</script>
        """
        let result = HTMLVideoExtractor.extract(html: html, pageURL: page)
        XCTAssertEqual(result.videos.map(\.url.absoluteString), [
            "https://cdn.example.com/x/1.mp4?sig=a&e=2",
            "https://cdn.example.com/x/2.m3u8",
            "https://cdn.example.com/x/3.mp4",
        ])
    }

    func testDeduplicatesAcrossSources() {
        let html = """
        <meta property="og:video" content="https://cdn.example.com/a.mp4">
        <video src="https://cdn.example.com/a.mp4#t=1"></video>
        <script>"https://cdn.example.com/a.mp4"</script>
        """
        XCTAssertEqual(HTMLVideoExtractor.extract(html: html, pageURL: page).videos.count, 1)
    }

    func testBaseHrefAndTitleFallback() {
        let html = """
        <head><title> My  Clips </title><base href="https://static.example.org/assets/"></head>
        <video src="loop.mp4"></video>
        """
        let result = HTMLVideoExtractor.extract(html: html, pageURL: page)
        XCTAssertEqual(result.title, "My  Clips")
        XCTAssertEqual(result.videos.first?.url.absoluteString, "https://static.example.org/assets/loop.mp4")
    }

    func testIgnoresBlobAndDataSources() {
        let html = #"<video src="blob:https://x.com/123"></video><video src="data:video/mp4;base64,AAAA"></video>"#
        XCTAssertTrue(HTMLVideoExtractor.extract(html: html, pageURL: page).videos.isEmpty)
    }

    func testEntityDecoding() {
        XCTAssertEqual(HTMLVideoExtractor.decodeEntities("a &amp;amp; b &#39;c&#x27; &#8212; &lt;d&gt;"), "a &amp; b 'c' — <d>")
    }
}
