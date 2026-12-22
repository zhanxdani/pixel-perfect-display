import SwiftUI
import UIKit

/// The system's swipe from the left edge on a screen without a navigation bar.
///
/// The system turns the swipe off together with the bar, and a page of the site
/// hides the bar: its own header is the screen's header. That header does not
/// always have «Назад» (a guest sees the menu there, a page that did not load
/// has no header at all), so the swipe has to close the screen by itself.
///
/// Put it behind the screen's content: `.background(BackSwipe { … })`.
struct BackSwipe: UIViewControllerRepresentable {
    /// Asked at the start of every swipe: whether it closes the screen now.
    let closes: () -> Bool

    func makeUIViewController(context: Context) -> BackSwipeController {
        BackSwipeController(closes: closes)
    }

    func updateUIViewController(_ controller: BackSwipeController, context: Context) {}
}

/// Answers for the system's gesture while its screen is the one on top, and
/// gives it back afterwards: the screens of the app keep the system's rules
/// (a form with unsaved changes does not close by a swipe).
final class BackSwipeController: UIViewController, UIGestureRecognizerDelegate {
    private let closes: () -> Bool
    private weak var gesture: UIGestureRecognizer?
    /// Who answered for the gesture before: the system.
    private weak var system: UIGestureRecognizerDelegate?

    init(closes: @escaping () -> Bool) {
        self.closes = closes
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard let gesture = navigationController?.interactivePopGestureRecognizer, gesture.delegate !== self else { return }
        self.gesture = gesture
        // Another page of the site may not have given the gesture back yet.
        let current = gesture.delegate
        system = (current as? BackSwipeController)?.system ?? current
        gesture.delegate = self
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if gesture?.delegate === self { gesture?.delegate = system }
    }

    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        // At the start of a tab, or in the middle of another transition, the
        // system's swipe would leave the stack stuck.
        guard let navigationController, navigationController.viewControllers.count > 1,
              navigationController.transitionCoordinator == nil else { return false }
        return closes()
    }
}
