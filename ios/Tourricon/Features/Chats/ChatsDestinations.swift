import SwiftUI

/// The screen other sections reach by the route `.chat(id:)`. For now the
/// site's page.
struct ChatDestination: View {
    let id: String

    var body: some View { WebScreen(path: Route.chat(id: id).webPath) }
}
