plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val buildNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
val appVersion = System.getenv("APP_VERSION") ?: "1.0"

android {
    namespace = "app.vesti"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.vesti"
        minSdk = 26
        targetSdk = 35
        versionCode = buildNumber
        versionName = "$appVersion.$buildNumber"
    }

    // Fixed key in the repo, so every CI build updates the installed app in place.
    signingConfigs {
        create("vesti") {
            storeFile = file("vesti.jks")
            storePassword = "vesti-sideload"
            keyAlias = "vesti"
            keyPassword = "vesti-sideload"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("vesti")
        }
        debug {
            signingConfig = signingConfigs.getByName("vesti")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2024.12.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.core:core-ktx:1.15.0")

    implementation("androidx.media3:media3-common:1.5.1")
    implementation("androidx.media3:media3-session:1.5.1")
    implementation("androidx.media3:media3-exoplayer:1.5.1")
    implementation("com.google.guava:guava:33.3.1-android")

    implementation("androidx.car.app:app:1.4.0")

    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-guava:1.9.0")
    implementation("org.jsoup:jsoup:1.18.3")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
}
