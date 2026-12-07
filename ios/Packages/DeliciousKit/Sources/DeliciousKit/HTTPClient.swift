import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

public struct HTTPResult: Sendable {
    public var data: Data
    public var status: Int
    public var contentType: String?
    /// Address after redirects.
    public var finalURL: URL

    public init(data: Data, status: Int, contentType: String?, finalURL: URL) {
        self.data = data
        self.status = status
        self.contentType = contentType
        self.finalURL = finalURL
    }
}

public protocol HTTPClient: Sendable {
    func get(_ url: URL, headers: [String: String]) async throws -> HTTPResult
    func post(_ url: URL, body: Data, headers: [String: String]) async throws -> HTTPResult
}

public enum UserAgent {
    /// Pages are fetched as mobile Safari so sites serve their normal mobile markup.
    public static let mobileSafari = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
    /// Reddit's JSON API asks for a descriptive agent.
    public static let app = "ios:com.capemount.delicious:v1.0 (by Delicious app)"
}

public struct URLSessionHTTPClient: HTTPClient {
    private let session: URLSession

    public init(timeout: TimeInterval = 20) {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = timeout
        config.timeoutIntervalForResource = timeout * 2
        session = URLSession(configuration: config)
    }

    public func get(_ url: URL, headers: [String: String]) async throws -> HTTPResult {
        var request = URLRequest(url: url)
        for (k, v) in headers { request.setValue(v, forHTTPHeaderField: k) }
        return try await perform(request, url: url)
    }

    public func post(_ url: URL, body: Data, headers: [String: String]) async throws -> HTTPResult {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.httpBody = body
        for (k, v) in headers { request.setValue(v, forHTTPHeaderField: k) }
        return try await perform(request, url: url)
    }

    private func perform(_ request: URLRequest, url: URL) async throws -> HTTPResult {
        let (data, response) = try await session.data(for: request)
        let http = response as? HTTPURLResponse
        return HTTPResult(
            data: data,
            status: http?.statusCode ?? 0,
            contentType: http?.value(forHTTPHeaderField: "Content-Type"),
            finalURL: response.url ?? url
        )
    }
}
