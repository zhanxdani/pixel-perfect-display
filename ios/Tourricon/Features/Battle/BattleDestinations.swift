import SwiftUI

/// The screen other sections reach by the route `.contest(slug:)`. For now
/// the site's page.
struct ContestDestination: View {
    let slug: String

    var body: some View { WebScreen(path: Route.contest(slug: slug).webPath) }
}
