import AuthenticationServices
import Observation
import Supabase
import SwiftUI

/// «Sign in when an action needs it» (docs/ios-native-plan.md, «Гость»): a
/// guest looks at everything, and is asked to sign in at the moment they book,
/// write, vote or mark a hike.
///
///     @Environment(SignInGate.self) private var gate
///     gate.require("auth.reason.booking") { submitBooking() }
///
/// Signed in: the action runs at once. A guest: the sign-in sheet opens, and
/// the action runs after a sign-in; closing the sheet drops it.
@MainActor
@Observable
final class SignInGate {
    static let shared = SignInGate()

    struct Request: Identifiable {
        let id = UUID()
        /// Why the app asks, a key of Auth.strings («auth.reason.…»), or nil.
        let reason: String?
        let action: (() -> Void)?
    }

    /// The sheet is open while this is set (RootView).
    var request: Request?

    func require(_ reason: String? = nil, then action: @escaping () -> Void) {
        if SessionStore.shared.isSignedIn {
            action()
        } else {
            request = Request(reason: reason, action: action)
        }
    }

    /// Opens the sheet with nothing to do after it («Войти» in the profile).
    func signIn() {
        guard !SessionStore.shared.isSignedIn else { return }
        request = Request(reason: nil, action: nil)
    }
}

/// The sign-in sheet: email and password, Apple and Google in the app itself;
/// Telegram, WhatsApp, a new account and a forgotten password on the site's
/// pages inside the app. Either way the app and the site's pages end up
/// signed in to the same account (WebSessionBridge).
struct SignInSheet: View {
    let request: SignInGate.Request

    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var colorScheme

    @State private var email = ""
    @State private var password = ""
    @State private var busy = false
    @State private var problem: String?
    @State private var page: SitePage?
    @State private var apple = AppleSignIn.Request()
    @FocusState private var focus: Field?

    private enum Field { case email, password }

    /// A page of the site opened over the sheet.
    private struct SitePage: Identifiable {
        let path: String
        var id: String { path }
    }

