import SwiftUI

/// The three buttons of the app. Primary: the one action of the screen, in the
/// accent colour. Secondary: everything next to it. Destructive: deletes or
/// signs out.
///
///     Button("Войти") { … }.capsuleButton(.primary)
///     Button("Выйти", role: .destructive) { … }.capsuleButton(.destructive, fullWidth: false)
///
/// On iOS 26 they are the system's glass buttons; before it, capsules of the
/// same three kinds.
enum CapsuleButtonKind {
    case primary, secondary, destructive
}

extension View {
    @ViewBuilder
    func capsuleButton(_ kind: CapsuleButtonKind = .primary, fullWidth: Bool = true) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            switch kind {
            case .primary:
                buttonStyle(GlassCapsuleLabel(fullWidth: fullWidth, base: .glassProminent, ink: Theme.onAccent))
            case .secondary:
                buttonStyle(GlassCapsuleLabel(fullWidth: fullWidth, base: .glass))
            case .destructive:
                buttonStyle(GlassCapsuleLabel(fullWidth: fullWidth, base: .glassProminent)).tint(.red)
            }
        } else {
            buttonStyle(CapsuleButtonStyle(kind: kind, fullWidth: fullWidth))
        }
        #else
        buttonStyle(CapsuleButtonStyle(kind: kind, fullWidth: fullWidth))
        #endif
    }
}

#if compiler(>=6.2)
/// The system's glass button with the app's label: one size, semibold, a capsule.
@available(iOS 26.0, *)
private struct GlassCapsuleLabel<Base: PrimitiveButtonStyle>: PrimitiveButtonStyle {
    let fullWidth: Bool
    let base: Base
    /// The label's colour on the prominent glass; nil leaves the system's.
    var ink: Color?
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        Button(role: configuration.role, action: configuration.trigger) {
            // A button that is off has grey glass: the system's own ink is readable on it.
            if let ink, isEnabled {
                label(configuration).foregroundStyle(ink)
            } else {
                label(configuration)
            }
        }
        .buttonStyle(base)
        .buttonBorderShape(.capsule)
        .controlSize(.large)
    }

    private func label(_ configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .frame(maxWidth: fullWidth ? .infinity : nil, minHeight: 28)
    }
}
#endif

/// iOS 17.4–18: the same three kinds without Liquid Glass.
struct CapsuleButtonStyle: ButtonStyle {
    let kind: CapsuleButtonKind
    var fullWidth = true
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .padding(.horizontal, Theme.Space.xl)
            .frame(maxWidth: fullWidth ? .infinity : nil, minHeight: 50)
            .foregroundStyle(foreground)
            .background {
                switch kind {
                case .primary: Capsule().fill(Color.accentColor)
                case .destructive: Capsule().fill(Color.red)
                case .secondary: Capsule().fill(.ultraThinMaterial)
                }
            }
            .overlay {
                if kind == .secondary { Capsule().stroke(.primary.opacity(0.12), lineWidth: 0.5) }
            }
            .opacity(isEnabled ? (configuration.isPressed ? 0.75 : 1) : 0.45)
            .contentShape(Capsule())
    }

    private var foreground: Color {
        switch kind {
        case .primary: Theme.onAccent
        case .secondary: .accentColor
        case .destructive: .white
        }
    }
}
