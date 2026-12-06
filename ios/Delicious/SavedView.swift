import DeliciousKit
import SwiftUI

/// Saved: every post you've liked, newest first. Tap one to watch them full screen.
struct SavedView: View {
    let onSettings: () -> Void
    let onOpen: (SavedSelection) -> Void

    @Environment(GeneratedModel.self) private var model
    private let columns = [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Theme.background.ignoresSafeArea()

            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Delicious").eyebrow()
                        Text("Saved")
                            .font(.system(size: 34, weight: .bold))
                            .foregroundStyle(.white)
                            .accessibilityAddTraits(.isHeader)
                    }
                    .padding(.top, 12)

                    content
                }
                .padding(.horizontal, Theme.padding)
                .padding(.bottom, 110) // room for the tab bar
            }
            .refreshable { await model.loadSaved() }

            HeaderButton(systemImage: "gearshape.fill", label: "Settings", action: onSettings)
                .padding(.trailing, 14)
                .padding(.top, 2)
        }
        .task(id: model.likedIDs.count) {
            // New likes are added locally; fetch only when we're missing posts (first open, other launches).
            if !model.savedLoaded || model.savedPosts.count < model.likedIDs.count { await model.loadSaved() }
        }
    }

    @ViewBuilder
    private var content: some View {
        if model.savedPosts.isEmpty {
            if !model.likedIDs.isEmpty && !model.savedLoaded {
                ProgressView().tint(.white).frame(maxWidth: .infinity).padding(.top, 60)
            } else {
                VStack(spacing: 14) {
                    Image(systemName: "heart")
                        .font(.system(size: 40, weight: .regular))
                        .foregroundStyle(Theme.tertiary)
                    Text(model.savedError ?? "Posts you like show up here. Double-tap or tap the heart on anything in the feed.")
                        .font(.system(size: 15))
                        .foregroundStyle(Theme.secondary)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                .padding(.top, 60)
            }
        } else {
            VStack(alignment: .leading, spacing: 12) {
                Text("\(model.savedPosts.count) liked").eyebrow()
                LazyVGrid(columns: columns, spacing: 12) {
                    ForEach(Array(model.savedPosts.enumerated()), id: \.element.id) { index, post in
                        Button {
                            onOpen(SavedSelection(posts: model.savedPosts, startID: post.id))
                        } label: {
                            SavedCard(post: post)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Liked post \(index + 1)")
                    }
                }
            }
        }
    }
}

private struct SavedCard: View {
    let post: Post

    var body: some View {
        Color.clear
            .aspectRatio(3 / 4, contentMode: .fit)
            .overlay {
                AsyncImage(url: post.imageURL) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    } else {
                        Theme.card
                    }
                }
            }
            .overlay(alignment: .bottomTrailing) {
                Image(systemName: "heart.fill")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Theme.like)
                    .shadow(color: .black.opacity(0.5), radius: 6)
                    .padding(10)
            }
            .clipShape(RoundedRectangle(cornerRadius: Theme.corner, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Theme.corner, style: .continuous).stroke(Theme.hairline, lineWidth: 1))
            .contentShape(RoundedRectangle(cornerRadius: Theme.corner, style: .continuous))
    }
}
