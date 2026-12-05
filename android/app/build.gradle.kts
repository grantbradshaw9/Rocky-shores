plugins {
    id("com.android.application")
}

// CI passes the run number in; a local build is 1.
val vCode = (System.getenv("VERSION_CODE") ?: "").toIntOrNull() ?: 1
val vName = System.getenv("VERSION_NAME")?.takeIf { it.isNotBlank() } ?: "1.0-dev"

android {
    namespace = "com.rockyshores.gullhaven"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.rockyshores.gullhaven"
        minSdk = 26
        targetSdk = 35
        versionCode = vCode
        versionName = vName
    }

    signingConfigs {
        create("release") {
            // A private key from the repo's secrets if one is set up; otherwise the shared key in this folder,
            // so that every build installs over the last one and the save survives.
            val ks = System.getenv("GH_KEYSTORE")
            if (!ks.isNullOrBlank() && file(ks).exists()) {
                storeFile = file(ks)
                storePassword = System.getenv("GH_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("GH_KEY_ALIAS")
                keyPassword = System.getenv("GH_KEY_PASSWORD")
            } else {
                storeFile = file("gullhaven-shared.keystore")
                storePassword = "gullhaven"
                keyAlias = "gullhaven"
                keyPassword = "gullhaven"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.core:core:1.13.1")
}
