import SwiftUI

/// A card of glass: a block of content that floats over the page (a photo, a
/// map, the page background).
///
///     GlassCard { Text("…") }
struct GlassCard<Content: View>: View {
    var padding: CGFloat = Theme.Space.l
    var tint: Color?
    @ViewBuilder var content: () -> Content

    var body: some View {
        content()
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .glass(in: RoundedRectangle(cornerRadius: Theme.Radius.card, style: .continuous), tint: tint)
    }
}
