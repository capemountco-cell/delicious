import SwiftUI

/// Visual language: pure black, white type, frosted-glass controls, big white pill buttons.
enum Theme {
    static let background = Color.black
    static let card = Color(white: 0.07)
    static let raised = Color.white.opacity(0.07)
    static let hairline = Color.white.opacity(0.10)
    static let secondary = Color.white.opacity(0.62)
    static let tertiary = Color.white.opacity(0.42)
    static let danger = Color(red: 1.0, green: 0.38, blue: 0.38)
    static let like = Color(red: 1.0, green: 0.23, blue: 0.36)

    /// Smallest comfortable touch target.
    static let touch: CGFloat = 48
    static let corner: CGFloat = 22
    static let padding: CGFloat = 20
}

extension View {
    /// Small uppercase label with wide letter spacing.
    func eyebrow() -> some View {
        font(.system(size: 13, weight: .semibold))
            .tracking(2.2)
            .textCase(.uppercase)
            .foregroundStyle(Theme.tertiary)
    }

    func glassBackground(cornerRadius: CGFloat = Theme.corner) -> some View {
        background(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous).fill(Theme.raised))
            .overlay(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous).stroke(Theme.hairline, lineWidth: 1))
    }
}

struct PrimaryPillStyle: ButtonStyle {
    var height: CGFloat = 56

    func makeBody(configuration: Configuration) -> some View {
        Pill(configuration: configuration, height: height)
    }

    private struct Pill: View {
        let configuration: ButtonStyle.Configuration
        let height: CGFloat
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            configuration.label
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(.black)
                .frame(maxWidth: .infinity, minHeight: height)
                .background(Capsule().fill(.white))
                .shadow(color: .white.opacity(isEnabled ? 0.22 : 0), radius: 16, y: 6)
                .opacity(isEnabled ? 1 : 0.4)
                .scaleEffect(configuration.isPressed ? 0.97 : 1)
                .animation(.spring(duration: 0.2), value: configuration.isPressed)
                .contentShape(Capsule())
        }
    }
}

struct GlassCircleStyle: ButtonStyle {
    var size: CGFloat = Theme.touch

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 17, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Circle().fill(.ultraThinMaterial))
            .overlay(Circle().stroke(Theme.hairline, lineWidth: 1))
            .scaleEffect(configuration.isPressed ? 0.92 : 1)
            .animation(.spring(duration: 0.2), value: configuration.isPressed)
            .contentShape(Circle())
    }
}

/// Round frosted button for the top corners (Settings, Close).
struct HeaderButton: View {
    let systemImage: String
    let label: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: Theme.touch, height: Theme.touch)
                .background(Circle().fill(.ultraThinMaterial))
                .overlay(Circle().stroke(Theme.hairline, lineWidth: 1))
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}
