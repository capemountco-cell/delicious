import AVFoundation
import DeliciousKit
import SwiftUI
import UIKit

/// The main screen: the auto-generated feed, full screen, swipe up and down.
/// Videos autoplay and loop; sound and the voice button exist only when Sound is on in Settings.
/// The same player shows Saved (your liked posts) when given a fixed list.
struct GeneratedFeedView: View {
    let isActive: Bool
    /// A fixed list (Saved) instead of the endless ranked feed.
    var fixedPosts: [Post]? = nil
    var onSettings: (() -> Void)? = nil
    var onClose: (() -> Void)? = nil

    @Environment(GeneratedModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage(Settings.soundOnKey) private var soundOn = Settings.soundOnDefault
    @AppStorage(Settings.autoplayKey) private var autoplay = Settings.autoplayDefault

    @State private var position: String?
    @State private var showPaywall = false

    init(isActive: Bool, fixedPosts: [Post]? = nil, startID: String? = nil, onSettings: (() -> Void)? = nil, onClose: (() -> Void)? = nil) {
        self.isActive = isActive
        self.fixedPosts = fixedPosts
        self.onSettings = onSettings
        self.onClose = onClose
        _position = State(initialValue: startID)
    }

    private var posts: [Post] { fixedPosts ?? model.posts }
    /// Scroll id of the spinner after the last post.
    private static let endID = "feed-end"
    private var isFixed: Bool { fixedPosts != nil }
    @State private var playback = PostPlayback()
    @State private var voice = VoicePlayer()

    private var currentIndex: Int? {
        guard let position else { return posts.isEmpty ? nil : 0 }
        return posts.firstIndex(where: { $0.feedKey == position })
    }

    var body: some View {
        ZStack(alignment: .top) {
            Color.black.ignoresSafeArea()

            if posts.isEmpty {
                emptyState
            } else {
                ScrollView(.vertical) {
                    LazyVStack(spacing: 0) {
                        ForEach(posts, id: \.feedKey) { post in
                            PostPageView(
                                post: post,
                                slot: playback.slots[post.feedKey],
                                isCurrent: isActive && playback.currentID == post.feedKey,
                                isPaused: playback.isPaused,
                                soundOn: soundOn,
                                voice: voice,
                                onTogglePause: { playback.togglePause() },
                                onNotInterested: { notInterested(in: post) },
                                onLocked: { showPaywall = true }
                            )
                            .containerRelativeFrame([.horizontal, .vertical])
                            .id(post.feedKey)
                        }
                        // The feed never ends: past the last post, a spinner while more arrive.
                        if !isFixed {
                            ProgressView()
                                .controlSize(.large)
                                .tint(.white)
                                .accessibilityLabel("Loading more")
                                .containerRelativeFrame([.horizontal, .vertical])
                                .id(Self.endID)
                        }
                    }
                    .scrollTargetLayout()
                }
                .scrollTargetBehavior(.paging)
                .scrollPosition(id: $position)
                .scrollIndicators(.hidden)
                .ignoresSafeArea()

                header
            }
        }
        .task {
            if posts.isEmpty, !isFixed { await model.loadMore() }
        }
        .onChange(of: posts) { old, posts in
            playback.configure(posts: posts, muted: muted)
            if position == nil, let first = posts.first { position = first.feedKey }
            // Waiting on the spinner when new posts arrive: show the first of them.
            if position == Self.endID, posts.count > old.count { position = posts[old.count].feedKey }
            focusCurrent()
        }
        .onChange(of: position) { _, _ in
            voice.stop()
            if position == Self.endID {
                leaveCurrent()
                playback.pauseAll()
                Task { await model.loadMore() }
                return
            }
            focusCurrent()
            if !isFixed, let i = currentIndex, i >= posts.count - 5 {
                Task { await model.loadMore() }
            }
        }
        .onChange(of: isActive) { _, active in
            if active { focusCurrent() } else { leaveCurrent(); playback.pauseAll(); voice.stop() }
        }
        .onChange(of: soundOn) { _, on in
            if !on { voice.stop() }
            playback.setMuted(muted)
        }
        .onChange(of: voice.isPlaying) { _, _ in playback.setMuted(muted) }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active, isActive {
                playback.resume()
            } else if phase != .active {
                leaveCurrent()
                playback.pauseAll()
                voice.stop()
                model.flush()
            }
        }
        .overlay(alignment: .bottom) {
            if let message = voice.errorMessage {
                Text(message)
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 18)
                    .frame(minHeight: 44)
                    .background(Capsule().fill(.ultraThinMaterial))
                    .overlay(Capsule().stroke(Theme.hairline, lineWidth: 1))
                    .padding(.bottom, 110)
                    .transition(.opacity)
                    .task {
                        try? await Task.sleep(nanoseconds: 2_500_000_000)
                        voice.errorMessage = nil
                    }
            }
        }
        .animation(.easeOut(duration: 0.2), value: voice.errorMessage)
        .sheet(isPresented: $showPaywall) {
            PaywallView()
                .environment(model)
                .presentationDragIndicator(.visible)
                .presentationBackground(SettingsView.sheetBackground)
                .presentationCornerRadius(24)
        }
        .onAppear {
            playback.configure(posts: posts, muted: muted)
            playback.onLoop = { key in
                guard let post = posts.first(where: { $0.feedKey == key }) else { return }
                model.track(post, EngagementEvent(postID: post.id, type: .complete, durationMs: playback.durationMs(of: key)))
            }
            focusCurrent()
        }
    }

    /// Feed: the wordmark, with Settings top right. Saved: a close button top left.
    private var header: some View {
        ZStack {
            if onClose == nil {
                Text("Funimation")
                    .font(.system(size: 17, weight: .bold))
                    .tracking(0.4)
                    .foregroundStyle(.white)
                    .shadow(color: .black.opacity(0.5), radius: 8)
                    .opacity(0.7)
                    .accessibilityAddTraits(.isHeader)
            }
            HStack {
                if let onClose {
                    HeaderButton(systemImage: "xmark", label: "Close", action: onClose)
                }
                Spacer()
                if let onSettings {
                    HeaderButton(systemImage: "gearshape.fill", label: "Settings", action: onSettings)
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 2)
    }

    private var muted: Bool { Settings.isMuted(soundOn: soundOn) || voice.isPlaying }

    private func focusCurrent() {
        guard isActive, let index = currentIndex else { return }
        let post = posts[index]
        guard playback.currentID != post.feedKey || playback.watchStart == nil else { return }
        // Move the "on screen" marker first, so learning from the post just left re-ranks only
        // what comes after the one now showing.
        if !isFixed { model.currentIndex = index }
        leaveCurrent()
        playback.focus(on: index, autoplay: autoplay)
        model.track(post, EngagementEvent(postID: post.id, type: .view))
        if post.videoURL == nil {
            // Stills count as watched through after six seconds on screen.
            playback.stillTimer = Task { @MainActor in
                try? await Task.sleep(nanoseconds: 6_000_000_000)
                guard !Task.isCancelled else { return }
                model.track(post, EngagementEvent(postID: post.id, type: .complete, durationMs: Taste.defaultDurationMs))
            }
        }
    }

    /// Records how long the post on screen was watched, against its length: leaving within
    /// 3 seconds tells the feed this look isn't for them.
    private func leaveCurrent() {
        if let key = playback.currentID, let start = playback.watchStart, let post = posts.first(where: { $0.feedKey == key }) {
            let watched = Int(Date().timeIntervalSince(start) * 1000)
            model.track(post, EngagementEvent(postID: post.id, type: .watch, valueMs: watched, durationMs: playback.durationMs(of: key)))
        }
        playback.watchStart = nil
        playback.stillTimer?.cancel()
        playback.stillTimer = nil
    }

    /// "Not interested": a strong signal, then straight on to the next post.
    private func notInterested(in post: Post) {
        model.track(post, EngagementEvent(postID: post.id, type: .notInterested))
        if let i = posts.firstIndex(where: { $0.feedKey == post.feedKey }) {
            withAnimation(.easeInOut(duration: 0.3)) { position = i + 1 < posts.count ? posts[i + 1].feedKey : Self.endID }
        }
    }

    @ViewBuilder
    private var emptyState: some View {
        VStack(spacing: 16) {
            if let error = model.errorMessage {
                Text(error)
                    .font(.system(size: 16))
                    .foregroundStyle(Theme.secondary)
                    .multilineTextAlignment(.center)
                Button("Try again") { Task { await model.reload() } }
                    .buttonStyle(PrimaryPillStyle(height: 50))
                    .frame(maxWidth: 220)
            } else if model.reachedEnd {
                Text("Delicious").eyebrow()
                Text("The first posts are being made. Check back in a few minutes.")
                    .font(.system(size: 16))
                    .foregroundStyle(Theme.secondary)
                    .multilineTextAlignment(.center)
                Button("Refresh") { Task { await model.reload() } }
                    .buttonStyle(PrimaryPillStyle(height: 50))
                    .frame(maxWidth: 220)
            } else {
                ProgressView().controlSize(.large).tint(.white)
            }
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

// MARK: - One post

private struct PostPageView: View {
    let post: Post
    let slot: PlayerSlot?
    let isCurrent: Bool
    let isPaused: Bool
    let soundOn: Bool
    let voice: VoicePlayer
    let onTogglePause: () -> Void
    let onNotInterested: () -> Void
    let onLocked: () -> Void

    @Environment(GeneratedModel.self) private var model
    @State private var hearts: [HeartBurst] = []
    @State private var drift = false
    @State private var shareItem: URL?
    @State private var showOptions = false

    var body: some View {
        GeometryReader { geo in
            ZStack {
                Color.black

                still
                    .frame(width: geo.size.width, height: geo.size.height)
                    .clipped()

                if let slot {
                    PlayerLayerView(player: slot.player, fill: true)
                        .opacity(slot.isReady ? 1 : 0)
                        .animation(.easeOut(duration: 0.25), value: slot.isReady)
                }

                LinearGradient(colors: [.black.opacity(0.5), .clear], startPoint: .top, endPoint: .init(x: 0.5, y: 0.18))
                    .allowsHitTesting(false)
                LinearGradient(colors: [.clear, .black.opacity(0.72)], startPoint: .init(x: 0.5, y: 0.58), endPoint: .bottom)
                    .allowsHitTesting(false)

                if locked {
                    // Videos are behind the paywall: a big play button that opens it.
                    Button(action: onLocked) {
                        Image(systemName: "play.fill")
                            .font(.system(size: 34, weight: .semibold))
                            .foregroundStyle(.white)
                            .frame(width: 88, height: 88)
                            .background(Circle().fill(.ultraThinMaterial))
                            .overlay(Circle().stroke(Theme.hairline, lineWidth: 1))
                            .contentShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Play video")
                    .accessibilityHint("Opens the video pass")
                } else if isCurrent && isPaused {
                    Image(systemName: "play.fill")
                        .font(.system(size: 30, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(width: 76, height: 76)
                        .background(Circle().fill(.ultraThinMaterial))
                        .allowsHitTesting(false)
                        .transition(.opacity)
                }

                ForEach(hearts) { heart in
                    Image(systemName: "heart.fill")
                        .font(.system(size: 96))
                        .foregroundStyle(Theme.like)
                        .shadow(color: .black.opacity(0.35), radius: 16, y: 4)
                        .position(heart.point)
                        .transition(.scale(scale: 0.4).combined(with: .opacity))
                        .allowsHitTesting(false)
                }

                overlay
            }
            .contentShape(Rectangle())
            .onTapGesture(count: 2) { location in doubleTap(at: location) }
            .onTapGesture { if locked { onLocked() } else { onTogglePause() } }
            .onLongPressGesture(minimumDuration: 0.5) { showOptions = true }
        }
        .onAppear { drift = true }
        .confirmationDialog("Post options", isPresented: $showOptions, titleVisibility: .hidden) {
            Button("Not interested", role: .destructive) { onNotInterested() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("You'll see less like this.")
        }
        .sensoryFeedback(.impact(weight: .medium), trigger: showOptions)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(post.caption ?? "Post")
    }

    private var locked: Bool { model.isLocked(post) }

    @ViewBuilder
    private var still: some View {
        if let url = post.imageURL {
            AsyncImage(url: url, transaction: Transaction(animation: .easeOut(duration: 0.25))) { phase in
                if let image = phase.image {
                    image.resizable().scaledToFill()
                        // A slow drift keeps stills alive until their video is ready.
                        .scaleEffect(post.videoURL == nil && drift && !(isCurrent && isPaused) ? 1.1 : 1.02)
                        .animation(post.videoURL == nil ? .easeInOut(duration: 14).repeatForever(autoreverses: true) : nil, value: drift)
                } else {
                    Theme.card
                }
            }
        } else {
            Theme.card
        }
    }

    private var overlay: some View {
        let liked = model.isLiked(post)
        return ZStack(alignment: .bottom) {
            Color.clear

            VStack(alignment: .leading, spacing: 10) {
                if isCurrent, voice.isPlaying, let text = voice.text {
                    Text(text)
                        .font(.system(size: 15))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(.ultraThinMaterial))
                        .transition(.opacity)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.leading, 18)
            .padding(.trailing, 88)
            .padding(.bottom, 104)

            VStack(spacing: 18) {
                railButton(systemImage: liked ? "heart.fill" : "heart", label: CountFormat.compact(post.likes + (liked ? 1 : 0)), tint: liked ? Theme.like : .white, accessibility: liked ? "Unlike" : "Like") {
                    withAnimation(.spring(duration: 0.3)) { model.setLiked(!liked, for: post) }
                }
                .sensoryFeedback(.impact(weight: .light), trigger: liked)

                if let url = post.videoURL ?? post.imageURL {
                    VStack(spacing: 4) {
                        ShareLink(item: url, message: Text(post.caption ?? "")) {
                            railIcon(systemImage: "square.and.arrow.up", tint: .white)
                        }
                        .simultaneousGesture(TapGesture().onEnded { model.track(post, EngagementEvent(postID: post.id, type: .share)) })
                        .accessibilityLabel("Share")
                    }
                }

                // The voice button exists only when sound is switched on in Settings.
                if soundOn && post.hasVoice {
                    railButton(
                        systemImage: voice.isPlaying && voice.postID == post.id ? "stop.fill" : "speaker.wave.2.fill",
                        label: "Voice",
                        tint: .white,
                        loading: voice.isLoading && voice.postID == post.id,
                        accessibility: voice.isPlaying ? "Stop voice" : "Play her voice"
                    ) {
                        voice.toggle(post: post, model: model)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .trailing)
            .padding(.trailing, 12)
            .padding(.bottom, 100)
        }
        .animation(.easeOut(duration: 0.2), value: voice.isPlaying)
    }

    private func railButton(systemImage: String, label: String, tint: Color, loading: Bool = false, accessibility: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 4) {
                if loading {
                    ProgressView().tint(.white)
                        .frame(width: 52, height: 52)
                        .background(Circle().fill(.ultraThinMaterial))
                        .overlay(Circle().stroke(Theme.hairline, lineWidth: 1))
                } else {
                    railIcon(systemImage: systemImage, tint: tint)
                }
                railLabel(label)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(accessibility)
    }

    private func railIcon(systemImage: String, tint: Color) -> some View {
        Image(systemName: systemImage)
            .font(.system(size: 24, weight: .semibold))
            .foregroundStyle(tint)
            .frame(width: 52, height: 52)
            .background(Circle().fill(.ultraThinMaterial))
            .overlay(Circle().stroke(Theme.hairline, lineWidth: 1))
            .contentShape(Circle())
    }

    private func railLabel(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 13, weight: .semibold).monospacedDigit())
            .foregroundStyle(.white)
            .shadow(color: .black.opacity(0.6), radius: 6)
    }

    private func doubleTap(at point: CGPoint) {
        let burst = HeartBurst(point: point)
        withAnimation(.spring(duration: 0.35)) { hearts.append(burst) }
        model.setLiked(true, for: post)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) {
            withAnimation(.easeOut(duration: 0.25)) { hearts.removeAll { $0.id == burst.id } }
        }
    }
}

private struct HeartBurst: Identifiable {
    let id = UUID()
    let point: CGPoint
}

// MARK: - Playback

/// Players for the post on screen and its neighbours; one plays at a time. Image posts have no player.
@MainActor
@Observable
final class PostPlayback {
    private(set) var slots: [String: PlayerSlot] = [:]
    private(set) var currentID: String?
    private(set) var isPaused = false
    @ObservationIgnored var watchStart: Date?
    @ObservationIgnored var stillTimer: Task<Void, Never>?
    @ObservationIgnored var onLoop: ((String) -> Void)?
    @ObservationIgnored private var posts: [Post] = []
    @ObservationIgnored private var muted = true

    func configure(posts: [Post], muted: Bool) {
        self.posts = posts
        self.muted = muted
    }

    func focus(on index: Int, autoplay: Bool = true) {
        guard posts.indices.contains(index) else { return }
        let keep = Set(PreloadWindow.indices(around: index, count: posts.count, radius: 1).compactMap { i -> String? in
            posts[i].videoURL == nil ? nil : posts[i].feedKey
        })
        for (id, slot) in slots where !keep.contains(id) {
            slot.teardown()
            slots[id] = nil
        }
        for post in posts where keep.contains(post.feedKey) && slots[post.feedKey] == nil {
            guard let url = post.videoURL else { continue }
            let slot = PlayerSlot(video: FeedVideo(url: url), muted: muted)
            let id = post.feedKey
            slot.onLoop = { [weak self] in self?.onLoop?(id) }
            slots[id] = slot
        }
        currentID = posts[index].feedKey
        isPaused = !autoplay // with autoplay off, videos wait for a tap
        watchStart = Date()
        for (id, slot) in slots {
            if id == currentID, !isPaused { slot.play() } else { slot.rewindAndPause() }
        }
    }

    /// Length of a post's video in ms, once known (stills and unknown lengths count as 6 s).
    func durationMs(of id: String) -> Int {
        guard let seconds = slots[id]?.player.currentItem?.duration.seconds, seconds.isFinite, seconds > 0 else { return Taste.defaultDurationMs }
        return Int(seconds * 1000)
    }

    func togglePause() {
        isPaused.toggle()
        guard let id = currentID, let slot = slots[id] else { return }
        if isPaused { slot.pause() } else { slot.play() }
    }

    func setMuted(_ muted: Bool) {
        self.muted = muted
        for slot in slots.values { slot.player.isMuted = muted }
    }

    func pauseAll() {
        for slot in slots.values { slot.pause() }
    }

    func resume() {
        guard !isPaused, let id = currentID else { return }
        slots[id]?.play()
        if watchStart == nil { watchStart = Date() }
    }
}

/// Plays a post's voice line (ElevenLabs, made on the server on first request).
@MainActor
@Observable
final class VoicePlayer {
    private(set) var postID: String?
    private(set) var isLoading = false
    private(set) var isPlaying = false
    private(set) var text: String?
    var errorMessage: String?

    @ObservationIgnored private var player: AVPlayer?
    @ObservationIgnored private var endObserver: NSObjectProtocol?
    @ObservationIgnored private var task: Task<Void, Never>?

    func toggle(post: Post, model: GeneratedModel) {
        if postID == post.id, isPlaying || isLoading {
            stop()
            return
        }
        stop()
        postID = post.id
        isLoading = true
        task = Task { [weak self] in
            do {
                let voice = try await model.voice(for: post)
                guard let self, !Task.isCancelled, self.postID == post.id else { return }
                let item = AVPlayerItem(url: voice.url)
                let player = AVPlayer(playerItem: item)
                self.endObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
                    MainActor.assumeIsolated { self?.finish() }
                }
                self.player = player
                self.text = voice.text
                // Pressing to hear her is a strong "more like this" (the server logs it itself).
                model.track(post, EngagementEvent(postID: post.id, type: .audio), localOnly: true)
                self.isLoading = false
                self.isPlaying = true
                player.play()
            } catch {
                guard let self, !Task.isCancelled else { return }
                self.isLoading = false
                self.errorMessage = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
            }
        }
    }

    func stop() {
        task?.cancel()
        task = nil
        player?.pause()
        finish()
        postID = nil
    }

    private func finish() {
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        endObserver = nil
        player = nil
        isPlaying = false
        isLoading = false
        text = nil
    }
}
