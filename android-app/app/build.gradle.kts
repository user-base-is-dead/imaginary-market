import com.android.build.api.artifact.SingleArtifact
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

val siteUrl = providers.gradleProperty("imSiteUrl").getOrElse("http://localhost:5173").trimEnd('/')
val appVersionCode = providers.gradleProperty("imVersionCode").getOrElse("1").toInt()
val appVersionName = providers.gradleProperty("imVersionName").getOrElse("1.0")

val signingFile = rootProject.file("signing.properties")
val signingKey = if (signingFile.exists()) Properties().apply { signingFile.inputStream().use(::load) } else null
val releaseCertSha256 = providers.gradleProperty("imCertSha256").orNull
    ?: signingKey?.getProperty("certSha256")
    ?: ""

val firebaseFile = file("google-services.json")
val firebase: Map<String, String> = if (firebaseFile.exists()) {
    val root = groovy.json.JsonSlurper().parse(firebaseFile) as Map<*, *>
    val project = root["project_info"] as Map<*, *>
    val client = (root["client"] as List<*>).map { it as Map<*, *> }.first {
        val info = it["client_info"] as Map<*, *>
        (info["android_client_info"] as Map<*, *>)["package_name"] == "com.imaginarymarket.app"
    }
    mapOf(
        "FCM_APP_ID" to (client["client_info"] as Map<*, *>)["mobilesdk_app_id"].toString(),
        "FCM_API_KEY" to ((client["api_key"] as List<*>).first() as Map<*, *>)["current_key"].toString(),
        "FCM_PROJECT_ID" to project["project_id"].toString(),
        "FCM_SENDER_ID" to project["project_number"].toString(),
    )
} else {
    emptyMap()
}

android {
    namespace = "com.imaginarymarket.app"
    compileSdk {
        version = release(36) {
            minorApiLevel = 1
        }
    }

    defaultConfig {
        applicationId = "com.imaginarymarket.app"
        minSdk = 26
        targetSdk = 36
        versionCode = appVersionCode
        versionName = appVersionName
        buildConfigField("String", "SITE_URL", "\"$siteUrl\"")
        buildConfigField("String", "RELEASE_CERT_SHA256", "\"$releaseCertSha256\"")
        listOf("FCM_APP_ID", "FCM_API_KEY", "FCM_PROJECT_ID", "FCM_SENDER_ID").forEach { name ->
            buildConfigField("String", name, "\"${firebase[name].orEmpty()}\"")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    signingConfigs {
        signingKey?.let { key ->
            create("own") {
                storeFile = rootProject.file(key.getProperty("storeFile"))
                storePassword = key.getProperty("storePassword")
                keyAlias = key.getProperty("keyAlias")
                keyPassword = key.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("own")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        create("preview") {
            initWith(getByName("release"))
            signingConfig = signingConfigs.getByName("debug")
            matchingFallbacks += listOf("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
}

val webApp = "../../web-app"
val walletBundleDir = layout.buildDirectory.dir("generated/walletAssets")
val walletBundle by tasks.registering(Exec::class) {
    workingDir(webApp)
    inputs.files(
        fileTree("$webApp/src"),
        file("$webApp/android-wallet.html"),
        file("$webApp/vite.wallet.config.ts"),
        file("$webApp/vite.walletProto.js"),
        file("$webApp/vite.waves.js"),
        file("$webApp/package-lock.json"),
    )
    outputs.dir(walletBundleDir)
    commandLine("node", "node_modules/vite/bin/vite.js", "build", "--config", "vite.wallet.config.ts", "--logLevel", "error", "--outDir", walletBundleDir.get().dir("wallet").asFile, "--emptyOutDir")
}
android.sourceSets["main"].assets.srcDir(walletBundleDir.get().asFile)
tasks.named("preBuild").configure { dependsOn(walletBundle) }

androidComponents.onVariants { variant ->
    tasks.register<Copy>("apk" + variant.name.replaceFirstChar { it.uppercase() }) {
        from(variant.artifacts.get(SingleArtifact.APK)) { include("*.apk") }
        into(rootProject.layout.projectDirectory.dir("out"))
        rename { "ImaginaryMarket-$appVersionName.apk" }
    }
}

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.material3)
    implementation(libs.activity.compose)
    implementation(libs.lifecycle.viewmodel.compose)
    implementation(libs.lifecycle.runtime.compose)
    implementation(libs.webkit)
    implementation(libs.okhttp)
    implementation(libs.coroutines.android)
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.messaging)
    debugImplementation(libs.compose.tooling)
}
