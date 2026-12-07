import DeliciousKit
import SwiftUI
import UIKit

/// Full-screen vertical feed: swipe up and down, each video autoplays and loops.
/// There are no sound controls here on purpose; sound is only switched on in Settings.
struct FeedView: View {
    let feed: Feed

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage(Settings.soundOnKey) private var soundOn = Settings.soundOnDefault
    @AppStorage(Settings.resumeKey) private var resume = Settings.resumeDefault

    @State private var position: Int?
    @State private var playback = FeedPlayback()

    private var startIndex: Int {
        resume ? PreloadWindow.clamp(feed.lastIndex, count: feed.videos.count) : 0
    }

    var body: some View {
        ZStack(alignment: .top) {
            Color.black.ignoresSafeArea()

            ScrollViewReader { proxy in
                ScrollView(.vertical) {
                    LazyVStack(spacing: 0) {
                        ForEach(Array(feed.videos.enumerated()), id: \.offset) { index, video in
                            VideoPage(
                                video: video,
                                index: index,
                                count: feed.videos.count,
                                slot: playback.slots[index],
                                isCurrent: playback.current == index,
                                isPaused: playback.isPaused,
                                onTap: { playback.togglePause() }
                            )
                            .containerRelativeFrame([.horizontal, .vertical])
                            .id(index)
                        }
                    }
                    .scrollTargetLayout()
                }
                .scrollTargetBehavior(.paging)
                .scrollPosition(id: $position)
                .scrollIndicators(.hidden)
                .ignoresSafeArea()
                .onAppear {
                    let start = startIndex
                    playback.configure(videos: feed.videos, muted: Settings.isMuted(soundOn: soundOn))
                    proxy.scrollTo(start, anchor: .top)
                    position = start
                    playback.focus(on: start)
                }
            }

            topBar
        }
        .statusBarHidden()
        .persistentSystemOverlays(.hidden)
        .onChange(of: position) { _, newValue in
            guard let newValue else { return }
            playback.focus(on: newValue)
            model.setLastIndex(newValue, for: feed.id)
        }
        .onChange(of: soundOn) { _, on in
            playback.setMuted(Settings.isMuted(soundOn: on))
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { playback.resume() } else { playback.pauseAll() }
        }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        .onDisappear {
            UIApplication.shared.isIdleTimerDisabled = false
            playback.stopAll()
        }
    }

    private var topBar: some View {
        HStack(spacing: 12) {
            Button {
                dismiss()
            } label: {
                Image(systemName: "xmark")
            }
            .buttonStyle(GlassCircleStyle())
            .accessibilityLabel("Close")

            Spacer(minLength: 0)

            Text("\((position ?? startIndex) + 1) / \(feed.videos.count)")
                .font(.system(size: 15, weight: .semibold).monospacedDigit())
                .foregroundStyle(.white)
                .padding(.horizontal, 16)
                .frame(minHeight: 40)
                .background(Capsule().fill(.ultraThinMaterial))
                .overlay(Capsule().stroke(Theme.hairline, lineWidth: 1))
                .accessibilityLabel("Video \((position ?? startIndex) + 1) of \(feed.videos.count)")
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
    }
}

private struct VideoPage: View {
    let video: FeedVideo
    let index: Int
    let count: Int
    let slot: PlayerSlot?
    let isCurrent: Bool
    let isPaused: Bool
    let onTap: () -> Void

    var body: some View {
        ZStack {
            Color.black

            if let poster = video.poster, !(slot?.isReady ?? false) {
                AsyncImage(url: poster) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    Color.black
                }
                .clipped()
                .opacity(0.6)
            }

            if let slot {
                PlayerLayerView(player: slot.player, fill: slot.fillsScreen)
                    .opacity(slot.isReady ? 1 : 0)
                    .animation(.easeOut(duration: 0.2), value: slot.isReady)

                if slot.failed {
                    failure
                } else if !slot.isReady && isCurrent {
                    ProgressView().controlSize(.large).tint(.white)
                }
            }

            if isCurrent && isPaused {
                Image(systemName: "play.fill")
                    .font(.system(size: 64, weight: .bold))
                    .foregroundStyle(.white.opacity(0.85))
                    .shadow(color: .black.opacity(0.4), radius: 12)
                    .transition(.scale.combined(with: .opacity))
                    .allowsHitTesting(false)
            }

            caption
        }
        .contentShape(Rectangle())
        .onTapGesture { if isCurrent { onTap() } }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.startsMediaSession)
        .accessibilityHint("Swipe up for the next video. Double-tap to pause or play.")
    }

    private var failure: some View {
        VStack(spacing: 10) {
            Image(systemName: "exclamationmark.triangle.fill")
                .font(.system(size: 30))
            Text("This video can't be played")
                .font(.system(size: 17, weight: .semibold))
            Text("Swipe to the next one.")
                .font(.system(size: 15))
                .foregroundStyle(Theme.secondary)
        }
        .foregroundStyle(.white)
        .padding(24)
    }

    private var caption: some View {
        VStack(alignment: .leading, spacing: 6) {
            Spacer()
            if let title = video.title, !title.isEmpty {
                Text(title)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(.white)
                    .lineLimit(3)
                    .multilineTextAlignment(.leading)
            }
            if let host = (video.referer ?? video.url).host {
                Text(URLInput.displayHost(host))
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(Theme.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20)
        .padding(.bottom, 44)
        .background(alignment: .bottom) {
            LinearGradient(colors: [.clear, .black.opacity(0.65)], startPoint: .top, endPoint: .bottom)
                .frame(height: 220)
                .allowsHitTesting(false)
        }
        .allowsHitTesting(false)
    }
}
