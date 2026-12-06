import Foundation
@testable import DeliciousKit

/// Answers requests from a table keyed by absolute URL; anything else is a 404.
final class StubHTTP: HTTPClient, @unchecked Sendable {
    struct Reply {
        var body: Data
        var status: Int = 200
        var contentType: String? = "text/html"
        var finalURL: URL? = nil
    }

    private let lock = NSLock()
    private var replies: [String: Reply] = [:]
    private var failures: Set<String> = []
    private(set) var requested: [URL] = []
    private(set) var headersSeen: [String: [String: String]] = [:]
    private(set) var posted: [(url: URL, body: Data)] = []

    func on(_ url: String, _ body: String, status: Int = 200, contentType: String? = "text/html", finalURL: String? = nil) {
        lock.lock(); defer { lock.unlock() }
        replies[url] = Reply(body: Data(body.utf8), status: status, contentType: contentType, finalURL: finalURL.flatMap(URL.init(string:)))
    }

    func fail(_ url: String) {
        lock.lock(); defer { lock.unlock() }
        failures.insert(url)
    }

    func get(_ url: URL, headers: [String: String]) async throws -> HTTPResult {
        let (reply, failing) = lock.withLock { () -> (Reply?, Bool) in
            requested.append(url)
            headersSeen[url.absoluteString] = headers
            return (replies[url.absoluteString], failures.contains(url.absoluteString))
        }
        if failing { throw URLError(.notConnectedToInternet) }
        guard let reply else {
            return HTTPResult(data: Data("not found".utf8), status: 404, contentType: "text/plain", finalURL: url)
        }
        return HTTPResult(data: reply.body, status: reply.status, contentType: reply.contentType, finalURL: reply.finalURL ?? url)
    }

    func post(_ url: URL, body: Data, headers: [String: String]) async throws -> HTTPResult {
        let (reply, failing) = lock.withLock { () -> (Reply?, Bool) in
            posted.append((url, body))
            headersSeen[url.absoluteString] = headers
            return (replies[url.absoluteString], failures.contains(url.absoluteString))
        }
        if failing { throw URLError(.notConnectedToInternet) }
        guard let reply else {
            return HTTPResult(data: Data("{\"error\":\"Not found\"}".utf8), status: 404, contentType: "application/json", finalURL: url)
        }
        return HTTPResult(data: reply.body, status: reply.status, contentType: reply.contentType, finalURL: reply.finalURL ?? url)
    }

    var postedBodies: [Data] { lock.withLock { posted.map(\.body) } }
}
