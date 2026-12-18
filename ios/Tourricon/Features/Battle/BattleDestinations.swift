import SwiftUI

/// The screen other sections reach by the route `.contest(slug:)`: the
/// contest's own page of the «Батл» tab.
struct ContestDestination: View {
    let slug: String

    var body: some View { ContestScreen(slug: slug) }
}
