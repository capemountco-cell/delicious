import AVFoundation

/// Sound is off unless the Settings toggle is on.
/// Muted: `.ambient`, mixing with other audio, so Delicious never interrupts music or podcasts.
/// Sound on: `.playback`, so videos are heard even with the ring/silent switch on silent.
enum AudioPolicy {
    static func apply(soundOn: Bool) {
        let session = AVAudioSession.sharedInstance()
        do {
            if soundOn {
                try session.setCategory(.playback, mode: .moviePlayback, options: [])
            } else {
                try session.setCategory(.ambient, mode: .default, options: [.mixWithOthers])
            }
            try session.setActive(true, options: [])
        } catch {
            // Playback still works with the default session; nothing to show the user.
        }
    }
}
