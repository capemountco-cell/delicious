import XCTest
@testable import DeliciousKit

final class URLInputTests: XCTestCase {
    func testFullURL() {
        XCTAssertEqual(URLInput.extract(from: "https://example.com/videos")?.absoluteString, "https://example.com/videos")
    }

    func testURLInsideSentence() {
        let url = URLInput.extract(from: "look at this one https://www.reddit.com/r/aww/comments/abc/cute/ so good!")
        XCTAssertEqual(url?.absoluteString, "https://www.reddit.com/r/aww/comments/abc/cute/")
    }

    func testTrailingPunctuationRemoved() {
        XCTAssertEqual(URLInput.extract(from: "(https://example.com/a.mp4).")?.absoluteString, "https://example.com/a.mp4")
    }

    func testBareDomainGetsHTTPS() {
        XCTAssertEqual(URLInput.extract(from: "  example.com/clips \n")?.absoluteString, "https://example.com/clips")
    }

    func testUppercaseSchemeAndHost() {
        XCTAssertEqual(URLInput.extract(from: "HTTPS://Example.COM/X")?.absoluteString, "https://example.com/X")
    }

    func testRejectsNonLinks() {
        XCTAssertNil(URLInput.extract(from: ""))
        XCTAssertNil(URLInput.extract(from: "hello world"))
        XCTAssertNil(URLInput.extract(from: "notalink"))
        XCTAssertNil(URLInput.extract(from: "ftp://example.com/file"))
        XCTAssertNil(URLInput.extract(from: "me@example.com"))
    }

    func testCanonicalKeyIgnoresWwwSlashAndFragment() {
        let a = URLInput.canonicalKey(URL(string: "https://www.example.com/page/#top")!)
        let b = URLInput.canonicalKey(URL(string: "http://example.com/page")!)
        XCTAssertEqual(a, b)
    }

    func testDisplayHost() {
        XCTAssertEqual(URLInput.displayHost("www.reddit.com"), "reddit.com")
        XCTAssertEqual(URLInput.displayHost("m.youtube.com"), "youtube.com")
        XCTAssertEqual(URLInput.displayHost("v.redd.it"), "v.redd.it")
    }

    func testMediaURLRules() {
        XCTAssertTrue(MediaURL.isDirect(URL(string: "https://a.com/x/clip.MP4?token=1")!))
        XCTAssertTrue(MediaURL.isDirect(URL(string: "https://a.com/live/index.m3u8")!))
        XCTAssertFalse(MediaURL.isDirect(URL(string: "https://a.com/clip.webm")!))
        XCTAssertFalse(MediaURL.isDirect(URL(string: "https://a.com/watch")!))
        XCTAssertEqual(MediaURL.normalize(URL(string: "https://imgur.com/abc.gifv")!).absoluteString, "https://i.imgur.com/abc.mp4")
        XCTAssertTrue(MediaURL.isVideoContentType("video/mp4"))
        XCTAssertTrue(MediaURL.isVideoContentType("application/vnd.apple.mpegurl"))
        XCTAssertFalse(MediaURL.isVideoContentType("video/webm"))
        XCTAssertFalse(MediaURL.isVideoContentType("text/html"))
    }
}
