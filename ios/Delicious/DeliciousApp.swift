import DeliciousKit
import SwiftUI

@main
struct DeliciousApp: App {
    @State private var model = AppModel()
    @State private var generated = GeneratedModel()

    init() {
        AudioPolicy.apply(soundOn: Settings.soundOn(in: .standard))
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .environment(generated)
                .preferredColorScheme(.dark)
                .tint(.white)
                .onOpenURL { model.handleDeepLink($0) }
        }
    }
}
