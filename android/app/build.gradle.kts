import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
    alias(libs.plugins.roborazzi)
}

// The public addresses and keys of the backend are written once, next to the
// iPhone app (ios/Config/Base.xcconfig). None of them is a secret: the site's
// pages carry the same ones.
val shared = Properties().apply {
    rootProject.file("../ios/Config/Base.xcconfig").readLines()
        .filter { "=" in it && !it.startsWith("//") }
        .forEach { line -> setProperty(line.substringBefore("=").trim(), line.substringAfter("=").trim()) }
}

fun shared(name: String): String =
    shared.getProperty(name) ?: error("$name is not in ios/Config/Base.xcconfig")

fun env(name: String): String? = System.getenv(name)?.takeIf { it.isNotBlank() }

android {
    namespace = "com.tourricon.app"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "com.tourricon.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"
        manifestPlaceholders["appName"] = "Tourricon"
        buildConfigField("String", "SUPABASE_URL", "\"https://${shared("SUPABASE_HOST")}\"")
        buildConfigField("String", "SUPABASE_KEY", "\"${shared("SUPABASE_PUBLISHABLE_KEY")}\"")
        buildConfigField("String", "GOOGLE_CLIENT_ID", "\"${shared("GOOGLE_CLIENT_ID")}\"")
    }

    // Keys come from the environment only, never from the repository
    // (docs/android-app.md, «Подпись»).
    signingConfigs {
        env("TOURRICON_UPLOAD_KEYSTORE")?.let { path ->
            create("owner") {
                // Lets the key be replaced one day without a new installation.
                enableV3Signing = true
                storeFile = file(path)
                storePassword = env("TOURRICON_UPLOAD_STORE_PASSWORD")
                keyAlias = env("TOURRICON_UPLOAD_KEY_ALIAS") ?: "upload"
                keyPassword = env("TOURRICON_UPLOAD_KEY_PASSWORD") ?: storePassword
            }
        }
        env("TOURRICON_PREVIEW_KEYSTORE")?.let { path ->
            create("trial") {
                storeFile = file(path)
                storePassword = env("TOURRICON_PREVIEW_STORE_PASSWORD")
                keyAlias = env("TOURRICON_PREVIEW_KEY_ALIAS") ?: "trial"
                keyPassword = env("TOURRICON_PREVIEW_KEY_PASSWORD") ?: storePassword
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".preview"
            manifestPlaceholders["appName"] = "Tourricon тест"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("owner")
        }
        // What the owner tries on a phone: built like the release, installed
        // next to it under its own name.
        create("preview") {
            initWith(getByName("release"))
            applicationIdSuffix = ".preview"
            manifestPlaceholders["appName"] = "Tourricon тест"
            signingConfig = signingConfigs.findByName("trial") ?: signingConfigs.getByName("debug")
            matchingFallbacks += "release"
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    // The phone's settings offer the app's three languages.
    // The libraries' words in other languages stay out of the file.
    androidResources {
        generateLocaleConfig = true
        localeFilters += listOf("en", "ru", "ky")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions.unitTests {
        isIncludeAndroidResources = true
        all {
            it.maxParallelForks = 2
            it.maxHeapSize = "2g"
            it.systemProperty("robolectric.pixelCopyRenderMode", "hardware")
        }
    }

    lint {
        abortOnError = true
        warningsAsErrors = false
        // Kyrgyz and Russian words come from the iPhone app's tables, all of
        // them at once (scripts/android-strings.mjs).
        disable += setOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion")
    }
}

ksp { arg("room.schemaLocation", "$projectDir/schemas") }

roborazzi { outputDir = layout.buildDirectory.dir("screenshots") }

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.core)
    implementation(libs.androidx.lifecycle.compose)
    implementation(libs.androidx.lifecycle.navigation3)
    implementation(libs.androidx.lifecycle.viewmodel)
    implementation(libs.androidx.navigation3.runtime)
    implementation(libs.androidx.navigation3.ui)
    implementation(libs.androidx.room.ktx)
    implementation(libs.androidx.splash)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.work)
    implementation(libs.coil.compose)
    implementation(libs.coil.okhttp)
    implementation(libs.compose.icons)
    implementation(libs.compose.material3)
    implementation(libs.compose.navigation.suite)
    implementation(libs.compose.ui)
    implementation(libs.coroutines.android)
    implementation(libs.okhttp)
    implementation(libs.serialization.json)
    implementation(libs.zxing)
    ksp(libs.androidx.room.compiler)

    debugImplementation(libs.compose.ui.test.manifest)
    debugImplementation(libs.compose.ui.tooling)

    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test)
    testImplementation(libs.coroutines.test)
    testImplementation(libs.junit)
    testImplementation(libs.mockwebserver)
    testImplementation(libs.robolectric)
    testImplementation(libs.roborazzi)
    testImplementation(libs.roborazzi.compose)
}
