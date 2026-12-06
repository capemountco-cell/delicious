import DeliciousKit
import SwiftUI

@main
struct DeliciousApp: App {
    @State private var model = AppModel()

    init() {
        AudioPolicy.apply(soundOn: Settings.soundOn(in: .standard))
    }

    var body: some Scene {
        WindowGroup {
            HomeView()
                .environment(model)
                .preferredColorScheme(.dark)
                .tint(.white)
                .onOpenURL { model.handleDeepLink($0) }
        }
    }
}
