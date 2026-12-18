import SwiftUI

/// The «В походе» tab. For now the site's page inside the app; the section's own
/// screen replaces this file and nothing else (docs/ios-native-plan.md).
struct HikeRoot: View {
    @Environment(Navigator.self) private var navigator

    var body: some View {
        WebScreen(path: AppTab.hike.rootPath, returnSignal: navigator.reselectCount(.hike))
    }
}
