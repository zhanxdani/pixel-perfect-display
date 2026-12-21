import SwiftUI
import WidgetKit

/// The widget extension of the app: the tour-day Live Activity
/// (docs/ios-wallet.md) and the home-screen widgets «Следующий тур» and
/// «Моя область» (docs/ios-widgets.md).
@main
struct TourriconWidgetsBundle: WidgetBundle {
    var body: some Widget {
        TourLiveActivity()
        NextTripWidget()
        SeasonRegionWidget()
    }
}
