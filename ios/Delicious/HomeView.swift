import DeliciousKit
import SwiftUI
import UIKit

/// Paste a link, and it opens straight into the full-screen feed. Saved feeds below.
struct HomeView: View {
    @Environment(AppModel.self) private var model
    @State private var text = ""
    @State private var showSettings = false
    @FocusState private var fieldFocused: Bool

    private let columns = [GridItem(.flexible(), spacing: 14), GridItem(.flexible(), spacing: 14)]

    var body: some View {
        @Bindable var model = model

        ZStack {
            Theme.background.ignoresSafeArea()

            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    header
                    linkCard
                    library
                }
                .padding(.horizontal, Theme.padding)
                .padding(.bottom, 40)
            }
            .scrollDismissesKeyboard(.interactively)

            if model.isResolving { resolvingOverlay }
        }
        .fullScreenCover(item: $model.presented) { feed in
            FeedView(feed: feed)
                .environment(model)
        }
        .sheet(isPresented: $showSettings) {
            SettingsView()
                .environment(model)
                .presentationDragIndicator(.visible)
        }
        .animation(.easeOut(duration: 0.2), value: model.isResolving)
    }

    // MARK: Header

    private var header: some View {
        HStack(alignment: .center) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Paste · Swipe · Loop").eyebrow()
                Text("Delicious")
                    .font(.system(size: 40, weight: .heavy, design: .default))
                    .foregroundStyle(.white)
            }
            Spacer()
            Button { showSettings = true } label: {
                Image(systemName: "gearshape.fill")
            }
            .buttonStyle(GlassCircleStyle())
            .accessibilityLabel("Settings")
        }
        .padding(.top, 12)
    }

    // MARK: Link input

    private var linkCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                Image(systemName: "link")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(Theme.tertiary)
                TextField("", text: $text, prompt: Text("Paste or type a link").foregroundStyle(Theme.tertiary))
                    .font(.system(size: 17))
                    .foregroundStyle(.white)
                    .keyboardType(.URL)
                    .textContentType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.go)
                    .focused($fieldFocused)
                    .onSubmit(submit)
                if !text.isEmpty {
                    Button { text = "" } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.system(size: 18))
                            .foregroundStyle(Theme.tertiary)
                            .frame(width: 44, height: 44)
                    }
                    .accessibilityLabel("Clear")
                }
            }
            .padding(.leading, 16)
            .padding(.trailing, 4)
            .frame(minHeight: 56)
            .glassBackground(cornerRadius: 18)

            HStack(spacing: 12) {
                PasteButton(payloadType: String.self) { strings in
                    guard let first = strings.first else { return }
                    Task { @MainActor in
                        text = first
                        submit()
                    }
                }
                .labelStyle(.titleAndIcon)
                .buttonBorderShape(.capsule)
                .tint(Color(white: 0.18))
                .controlSize(.large)
                .frame(minHeight: 50)

                Button("Play", action: submit)
                    .buttonStyle(PrimaryPillStyle(height: 50))
                    .disabled(text.trimmingCharacters(in: .whitespaces).isEmpty)
            }

            if let error = model.errorMessage {
                Label(error, systemImage: "exclamationmark.circle.fill")
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(Theme.danger)
                    .transition(.opacity)
            }
        }
        .padding(16)
        .glassBackground()
    }

    private func submit() {
        let value = text
        guard !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        fieldFocused = false
        model.open(text: value)
    }

    // MARK: Library

    @ViewBuilder
    private var library: some View {
        if model.feeds.isEmpty {
            emptyState
        } else {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text("Your feeds").eyebrow()
                    Spacer()
                    Text("\(model.feeds.count)")
                        .font(.system(size: 13, weight: .semibold).monospacedDigit())
                        .foregroundStyle(Theme.tertiary)
                }
                LazyVGrid(columns: columns, spacing: 14) {
                    ForEach(model.feeds) { feed in
                        FeedCard(feed: feed)
                            .onTapGesture { model.play(feed) }
                            .contextMenu {
                                Button { model.play(feed) } label: { Label("Play", systemImage: "play.fill") }
                                Button { model.refresh(feed) } label: { Label("Refresh videos", systemImage: "arrow.clockwise") }
                                Button { UIPasteboard.general.string = feed.sourceURL.absoluteString } label: { Label("Copy link", systemImage: "doc.on.doc") }
                                Divider()
                                Button(role: .destructive) { model.remove(feed) } label: { Label("Delete", systemImage: "trash") }
                            }
                            .accessibilityAddTraits(.isButton)
                            .accessibilityHint("Plays this feed full screen. Touch and hold for more.")
                    }
                }
            }
        }
    }

    private var emptyState: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("How it works").eyebrow()
            VStack(alignment: .leading, spacing: 16) {
                tip("doc.on.clipboard", "Paste a link", "A page, a post, a subreddit or a video file.")
                tip("rectangle.portrait.fill", "It opens full screen", "Every video on that page, in one feed.")
                tip("hand.draw.fill", "Swipe up and down", "Videos autoplay and loop. Tap to pause.")
                tip("speaker.slash.fill", "Always silent", "Sound stays off unless you turn it on in Settings.")
            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .glassBackground()
        }
    }

    private func tip(_ icon: String, _ title: String, _ detail: String) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: icon)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 36, height: 36)
                .background(Circle().fill(Theme.raised))
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 16, weight: .semibold)).foregroundStyle(.white)
                Text(detail).font(.system(size: 15)).foregroundStyle(Theme.secondary)
            }
        }
    }

    // MARK: Resolving

    private var resolvingOverlay: some View {
        ZStack {
            Color.black.opacity(0.75).ignoresSafeArea()
            VStack(spacing: 18) {
                ProgressView().controlSize(.large).tint(.white)
                VStack(spacing: 4) {
                    Text("Finding videos…")
                        .font(.system(size: 19, weight: .semibold))
                        .foregroundStyle(.white)
                    if let host = model.resolvingHost {
                        Text(host).font(.system(size: 15)).foregroundStyle(Theme.secondary)
                    }
                }
                Button("Cancel") { model.cancelResolving() }
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(minWidth: 120, minHeight: 48)
                    .background(Capsule().fill(Theme.raised))
                    .overlay(Capsule().stroke(Theme.hairline, lineWidth: 1))
            }
            .padding(28)
        }
        .transition(.opacity)
    }
}

private struct FeedCard: View {
    let feed: Feed

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ZStack(alignment: .bottomLeading) {
                Rectangle().fill(Theme.card)
                if let poster = feed.poster {
                    AsyncImage(url: poster) { image in
                        image.resizable().scaledToFill()
                    } placeholder: {
                        Theme.card
                    }
                } else {
                    Image(systemName: "play.rectangle.fill")
                        .font(.system(size: 34))
                        .foregroundStyle(Theme.tertiary)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                LinearGradient(colors: [.clear, .black.opacity(0.7)], startPoint: .center, endPoint: .bottom)
                Label("\(feed.videos.count)", systemImage: "play.fill")
                    .font(.system(size: 13, weight: .bold).monospacedDigit())
                    .foregroundStyle(.white)
                    .padding(10)
            }
            .aspectRatio(3 / 4, contentMode: .fit)
            .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(Theme.hairline, lineWidth: 1))

            VStack(alignment: .leading, spacing: 2) {
                Text(feed.title)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(.white)
                    .lineLimit(2)
                Text(feed.host)
                    .font(.system(size: 13))
                    .foregroundStyle(Theme.tertiary)
                    .lineLimit(1)
            }
        }
        .contentShape(Rectangle())
    }
}
