package com.tourricon.app

import android.content.Intent
import android.net.Uri
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import com.tourricon.app.app.MainActivity
import com.tourricon.app.app.TourriconApplication
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The real application and activity start, on the oldest and on a new Android. */
@RunWith(RobolectricTestRunner::class)
@Config(application = TourriconApplication::class, qualifiers = "ru-w412dp-h892dp-xxhdpi", sdk = [26, 36])
class AppStartTest {
    @get:Rule val compose = createEmptyComposeRule()

    private fun open(link: String?) = ActivityScenario.launch<MainActivity>(
        Intent(ApplicationProvider.getApplicationContext(), MainActivity::class.java).apply {
            if (link != null) {
                action = Intent.ACTION_VIEW
                data = Uri.parse(link)
            }
        },
    )

    @Test fun itStartsAndTheTabsAnswer() {
        open(null).use {
            compose.onNodeWithText("Туры").assertExists()
            compose.onNodeWithText("Профиль").performClick()
            compose.onNodeWithText("Войдите в Tourricon").assertExists()
        }
    }

    @Test fun aLinkOpensItsTab() {
        open("https://tourricon.com/en/account").use {
            compose.onNodeWithText("Войдите в Tourricon").assertExists()
        }
    }
}
