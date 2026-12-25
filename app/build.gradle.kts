import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

// Einzige Quelle der Version: appVersion in gradle.properties. Der Release prüft, dass der Git-Tag dazu passt.
val appVersion = property("appVersion") as String
val (major, minor, patch) = appVersion.split(".").map { it.toInt() }

android {
    namespace = "io.github.labushuya.schlummr"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.labushuya.schlummr"
        minSdk = 26
        targetSdk = 36
        versionName = appVersion
        versionCode = major * 10000 + minor * 100 + patch
    }

    buildFeatures {
        buildConfig = true
    }

    // github: holt Updates selbst aus den Releases. play: ohne Updater, falls die App einmal in den Store zieht.
    flavorDimensions += "vertrieb"
    productFlavors {
        create("github") {
            dimension = "vertrieb"
            isDefault = true
            val api = (findProperty("updateApi") as String?) ?: "https://api.github.com/repos/Labushuya/schlummr/releases/latest"
            buildConfigField("String", "UPDATE_API", "\"$api\"")
        }
        create("play") {
            dimension = "vertrieb"
        }
    }

    signingConfigs {
        create("release") {
            val store = System.getenv("KEYSTORE_FILE")
            if (store != null) {
                storeFile = file(store)
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEY_ALIAS")
                keyPassword = System.getenv("KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            // Die App ist klein und hat keine Bibliotheken; Klartext-Stacktraces sind mehr wert.
            isMinifyEnabled = false
            if (System.getenv("KEYSTORE_FILE") != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    // Sprache ist vorerst nur Deutsch.
    lint {
        disable += "SetJavaScriptEnabled"
        textReport = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    testImplementation(libs.junit)
    testImplementation(libs.json)
}
