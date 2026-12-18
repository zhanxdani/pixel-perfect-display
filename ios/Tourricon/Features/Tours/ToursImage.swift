import Foundation

/// Addresses of photos at the size they are shown (src/lib/images.ts).
enum ToursImage {
    /// The photo about `width` pixels wide where its host can resize it
    /// (Unsplash); the address itself otherwise. A path of the site
    /// («/demo/…») gets the site's host.
    static func url(_ address: String?, width: Int) -> URL? {
        guard let address = address?.trimmingCharacters(in: .whitespacesAndNewlines), !address.isEmpty else { return nil }
        if address.hasPrefix("/") { return URL(string: address, relativeTo: AppConfig.startURL)?.absoluteURL }
        guard var parts = URLComponents(string: address), let host = parts.host?.lowercased() else {
            return URL(string: address)
        }
        if host.hasSuffix(".unsplash.com") {
            var items = (parts.queryItems ?? []).filter { !["w", "q", "auto"].contains($0.name) }
            items.append(URLQueryItem(name: "w", value: String(max(1, width))))
            items.append(URLQueryItem(name: "q", value: "75"))
            items.append(URLQueryItem(name: "auto", value: "format"))
            parts.queryItems = items
        }
        return parts.url
    }
}
