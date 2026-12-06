import DeliciousKit
import SwiftUI

enum AppTab: Hashable {
    case feed, saved, settings
}

/// Feed (the generated feed, shown first), Saved (pasted links) and Settings, with a floating glass tab bar.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @State private var tab: AppTab = .feed

    var body: some View {
        ZStack(alignment: .bottom) {
            // Feed and Saved stay alive so each keeps its place when you switch back.
            GeneratedFeedView(isActive: tab == .feed && model.presented == nil)
                .opacity(tab == .feed ? 1 : 0)
                .allowsHitTesting(tab == .feed)
                .accessibilityHidden(tab != .feed)

            HomeView()
                .opacity(tab == .saved ? 1 : 0)
                .allowsHitTesting(tab == .saved)
                .accessibilityHidden(tab != .saved)

            if tab == .settings {
                SettingsView()
            }

            TabBar(tab: $tab)
                .padding(.bottom, 6)
        }
        .background(Color.black.ignoresSafeArea())
        // A link shared into the app opens in Saved.
        .onChange(of: model.isResolving) { _, resolving in
            if resolving { tab = .saved }
        }
        .onChange(of: model.presented) { _, feed in
            if feed != nil { tab = .saved }
        }
    }
}

private struct TabBar: View {
    @Binding var tab: AppTab

    var body: some View {
        HStack(spacing: 4) {
            item(.feed, title: "Feed", systemImage: "flame.fill")
            item(.saved, title: "Saved", systemImage: "bookmark.fill")
            item(.settings, title: nil, systemImage: "gearshape.fill")
        }
        .padding(5)
        .background(Capsule().fill(.ultraThinMaterial))
        .overlay(Capsule().stroke(Theme.hairline, lineWidth: 1))
        .shadow(color: .black.opacity(0.35), radius: 18, y: 8)
    }

    private func item(_ value: AppTab, title: String?, systemImage: String) -> some View {
        let selected = tab == value
        return Button {
            tab = value
        } label: {
            HStack(spacing: 7) {
                Image(systemName: systemImage).font(.system(size: 16, weight: .semibold))
                if let title { Text(title).font(.system(size: 15, weight: .semibold)) }
            }
            .foregroundStyle(selected ? Color.black : Theme.secondary)
            .padding(.horizontal, 18)
            .frame(minHeight: 46)
            .background(Capsule().fill(selected ? Color.white : Color.clear))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title ?? "Settings")
        .accessibilityAddTraits(selected ? .isSelected : [])
        .sensoryFeedback(.selection, trigger: selected)
        .animation(.spring(duration: 0.25), value: selected)
    }
}
