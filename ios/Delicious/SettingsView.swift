import DeliciousKit
import SwiftUI

/// Settings, as a dark sheet that blends into the app: flat rows on near-black with hairline
/// dividers, a short explanation under each control, and a quiet footer instead of boxed sections.
struct SettingsView: View {
    @Environment(GeneratedModel.self) private var generated
    @AppStorage(Settings.soundOnKey) private var soundOn = Settings.soundOnDefault
    @AppStorage(Settings.autoplayKey) private var autoplay = Settings.autoplayDefault
    @Environment(\.dismiss) private var dismiss
    @State private var confirmClear = false

    static let sheetBackground = Color(white: 0.04)

    private var version: String {
        let info = Bundle.main.infoDictionary
        return "\(info?["CFBundleShortVersionString"] as? String ?? "1.0") (\(info?["CFBundleVersion"] as? String ?? "1"))"
    }

    private var likesNote: String {
        generated.likedIDs.isEmpty
            ? "Posts you like fill Saved, and every like, watch and skip shapes what the feed shows next."
            : "\(generated.likedIDs.count) liked on this iPhone. Likes fill Saved and shape what the feed shows next."
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                header

                sectionTitle("Playback")
                ToggleRow(icon: soundOn ? "speaker.wave.2" : "speaker.slash", title: "Sound",
                          note: "Videos play with sound, and a voice button appears on each post.", isOn: $soundOn)
                divider
                ToggleRow(icon: autoplay ? "play.circle" : "play.slash", title: "Autoplay",
                          note: "Videos start as soon as they're on screen. Off: tap to play.", isOn: $autoplay)
                Text("Press and hold any post for “Not interested”.")
                    .font(.system(size: 13))
                    .foregroundStyle(Theme.secondary)
                    .padding(.leading, 56)
                    .padding(.trailing, 20)
                    .padding(.top, 6)

                sectionTitle("Your likes")
                Button {
                    confirmClear = true
                } label: {
                    HStack(spacing: 14) {
                        Image(systemName: "heart.slash")
                            .font(.system(size: 19))
                            .frame(width: 22)
                            .foregroundStyle(Theme.danger)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Clear likes")
                                .font(.system(size: 16, weight: .medium))
                                .foregroundStyle(Theme.danger)
                            Text(likesNote)
                                .font(.system(size: 13))
                                .foregroundStyle(Theme.secondary)
                                .multilineTextAlignment(.leading)
                        }
                        Spacer(minLength: 8)
                        Image(systemName: "chevron.right")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(Theme.tertiary)
                    }
                    .padding(.horizontal, 20)
                    .padding(.vertical, 14)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(generated.likedIDs.isEmpty)
                .opacity(generated.likedIDs.isEmpty ? 0.5 : 1)

                footer
                    .padding(.top, 56)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollIndicators(.hidden)
        .background(Self.sheetBackground.ignoresSafeArea())
        .preferredColorScheme(.dark)
        .confirmationDialog("Clear all likes?", isPresented: $confirmClear, titleVisibility: .visible) {
            Button("Clear likes", role: .destructive) { generated.clearLikes() }
        } message: {
            Text("Saved will be empty. The feed keeps what it has learned so far.")
        }
        .onChange(of: soundOn) { _, on in
            AudioPolicy.apply(soundOn: on)
        }
    }

    private var header: some View {
        HStack {
            Text("Settings")
                .font(.system(size: 22, weight: .semibold))
                .accessibilityAddTraits(.isHeader)
            Spacer()
            Button { dismiss() } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .background(Circle().fill(Color.white.opacity(0.08)))
            }
            .accessibilityLabel("Done")
        }
        .padding(.horizontal, 20)
        .padding(.top, 22)
        .padding(.bottom, 4)
    }

    private func sectionTitle(_ text: String) -> some View {
        Text(text.uppercased())
            .font(.system(size: 12, weight: .medium))
            .kerning(1)
            .foregroundStyle(Theme.secondary)
            .padding(.horizontal, 20)
            .padding(.top, 26)
            .padding(.bottom, 4)
            .accessibilityAddTraits(.isHeader)
    }

    private var divider: some View {
        Rectangle()
            .fill(Color.white.opacity(0.07))
            .frame(height: 1)
            .padding(.leading, 56)
    }

    private var footer: some View {
        VStack(spacing: 10) {
            Image(systemName: "sparkles")
                .font(.system(size: 18))
            Text("Every character is an original, fictional adult, made fresh for each post.")
                .font(.system(size: 13))
                .multilineTextAlignment(.center)
            Text("Funimation · Version \(version)")
                .font(.system(size: 12))
        }
        .foregroundStyle(Theme.secondary)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 32)
        .padding(.bottom, 40)
    }
}

/// One setting: icon, title, a short note under it, and a white switch.
private struct ToggleRow: View {
    let icon: String
    let title: String
    let note: String
    @Binding var isOn: Bool

    var body: some View {
        Toggle(isOn: $isOn) {
            HStack(spacing: 14) {
                Image(systemName: icon)
                    .font(.system(size: 19))
                    .frame(width: 22)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.system(size: 16, weight: .medium))
                    Text(note)
                        .font(.system(size: 13))
                        .foregroundStyle(Theme.secondary)
                }
            }
        }
        .toggleStyle(MonoSwitch())
        .padding(.horizontal, 20)
        .padding(.vertical, 14)
    }
}

/// A switch in the app's colours: white with a dark knob when on, dark grey when off.
private struct MonoSwitch: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Button {
            withAnimation(.spring(duration: 0.25)) { configuration.isOn.toggle() }
        } label: {
            HStack(spacing: 12) {
                configuration.label
                Spacer(minLength: 8)
                Capsule()
                    .fill(configuration.isOn ? Color.white : Color(white: 0.17))
                    .frame(width: 51, height: 31)
                    .overlay(alignment: configuration.isOn ? .trailing : .leading) {
                        Circle()
                            .fill(configuration.isOn ? SettingsView.sheetBackground : Color(white: 0.56))
                            .padding(2)
                    }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityRepresentation {
            Toggle(isOn: configuration.$isOn) { configuration.label }
        }
    }
}
