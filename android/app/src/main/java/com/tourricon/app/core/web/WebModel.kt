package com.tourricon.app.core.web

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.MutableContextWrapper
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.view.ContextThemeWrapper
import android.view.View
import android.view.ViewGroup
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.Toast
import androidx.activity.result.ActivityResultLauncher
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.net.toUri
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.tourricon.app.BuildConfig
import com.tourricon.app.R
import com.tourricon.app.core.AppConfig
import com.tourricon.app.core.backend.AccessToken
import com.tourricon.app.core.backend.GoogleSignIn
import com.tourricon.app.core.backend.SessionStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/**
 * One web view with a page of the site and everything the app decides for it:
 * which addresses stay in the app, what the site may ask the app for, what to
 * show without a network. The twin of ios/Tourricon/Core/Web/WebModel.swift.
 *
 * It outlives a change of the tab and a rotation: the web view is made with
 * the application's context and borrows the activity's while it is on screen.
 */
class WebModel(
    private val application: Context,
    /** The page this web view starts on, and returns to. */
    val start: String,
    private val sessions: SessionStore,
    private val google: GoogleSignIn,
) : WebHost {
    enum class Phase { LOADING, READY, OFFLINE, OUTDATED }

    var phase by mutableStateOf(if (isSupported) Phase.LOADING else Phase.OUTDATED)
        private set
    var canGoBack by mutableStateOf(false)
        private set

    /** Grows when the web view had to be made again. */
    var generation by mutableIntStateOf(0)
        private set

    /** Set by the screen that shows the page: closes it. False: it is a tab's own. */
    var onClose: () -> Boolean = { false }

    /** A video open over the whole screen. */
    var fullscreen by mutableStateOf<View?>(null)
        private set
    private var leaveFullscreen: WebChromeClient.CustomViewCallback? = null
    private var activity: Activity? = null

    /** Set by the screen: the phone's window for choosing a file. */
    var filePicker: ActivityResultLauncher<Intent>? = null
    private var chosenFiles: ValueCallback<Array<Uri>>? = null

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val bridge = WebBridge(sessions, this)
    private val wrapper = MutableContextWrapper(application)
    private var failedUrl: String? = null
    private var forgetHistory = false

    /** Null when the phone's web view is too old for the site's pages (Phase.OUTDATED). */
    var webView: WebView? = null
        private set

    init {
        if (isSupported) {
            webView = make().also { it.loadUrl(start) }
            scope.launch {
                sessions.session.map { it?.accessToken?.let(AccessToken::sessionId) }
                    .distinctUntilChanged()
                    .drop(1)
                    .collect { run(WebBridge.SESSION_CHANGED) }
            }
        }
    }

    // For the screen

    /** Puts the web view on this screen. */
    fun attach(activity: Activity): WebView? {
        this.activity = activity
        // The site has one light look: its menus and pickers stay light in the
        // app's dark theme too.
        wrapper.baseContext = ContextThemeWrapper(activity, R.style.Theme_Tourricon)
        webView?.let { view -> (view.parent as? ViewGroup)?.removeView(view) }
        return webView
    }

    fun closeFullscreen() {
        leaveFullscreen?.onCustomViewHidden()
        chrome.onHideCustomView()
    }

    fun detach() {
        closeFullscreen()
        activity = null
        wrapper.baseContext = application
        onClose = { false }
        filePicker = null
    }

    fun goBack() {
        webView?.goBack()
    }

    fun retry() {
        phase = Phase.LOADING
        webView?.loadUrl(failedUrl ?: webView?.url ?: start)
    }

    /** Back to the page the web view started on (a tap on the current tab). */
    fun returnToStart() {
        val view = webView ?: return
        if (view.url == start && phase == Phase.READY) {
            view.evaluateJavascript("window.scrollTo({top:0,behavior:'smooth'})", null)
            return
        }
        if (phase == Phase.OFFLINE) phase = Phase.LOADING
        forgetHistory = true
        view.loadUrl(start)
    }

    fun filesChosen(resultCode: Int, data: Intent?) {
        chosenFiles?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
        chosenFiles = null
    }

    fun destroy() {
        scope.cancel()
        detach()
        chosenFiles?.onReceiveValue(null)
        chosenFiles = null
        webView?.let {
            (it.parent as? ViewGroup)?.removeView(it)
            it.destroy()
        }
        webView = null
    }

    // The web view

    private val client = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            // Frames inside a page (a video player, a map) load what they need.
            if (!request.isForMainFrame) return false
            val url = request.url
            if (AppConfig.isSite(url) || AppConfig.isSignInStep(url)) return false
            openOutside(url)
            return true
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            failedUrl = null
        }

        override fun onPageCommitVisible(view: WebView, url: String) {
            if (failedUrl == null) phase = Phase.READY
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
            if (forgetHistory && url == start) {
                forgetHistory = false
                view.clearHistory()
            }
            canGoBack = view.canGoBack()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            failedUrl = request.url.toString()
            phase = Phase.OFFLINE
        }

        /** Android stopped the page's process (memory): the page is made again. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            val url = view.url ?: start
            (view.parent as? ViewGroup)?.removeView(view)
            view.destroy()
            phase = Phase.LOADING
            canGoBack = false
            webView = make().also { it.loadUrl(url) }
            generation++
            return true
        }
    }

    private val chrome = object : WebChromeClient() {
        override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult) =
            dialog(message, onCancel = result::confirm) {
                setPositiveButton(R.string.dialog_ok) { _, _ -> result.confirm() }
            }

        override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult) =
            dialog(message, onCancel = result::cancel) {
                setPositiveButton(R.string.dialog_ok) { _, _ -> result.confirm() }
                setNegativeButton(R.string.dialog_cancel) { _, _ -> result.cancel() }
            }

        override fun onJsPrompt(
            view: WebView,
            url: String,
            message: String,
            defaultValue: String?,
            result: JsPromptResult,
        ) = dialog(message, onCancel = result::cancel) {
            val field = EditText(context).apply { setText(defaultValue) }
            setView(field)
            setPositiveButton(R.string.dialog_ok) { _, _ -> result.confirm(field.text.toString()) }
            setNegativeButton(R.string.dialog_cancel) { _, _ -> result.cancel() }
        }

        /** A video over the whole screen: YouTube's player, the site's own. */
        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            val window = activity?.window
            if (window == null || fullscreen != null) return callback.onCustomViewHidden()
            view.setBackgroundColor(Color.BLACK)
            (window.decorView as ViewGroup).addView(view)
            WindowCompat.getInsetsController(window, view).apply {
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                hide(WindowInsetsCompat.Type.systemBars())
            }
            leaveFullscreen = callback
            fullscreen = view
        }

        override fun onHideCustomView() {
            val view = fullscreen ?: return
            fullscreen = null
            leaveFullscreen = null
            (view.parent as? ViewGroup)?.removeView(view)
            activity?.window?.let { WindowCompat.getInsetsController(it, it.decorView).show(WindowInsetsCompat.Type.systemBars()) }
        }

        override fun onShowFileChooser(
            view: WebView,
            callback: ValueCallback<Array<Uri>>,
            params: FileChooserParams,
        ): Boolean {
            chosenFiles?.onReceiveValue(null)
            chosenFiles = null
            val picker = filePicker ?: return false
            return try {
                val intent = params.createIntent()
                if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                picker.launch(intent)
                chosenFiles = callback
                true
            } catch (_: ActivityNotFoundException) {
                tell(R.string.open_failed)
                false
            }
        }
    }

    // The site's own pages: other addresses open outside. The features are
    // checked once, before the first web view (isSupported).
    @SuppressLint("SetJavaScriptEnabled", "RequiresFeature")
    private fun make(): WebView = WebView(wrapper).apply {
        layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        setBackgroundColor(SITE_BACKGROUND)
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            // A window the page opens is the same one: the app has one.
            javaScriptCanOpenWindowsAutomatically = true
            // A silent video may start itself, as in the browser.
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            userAgentString = "$userAgentString ${AppConfig.USER_AGENT_SUFFIX}"
        }
        // A file to save: the browser knows how.
        setDownloadListener { url, _, _, _, _ -> openOutside(url.toUri()) }
        webViewClient = client
        webChromeClient = chrome
        WebViewCompat.addWebMessageListener(this, WebBridge.PORT, ORIGINS) { _, message, origin, isMainFrame, reply ->
            receive(message, origin, isMainFrame, reply)
        }
        WebViewCompat.addDocumentStartJavaScript(this, WebBridge.SCRIPT, ORIGINS)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
    }

    private fun receive(message: WebMessageCompat, origin: Uri, isMainFrame: Boolean, reply: JavaScriptReplyProxy) {
        // Only the site's own pages, not a frame of another site inside one.
        val text = message.data
        if (!isMainFrame || !AppConfig.isSite(origin) || text == null) return
        scope.launch { bridge.answer(text)?.let(reply::postMessage) }
    }

    private fun run(script: String) {
        // Only a page of the site is told anything.
        if (webView?.url?.let { AppConfig.isSite(it.toUri()) } == true) webView?.evaluateJavascript(script, null)
    }

    // What the site asks the app for

    override fun closeScreen(): Boolean = onClose()

    override fun googleSignIn(url: String) {
        val address = url.toUri()
        if (!GoogleSignIn.accepts(address)) return run(WebBridge.googleAnswer("failed"))
        scope.launch {
            when (val outcome = google.start(address)) {
                // Google's answer, on the site's own /auth/google: the page that
                // started the sign-in kept the nonce in this web view.
                is GoogleSignIn.Outcome.Returned -> webView?.loadUrl(outcome.address.toString())
                GoogleSignIn.Outcome.Cancelled -> run(WebBridge.googleAnswer("cancelled"))
                GoogleSignIn.Outcome.Failed -> run(WebBridge.googleAnswer("failed"))
            }
        }
    }

    override fun share(title: String?, text: String?, url: String?) {
        val intent = Intent(Intent.ACTION_SEND).setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, listOfNotNull(text, url).joinToString("\n"))
            .putExtra(Intent.EXTRA_SUBJECT, title)
        launchOutside(Intent.createChooser(intent, null))
    }

    // Outside the app

    /** Another site in the browser (or that site's own app), a phone number, a letter, Telegram, WhatsApp. */
    private fun openOutside(url: Uri) {
        val scheme = url.scheme?.lowercase() ?: return
        if (scheme in BLOCKED_SCHEMES) return
        launchOutside(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
    }

    private fun launchOutside(intent: Intent) {
        try {
            wrapper.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: ActivityNotFoundException) {
            tell(R.string.open_failed)
        }
    }

    private fun tell(text: Int) = Toast.makeText(wrapper, text, Toast.LENGTH_LONG).show()

    /** Shows the page's dialog in the app's own window; false (the page gets a cancel) when there is none. */
    private fun dialog(message: String, onCancel: () -> Unit, build: AlertDialog.Builder.() -> Unit): Boolean {
        if (wrapper.baseContext === application) return false
        AlertDialog.Builder(wrapper).setMessage(message).setOnCancelListener { onCancel() }.apply(build).show()
        return true
    }

    companion object {
        private val ORIGINS = setOf(AppConfig.SITE, AppConfig.SITE.replace("https://", "https://www."))
        private val BLOCKED_SCHEMES = setOf("file", "content", "javascript", "data", "blob", "about", "intent")

        /** Under the page until it draws itself: the site's own background. */
        private const val SITE_BACKGROUND = 0xFFFAFAF7.toInt()

        /** The bridge with the site needs Android System WebView of 2021 or newer. */
        val isSupported: Boolean
            get() = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
                WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
    }
}
