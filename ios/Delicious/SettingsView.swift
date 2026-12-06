import DeliciousKit
import SwiftUI

struct SettingsView: View {
    @Environment(GeneratedModel.self) private var generated
    @AppStorage(Settings.soundOnKey) private var soundOn = Settings.soundOnDefault
    @AppStorage(Settings.autoplayKey) private var autoplay = Settings.autoplayDefault
    @Environment(\.dismiss) private var dismiss
    @State private var confirmClear = false

    private var version: String {
        let info = Bundle.main.infoDictionary
        return "\(info?["CFBundleShortVersionString"] as? String ?? "1.0") (\(info?["CFBundleVersion"] as? String ?? "1"))"
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle(isOn: $soundOn) {
                        Label("Sound", systemImage: soundOn ? "speaker.wave.2.fill" : "speaker.slash.fill")
                    }
                    Toggle(isOn: $autoplay) {
                        Label("Autoplay", systemImage: autoplay ? "play.circle.fill" : "play.slash")
                    }
                } header: {
                    Text("Playback")
                } footer: {
                    Text("Sound is off by default. When it's on, videos play with sound and a voice button appears on each post in the feed. Autoplay is on by default; turn it off and videos wait for a tap. Press and hold a post for "Not interested".")
                }

                Section {
                    Button(role: .destructive) {
                        confirmClear = true
                    } label: {
                        Label("Clear likes", systemImage: "heart.slash")
                    }
                    .disabled(generated.likedIDs.isEmpty)
                } header: {
                    Text("Your likes")
                } footer: {
                    Text(generated.likedIDs.isEmpty
                        ? "Posts you like are saved in Saved, and every like, watch and skip teaches the feed what to show you next."
                        : "\(generated.likedIDs.count) liked on this iPhone. They fill Saved. Likes, what you watch and what you skip shape what the feed shows you next.")
                }

                Section {
                    Label("Every character is an original, fictional adult, made fresh for each post.", systemImage: "sparkles")
                        .font(.system(size: 15))
                        .foregroundStyle(Theme.secondary)
                } header: {
                    Text("The feed")
                }

                Section {
                    LabeledContent("Version", value: version)
                } header: {
                    Text("About")
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.large)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }.fontWeight(.semibold)
                }
            }
            .confirmationDialog("Clear all likes?", isPresented: $confirmClear, titleVisibility: .visible) {
                Button("Clear likes", role: .destructive) { generated.clearLikes() }
            } message: {
                Text("Saved will be empty. The feed keeps what it has learned so far.")
            }
            .onChange(of: soundOn) { _, on in
                AudioPolicy.apply(soundOn: on)
            }
        }
    }
}
