import AVFoundation
import DeliciousKit
import Observation
import SwiftUI
import UIKit

/// One video's player. Loops forever; muted unless sound is on in Settings.
@MainActor
@Observable
final class PlayerSlot {
    let player: AVPlayer
    private(set) var isReady = false
    private(set) var failed = false
    /// Natural size of the video, once known. Used to fill the screen with vertical videos.
    private(set) var videoSize: CGSize = .zero
    /// Called each time the video reaches its end and starts again.
    @ObservationIgnored var onLoop: (() -> Void)?

    @ObservationIgnored private var endObserver: NSObjectProtocol?
    @ObservationIgnored private var statusObservation: NSKeyValueObservation?
    @ObservationIgnored private var sizeObservation: NSKeyValueObservation?
    @ObservationIgnored private var readyObservation: NSKeyValueObservation?

    init(video: FeedVideo, muted: Bool) {
        var headers = ["User-Agent": UserAgent.mobileSafari]
        if let referer = video.referer { headers["Referer"] = referer.absoluteString }
        let asset = AVURLAsset(url: video.url, options: ["AVURLAssetHTTPHeaderFieldsKey": headers])
        let item = AVPlayerItem(asset: asset)
        item.preferredForwardBufferDuration = 5
        let player = AVPlayer(playerItem: item)
        player.isMuted = muted
        player.actionAtItemEnd = .none
        player.preventsDisplaySleepDuringVideoPlayback = true
        self.player = player

        endObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self, weak player] _ in
            player?.seek(to: .zero)
            player?.play()
            MainActor.assumeIsolated { self?.onLoop?() }
        }
        statusObservation = item.observe(\.status, options: [.initial, .new]) { [weak self] item, _ in
            let failed = item.status == .failed
            DispatchQueue.main.async { if failed { self?.failed = true } }
        }
        sizeObservation = item.observe(\.presentationSize, options: [.new]) { [weak self] item, _ in
            let size = item.presentationSize
            DispatchQueue.main.async { if size.width > 0 { self?.videoSize = size } }
        }
        readyObservation = player.observe(\.timeControlStatus, options: [.new]) { [weak self] player, _ in
            let playing = player.timeControlStatus == .playing
            DispatchQueue.main.async { if playing { self?.isReady = true } }
        }
    }

    /// Vertical (or square-ish) videos fill the screen like TikTok; landscape videos fit.
    var fillsScreen: Bool {
        guard videoSize.width > 0 else { return true }
        return videoSize.height / videoSize.width >= 1.2
    }

    func play() { player.play() }

    func pause() { player.pause() }

    func rewindAndPause() {
        player.pause()
        player.seek(to: .zero)
    }

    func teardown() {
        player.pause()
        player.replaceCurrentItem(with: nil)
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        statusObservation?.invalidate()
        sizeObservation?.invalidate()
        readyObservation?.invalidate()
    }
}

/// Keeps players for the video on screen and its neighbours, so swiping is instant.
/// Exactly one video plays at a time.
@MainActor
@Observable
final class FeedPlayback {
    private(set) var slots: [Int: PlayerSlot] = [:]
    private(set) var current: Int = 0
    private(set) var isPaused = false
    private var videos: [FeedVideo] = []
    private var muted = true

    func configure(videos: [FeedVideo], muted: Bool) {
        self.videos = videos
        self.muted = muted
    }

    func focus(on index: Int) {
        guard !videos.isEmpty else { return }
        let keep = PreloadWindow.indices(around: index, count: videos.count, radius: 1)
        for (i, slot) in slots where !keep.contains(i) {
            slot.teardown()
            slots[i] = nil
        }
        for i in keep where slots[i] == nil {
            slots[i] = PlayerSlot(video: videos[i], muted: muted)
        }
        current = PreloadWindow.clamp(index, count: videos.count)
        isPaused = false
        for (i, slot) in slots {
            if i == current { slot.play() } else { slot.rewindAndPause() }
        }
    }

    func togglePause() {
        guard let slot = slots[current] else { return }
        isPaused.toggle()
        if isPaused { slot.pause() } else { slot.play() }
    }

    func setMuted(_ muted: Bool) {
        self.muted = muted
        for slot in slots.values { slot.player.isMuted = muted }
    }

    /// App went to the background or the feed closed.
    func pauseAll() {
        for slot in slots.values { slot.pause() }
    }

    func resume() {
        guard !isPaused else { return }
        slots[current]?.play()
    }

    func stopAll() {
        for slot in slots.values { slot.teardown() }
        slots = [:]
    }
}

/// AVPlayerLayer in SwiftUI.
struct PlayerLayerView: UIViewRepresentable {
    let player: AVPlayer
    let fill: Bool

    final class LayerView: UIView {
        override class var layerClass: AnyClass { AVPlayerLayer.self }
        var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
    }

    func makeUIView(context: Context) -> LayerView {
        let view = LayerView()
        view.backgroundColor = .black
        view.playerLayer.player = player
        view.playerLayer.videoGravity = fill ? .resizeAspectFill : .resizeAspect
        return view
    }

    func updateUIView(_ view: LayerView, context: Context) {
        if view.playerLayer.player !== player { view.playerLayer.player = player }
        let gravity: AVLayerVideoGravity = fill ? .resizeAspectFill : .resizeAspect
        if view.playerLayer.videoGravity != gravity { view.playerLayer.videoGravity = gravity }
    }
}
