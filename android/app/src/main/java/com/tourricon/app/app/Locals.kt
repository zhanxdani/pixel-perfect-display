package com.tourricon.app.app

import androidx.compose.runtime.staticCompositionLocalOf

/** The app's shared parts: `LocalGraph.current.sessions`. */
val LocalGraph = staticCompositionLocalOf<AppGraph> { error("no AppGraph") }

/** How a screen moves the person around: `LocalNavigator.current.open(…)`. */
val LocalNavigator = staticCompositionLocalOf<Navigation> { error("no Navigator") }
