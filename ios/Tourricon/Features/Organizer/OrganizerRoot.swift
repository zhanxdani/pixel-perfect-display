import SwiftUI

/// The organizer's cabinet, reached by the routes `.organizer(…)` (from the
/// Profile tab). For now the site's pages; the cabinet exists in Russian only.
struct OrganizerRoot: View {
    let part: OrganizerRoute

    var body: some View { WebScreen(path: part.path) }
}
