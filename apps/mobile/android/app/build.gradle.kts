plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Identité de l'église, fournie par scripts/build-church-app.sh (variables d'environnement).
// Valeurs par défaut = build de développement uniquement.
val churchAppId = System.getenv("CHURCH_APP_ID") ?: "online.jcmultimedia.jc_church_app"
val churchAppName = System.getenv("CHURCH_APP_NAME") ?: "JC Église (dev)"
val keystorePath: String? = System.getenv("CHURCH_KEYSTORE_PATH")
// Architectures embarquées (défaut : téléphones ARM 32 + 64 bits). Évite les bibliothèques parasites d'architectures exclues.
val abiFilterList = (System.getenv("CHURCH_ABI_FILTERS") ?: "armeabi-v7a,arm64-v8a").split(",").map { it.trim() }.filter { it.isNotEmpty() }

android {
    namespace = "online.jcmultimedia.jc_church_app"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    buildFeatures {
        resValues = true   // nom affiché de l'app défini par église (resValue app_name)
    }

    packaging {
        jniLibs {
            // Retire toute bibliothèque native d'une architecture non retenue (ex. libdartjni.so x86_64 parasite).
            val all = listOf("armeabi-v7a", "arm64-v8a", "x86_64", "x86")
            excludes += all.filter { it !in abiFilterList }.map { "lib/$it/**" }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = churchAppId
        resValue("string", "app_name", churchAppName)
        // Firebase (notifications) : valeurs publiques tirées de churches/<slug>/google-services.json par le script de fabrication.
        // Sans elles, l'application est fabriquée sans notifications sur le téléphone.
        val firebase = mapOf("google_app_id" to "CHURCH_FIREBASE_APP_ID", "gcm_defaultSenderId" to "CHURCH_FIREBASE_SENDER_ID",
            "google_api_key" to "CHURCH_FIREBASE_API_KEY", "project_id" to "CHURCH_FIREBASE_PROJECT_ID")
        if (firebase.values.all { !System.getenv(it).isNullOrBlank() }) firebase.forEach { (name, env) -> resValue("string", name, System.getenv(env)!!) }
        ndk { abiFilters.addAll(abiFilterList) }
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (keystorePath != null) {
            create("church") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("CHURCH_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("CHURCH_KEY_ALIAS")
                keyPassword = System.getenv("CHURCH_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            // Sans clé fournie : signature de DEBUG, utilisable pour des essais seulement (jamais distribuer).
            signingConfig = if (keystorePath != null) signingConfigs.getByName("church") else signingConfigs.getByName("debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
