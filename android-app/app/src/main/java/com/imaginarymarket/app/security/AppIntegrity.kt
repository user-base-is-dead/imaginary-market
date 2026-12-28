package com.imaginarymarket.app.security

import android.app.Activity
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Debug
import com.imaginarymarket.app.BuildConfig
import java.io.File
import java.security.MessageDigest

/**
 * Runtime integrity checks for release builds:
 * - verifies package name and signing certificate SHA-256 (when configured)
 * - rejects debuggable builds, attached debuggers, and common hooking/root artifacts
 */
object AppIntegrity {
    private const val EXPECTED_PKG = "com.imaginarymarket.app"

    fun isClean(context: Context): Boolean {
        if (BuildConfig.DEBUG || BuildConfig.BUILD_TYPE != "release") return true
        if (context.packageName != EXPECTED_PKG) return false
        if ((context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) return false
        if (Debug.isDebuggerConnected() || Debug.waitingForDebugger()) return false
        if (!verifySigningCert(context)) return false
        if (hasTamperArtifacts()) return false
        return true
    }

    fun verifyOrExit(activity: Activity): Boolean {
        if (isClean(activity)) return true
        activity.finishAffinity()
        return false
    }

    private fun verifySigningCert(context: Context): Boolean {
        val expected = BuildConfig.RELEASE_CERT_SHA256.trim().lowercase().replace(":", "")
        if (expected.isEmpty()) return true
        val hashes = signingCertSha256(context)
        return hashes.any { it == expected }
    }

    @Suppress("DEPRECATION")
    private fun signingCertSha256(context: Context): List<String> {
        val pm = context.packageManager
        val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val info = pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            val signingInfo = info.signingInfo ?: return emptyList()
            if (signingInfo.hasMultipleSigners()) signingInfo.apkContentsSigners else signingInfo.signingCertificateHistory
        } else {
            pm.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES).signatures
        } ?: return emptyList()

        val md = MessageDigest.getInstance("SHA-256")
        return signatures.map { sig ->
            md.digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
        }
    }

    private fun hasTamperArtifacts(): Boolean {
        val suPaths = arrayOf(
            "/system/bin/su",
            "/system/xbin/su",
            "/sbin/su",
            "/system/app/Superuser.apk",
            "/data/local/xbin/su",
            "/data/local/bin/su",
        )
        if (suPaths.any { File(it).exists() }) return true
        return try {
            val maps = File("/proc/self/maps").readText()
            val markers = arrayOf("frida", "xposed", "lsposed", "libsubstrate")
            markers.any { maps.contains(it, ignoreCase = true) }
        } catch (_: Throwable) {
            false
        }
    }
}
