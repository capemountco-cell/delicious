import DeliciousKit
import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(GeneratedModel.self) private var generated
    @AppStorage(Settings.soundOnKey) private var soundOn = Settings.soundOnDefault
    @AppStorage(Settings.resumeKey) private var resume = Settings.resumeDefault
    @AppStorage(Settings.serverParsingKey) private var serverParsing = Settings.serverParsingDefault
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
                    Toggle(isOn: $resume) {
                        Label("Resume where I left off", systemImage: "arrow.uturn.forward")
                    }
                } header: {
                    Text("Playback")
                } footer: {
                    Text("Sound is off by default. When it's on, videos play with sound and a voice button appears on each post in the feed. Nothing in the feed can turn sound on by accident.")
                }

                Section {
                    Toggle(isOn: $serverParsing) {
                        Label("Use Delicious server", systemImage: "server.rack")
                    }
                } header: {
                    Text("Finding videos")
                } footer: {
                    Text("The server reads links for you and remembers results for a few hours. Your phone reads the link itself when the server is off or finds nothing.")
                }

                Section {
                    Button(role: .destructive) {
                        confirmClear = true
                    } label: {
                        Label("Delete saved links", systemImage: "trash")
                    }
                    .disabled(model.feeds.isEmpty)
                    Button(role: .destructive) {
                        generated.clearLikes()
                    } label: {
                        Label("Clear likes", systemImage: "heart.slash")
                    }
                    .disabled(generated.liked.isEmpty)
                } header: {
                    Text("Your data")
                } footer: {
                    Text(model.feeds.isEmpty ? "No saved links." : "\(model.feeds.count) saved \(model.feeds.count == 1 ? "link" : "links"), \(model.feeds.reduce(0) { $0 + $1.videos.count }) videos.")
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
                } footer: {
                    Text("Open links from Shortcuts or other apps with delicious://open?url= followed by the link.")
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.large)
            .safeAreaInset(edge: .bottom) { Color.clear.frame(height: 72) } // room for the tab bar
            .confirmationDialog("Delete all saved links?", isPresented: $confirmClear, titleVisibility: .visible) {
                Button("Delete all", role: .destructive) { model.removeAll() }
            } message: {
                Text("This removes every saved link from this iPhone.")
            }
            .onChange(of: soundOn) { _, on in
                AudioPolicy.apply(soundOn: on)
            }
        }
    }
}
