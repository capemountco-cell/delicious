import DeliciousKit
import SwiftUI

enum AppTab: Hashable {
    case feed, saved
}

/// A liked post opened from Saved, with the list as it was when tapped.
struct SavedSelection: Identifiable {
    let id = UUID()
    let posts: [Post]
    let startID: String
}

/// Feed (shown first) and Saved (your likes) in a floating icon-only tab bar. Settings is the gear
/// at the top right of both.
struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(GeneratedModel.self) private var generated
    @State private var tab: AppTab = .feed
    @State private var showSettings = false
    @State private var savedPlayer: SavedSelection?

    var body: some View {
        @Bindable var model = model

        ZStack(alignment: .bottom) {
            // Both stay alive so each keeps its place when you switch back.
            GeneratedFeedView(
                isActive: tab == .feed && !showSettings && savedPlayer == nil && model.presented == nil,
                onSettings: { showSettings = true }
            )
            .opacity(tab == .feed ? 1 : 0)
            .allowsHitTesting(tab == .feed)
            .accessibilityHidden(tab != .feed)

            SavedView(onSettings: { showSettings = true }, onOpen: { savedPlayer = $0 })
                .opacity(tab == .saved ? 1 : 0)
                .allowsHitTesting(tab == .saved)
                .accessibilityHidden(tab != .saved)

            TabBar(tab: $tab)
                .padding(.bottom, 6)

            if model.isResolving { resolvingOverlay }
        }
        .background(Color.black.ignoresSafeArea())
        .sheet(isPresented: $showSettings) {
            SettingsView()
                .environment(model)
                .environment(generated)
                .presentationDragIndicator(.visible)
                .presentationBackground(SettingsView.sheetBackground)
                .presentationCornerRadius(24)
        }
        .fullScreenCover(item: $savedPlayer) { selection in
            GeneratedFeedView(isActive: true, fixedPosts: selection.posts, startID: selection.startID, onClose: { savedPlayer = nil })
                .environment(generated)
        }
        // A link opened with delicious://open?url= still plays full screen.
        .fullScreenCover(item: $model.presented) { feed in
            FeedView(feed: feed)
                .environment(model)
        }
        .alert("Couldn't open that link", isPresented: Binding(get: { model.errorMessage != nil }, set: { if !$0 { model.errorMessage = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.errorMessage ?? "")
        }
        .animation(.easeOut(duration: 0.2), value: model.isResolving)
    }

    private var resolvingOverlay: some View {
        ZStack {
            Color.black.opacity(0.75).ignoresSafeArea()
            VStack(spacing: 18) {
                ProgressView().controlSize(.large).tint(.white)
                Text("Finding videos…")
                    .font(.system(size: 19, weight: .semibold))
                    .foregroundStyle(.white)
                Button("Cancel") { model.cancelResolving() }
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(minWidth: 120, minHeight: 48)
                    .background(Capsule().fill(Theme.raised))
                    .overlay(Capsule().stroke(Theme.hairline, lineWidth: 1))
            }
        }
        .transition(.opacity)
    }
}

private struct TabBar: View {
    @Binding var tab: AppTab

    var body: some View {
        HStack(spacing: 4) {
            item(.feed, label: "Feed", systemImage: "flame.fill")
            item(.saved, label: "Saved", systemImage: "bookmark.fill")
        }
        .padding(5)
        .background(Capsule().fill(.ultraThinMaterial))
        .overlay(Capsule().stroke(Theme.hairline, lineWidth: 1))
        .shadow(color: .black.opacity(0.35), radius: 18, y: 8)
    }

    private func item(_ value: AppTab, label: String, systemImage: String) -> some View {
        let selected = tab == value
        return Button {
            tab = value
        } label: {
            Image(systemName: systemImage)
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(selected ? Color.black : Theme.secondary)
                .frame(minWidth: 64, minHeight: 46)
                .padding(.horizontal, 2)
                .background(Capsule().fill(selected ? Color.white : Color.clear))
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .sensoryFeedback(.selection, trigger: selected)
        .animation(.spring(duration: 0.25), value: selected)
    }
}
