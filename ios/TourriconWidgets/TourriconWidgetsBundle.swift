import SwiftUI
import WidgetKit

/// The widget extension of the app. For now it holds one thing: the tour-day
/// Live Activity (docs/ios-wallet.md). Home-screen widgets come later
/// (docs/ios-native-plan.md, «Телефон»).
@main
struct TourriconWidgetsBundle: WidgetBundle {
    var body: some Widget {
        TourLiveActivity()
    }
}