    private static let table = "Auth"

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: Theme.Space.l) {
                    Text(LocalizedStringKey(request.reason ?? "auth.subtitle"), tableName: Self.table)
                        .font(.callout)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)

                    VStack(spacing: Theme.Space.m) {
                        TextField(text: $email) { Text("auth.email", tableName: Self.table) }
                            .textContentType(.username)
                            .keyboardType(.emailAddress)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.next)
                            .focused($focus, equals: .email)
                            .onSubmit { focus = .password }
                            .field()
                        SecureField(text: $password) { Text("auth.password", tableName: Self.table) }
                            .textContentType(.password)
                            .submitLabel(.go)
                            .focused($focus, equals: .password)
                            .onSubmit(signIn)
                            .field()
                    }

                    if let problem {
                        Text(LocalizedStringKey(problem), tableName: Self.table)
                            .font(.footnote)
                            .foregroundStyle(.red)
                            .multilineTextAlignment(.center)
                            .accessibilityAddTraits(.isStaticText)
                    }

                    Button(action: signIn) {
                        if busy { ProgressView() } else { Text("auth.submit", tableName: Self.table) }
                    }
                    .capsuleButton(.primary)
                    .disabled(busy || email.isEmpty || password.isEmpty)

                    Button { page = SitePage(path: "/forgot-password") } label: {
                        Text("auth.forgot", tableName: Self.table).font(.footnote)
                    }

                    HStack(spacing: Theme.Space.m) {
                        Rectangle().fill(.quaternary).frame(height: 1)
                        Text("auth.or", tableName: Self.table).font(.footnote).foregroundStyle(.secondary)
                        Rectangle().fill(.quaternary).frame(height: 1)
                    }

                    VStack(spacing: Theme.Space.m) {
                        appleButton
                        Button(action: google) { Text("auth.google", tableName: Self.table) }
                            .capsuleButton(.secondary)
                        // The site's own sign-in page: Telegram starts at once
                        // (?telegram=1), WhatsApp is a button on it.
                        Button { page = SitePage(path: "/login?telegram=1") } label: {
                            Text("auth.telegram", tableName: Self.table)
                        }
                        .capsuleButton(.secondary)
                        Button { page = SitePage(path: "/login") } label: {
                            Text("auth.whatsapp", tableName: Self.table)
                        }
                        .capsuleButton(.secondary)
                    }
                    .disabled(busy)

                    Button { page = SitePage(path: "/register") } label: {
                        Text("auth.register", tableName: Self.table).font(.callout.weight(.semibold))
                    }
                    .padding(.top, Theme.Space.s)

                    // Apple and Google make an account at once: the terms are said here.
                    Text("auth.legal", tableName: Self.table)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                        .environment(\.openURL, OpenURLAction { url in
                            page = SitePage(path: url.path)
                            return .handled
                        })
                }
                .padding(Theme.Space.xl)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Theme.background)
            .navigationTitle(Text("auth.title", tableName: Self.table))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Text("dialog.cancel") }
                }
            }
        }
        .sheet(item: $page) { page in
            WebScreen(path: page.path).presentationDragIndicator(.visible)
        }
        // Signed in, here or on a page of the site: the sheet closes and the
        // action the person came for goes on.
        .onChange(of: session.isSignedIn) { _, signedIn in
            guard signedIn else { return }
            page = nil
            dismiss()
            request.action?()
        }
    }

    /// Apple's own button: its words, its logo and its colours are Apple's rule.
    private var appleButton: some View {
        SignInWithAppleButton(.signIn) { request in
            apple = AppleSignIn.Request()
            apple.fill(request)
        } onCompletion: { result in
            let request = apple
            run {
                switch result {
                case .success(let answer):
                    try await session.signInWithApple(AppleSignIn.Answer(answer), request: request)
                case .failure(let error):
                    if (error as? ASAuthorizationError)?.code == .canceled { throw CancellationError() }
                    throw AppleSignIn.Failure.noAnswer
                }
            }
        }
        .signInWithAppleButtonStyle(colorScheme == .dark ? .white : .black)
        // The button keeps the colours it was made with.
        .id(colorScheme)
        // Apple: no smaller than the other ways to sign in (CapsuleButton).
        .frame(height: 57)
        .clipShape(Capsule())
    }

    private func signIn() {
        guard !busy, !email.isEmpty, !password.isEmpty else { return }
        run { try await session.signIn(email: email, password: password) }
    }

    private func google() {
        run { try await session.signInWithGoogle() }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        busy = true
        problem = nil
        focus = nil
        Task {
            defer { busy = false }
            do {
                try await work()
            } catch is CancellationError {
                // The person closed Apple's or Google's window: nothing to say.
            } catch {
                problem = SignInSheet.message(for: error)
            }
        }
    }

    /// A key of Auth.strings for what went wrong.
    private static func message(for error: Error) -> String {
        if RpcFailure.isOffline(error) { return "auth.error.offline" }
        if error is AppleSignIn.Failure { return "auth.error.apple" }
        if let failure = error as? GoogleSignIn.Failure {
            return failure == .notConfigured ? "auth.error.generic" : "auth.error.google"
        }
        if let failure = error as? AuthError {
            switch failure.errorCode {
            case .invalidCredentials: return "auth.error.credentials"
            case .emailNotConfirmed: return "auth.error.unconfirmed"
            default: return "auth.error.generic"
            }
        }
        return "auth.error.generic"
    }
}

private extension View {
    /// A text field of the sheet.
    func field() -> some View {
        padding(.horizontal, Theme.Space.l)
            .frame(minHeight: 50)
            .background(.background, in: RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: Theme.Radius.control, style: .continuous)
                    .stroke(.primary.opacity(0.12), lineWidth: 0.5)
            }
    }
}
