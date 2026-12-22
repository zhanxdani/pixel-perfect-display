import Testing
import UIKit
@testable import Tourricon

/// The swipe from the edge on a page of the site opened on top of a tab
/// (BackSwipe.swift): when it closes the screen, and that the system gets its
/// gesture back for the screens of the app.
@MainActor
@Suite struct BackSwipeTests {
    /// What the system leaves in charge of the gesture.
    private final class SystemDelegate: NSObject, UIGestureRecognizerDelegate {}

    /// A tab: its start and the screens on top of it, nothing on the display.
    @MainActor private final class Tab {
        let navigation = UINavigationController(rootViewController: UIViewController())
        let system = SystemDelegate()
        var gesture: UIGestureRecognizer { navigation.interactivePopGestureRecognizer! }

        init() {
            navigation.loadViewIfNeeded()
            gesture.delegate = system
        }

        /// Opens a page of the site; `hasHistory`: the person went on inside it.
        func open(hasHistory: Bool = false) -> BackSwipeController {
            let swipe = BackSwipeController(closes: { !hasHistory })
            let screen = UIViewController()
            screen.addChild(swipe)
            swipe.didMove(toParent: screen)
            navigation.pushViewController(screen, animated: false)
            return swipe
        }
    }

    @Test func aPageWithNothingBehindItCloses() {
        let tab = Tab()
        let page = tab.open()
        page.viewDidAppear(false)
        #expect(tab.gesture.delegate === page)
        #expect(page.gestureRecognizerShouldBegin(tab.gesture))
    }

    /// The web view's own swipe goes back a page of the site.
    @Test func aPageWithHistoryIsLeftToTheWebView() {
        let tab = Tab()
        let page = tab.open(hasHistory: true)
        page.viewDidAppear(false)
        #expect(!page.gestureRecognizerShouldBegin(tab.gesture))
    }

    /// Nothing under the screen: a swipe there would freeze the tab.
    @Test func theStartOfATabDoesNotClose() {
        let tab = Tab()
        let page = tab.open()
        page.viewDidAppear(false)
        tab.navigation.setViewControllers([page.parent!], animated: false)
        #expect(!page.gestureRecognizerShouldBegin(tab.gesture))
    }

    @Test func theSystemGetsItsGestureBack() {
        let tab = Tab()
        let page = tab.open()
        page.viewDidAppear(false)
        page.viewDidDisappear(false)
        #expect(tab.gesture.delegate === tab.system)
    }

    /// One page on top of another, whichever of the two is told first.
    @Test(arguments: [true, false]) func pagesOnTopOfEachOther(appearsFirst: Bool) {
        let tab = Tab()
        let lower = tab.open()
        lower.viewDidAppear(false)

        func swap(from: BackSwipeController, to: BackSwipeController) {
            if appearsFirst { to.viewDidAppear(false) }
            from.viewDidDisappear(false)
            if !appearsFirst { to.viewDidAppear(false) }
        }
        let upper = tab.open()
        swap(from: lower, to: upper)
        #expect(tab.gesture.delegate === upper)

        tab.navigation.popViewController(animated: false)
        swap(from: upper, to: lower)
        #expect(tab.gesture.delegate === lower)

        lower.viewDidDisappear(false)
        #expect(tab.gesture.delegate === tab.system)
    }
}
