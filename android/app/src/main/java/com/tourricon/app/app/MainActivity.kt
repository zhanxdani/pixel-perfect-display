package com.tourricon.app.app

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.graphics.toArgb
import androidx.core.graphics.drawable.toDrawable
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.tourricon.app.core.design.AppTheme
import com.tourricon.app.core.design.Palette
import com.tourricon.app.core.design.isDark

class MainActivity : ComponentActivity() {
    private val navigator: Navigator by viewModels()
    private val graph get() = (application as TourriconApplication).graph

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        graph.google.attach(this)
        // Opened again after a kill in the background, the activity gets its old link once more.
        if (savedInstanceState == null) follow(intent)
        setContent {
            val dark = graph.appearance.current.isDark()
            val darkBars = dark || graph.appearance.darkScreens > 0
            LaunchedEffect(dark, darkBars) {
                // The app goes under the system's bars; their icons follow its theme, not the phone's.
                enableEdgeToEdge(statusBarStyle = bars(darkBars), navigationBarStyle = bars(darkBars))
                window.setBackgroundDrawable(Palette.of(dark).background.toArgb().toDrawable())
            }
            CompositionLocalProvider(LocalGraph provides graph, LocalNavigator provides navigator) {
                AppTheme(dark) { RootView(navigator) }
            }
        }
    }

    private fun bars(dark: Boolean) =
        if (dark) SystemBarStyle.dark(Color.TRANSPARENT) else SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)

    override fun onStart() {
        super.onStart()
        graph.hike.opened()
        graph.push.opened()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        follow(intent)
    }

    /** A https://tourricon.com/… link opens on its own screen. */
    private fun follow(intent: Intent) {
        val link = intent.data ?: return
        if (intent.action != Intent.ACTION_VIEW || graph.google.takes(link)) return
        navigator.open(link)
    }
}
