import SwiftUI

/// The glass under a floating piece of the interface: a card, a pill, a bar.
///
/// On iOS 26 it is the system's Liquid Glass (`glassEffect`); on iOS 17.4–18
/// a frosted material with a thin light edge. The tab bar and the navigation
/// bar are the system's own and need nothing: built with the iOS 26 SDK they
/// are glass by themselves.
///
///     Text("…").padding().glass(in: .capsule)
///     VStack { … }.glass(in: .rect(cornerRadius: Theme.Radius.card), tint: .accentColor)
///
/// Glass is for what floats over content. Do not put glass on glass, and keep
/// several glass pieces that sit together inside one `GlassGroup`.
extension View {
    func glass<S: Shape>(in shape: S, tint: Color? = nil, interactive: Bool = false) -> some View {
        modifier(GlassSurface(shape: shape, tint: tint, interactive: interactive))
    }
}

private struct GlassSurface<S: Shape>: ViewModifier {
    let shape: S
    let tint: Color?
    let interactive: Bool

    func body(content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            content.glassEffect(Glass.regular.tint(tint).interactive(interactive), in: shape)
        } else {
            frosted(content)
        }
        #else
        frosted(content)
        #endif
    }

    private func frosted(_ content: Content) -> some View {
        content
            .background {
                ZStack {
                    shape.fill(.ultraThinMaterial)
                    if let tint { shape.fill(tint.opacity(0.18)) }
                }
            }
            .overlay { shape.stroke(.white.opacity(0.35), lineWidth: 0.5) }
            .shadow(color: .black.opacity(0.08), radius: 16, y: 6)
    }
}

/// Several glass pieces that sit together (a row of buttons, a bar with a
/// pill): on iOS 26 the system draws them as one layer and lets them merge.
/// Before iOS 26 it is a plain container.
struct GlassGroup<Content: View>: View {
    var spacing: CGFloat?
    @ViewBuilder var content: () -> Content

    var body: some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: spacing, content: content)
        } else {
            content()
        }
        #else
        content()
        #endif
    }
}
