package com.imaginarymarket.app.data

import com.imaginarymarket.app.BuildConfig
import com.imaginarymarket.app.update.APP_PLATFORM
import com.imaginarymarket.app.update.APP_VERSION
import com.imaginarymarket.app.update.AppUpdate
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

private val JSON_TYPE = "application/json".toMediaType()

class ApiError(val status: Int, val code: String, message: String) : Exception(message)

class ApiClient(private val session: Session) {
    val http = OkHttpClient()

    suspend fun authorized(path: String, method: String = "GET", body: JSONObject? = null): JSONObject? =
        parseObject(fetch("/v1$path", method, body))

    suspend fun authorizedList(path: String): JSONArray {
        val text = fetch("/v1$path", "GET", null)
        return try {
            JSONArray(text ?: "[]")
        } catch (_: JSONException) {
            throw ApiError(0, "unknown", "Something went wrong")
        }
    }

    suspend fun upload(path: String, bytes: ByteArray, type: String): JSONObject? =
        parseObject(fetch("/v1$path", "POST", null, bytes.toRequestBody(type.toMediaType())))

    suspend fun market(path: String, method: String = "GET", body: JSONObject? = null): JSONObject? =
        parseObject(fetch("/api$path", method, body))

    private suspend fun fetch(
        path: String,
        method: String,
        body: JSONObject?,
        raw: RequestBody? = null,
    ): String? = withContext(Dispatchers.IO) {
        val payload = raw ?: body?.toString()?.toRequestBody(JSON_TYPE)
        val request = session.sign(
            Request.Builder()
                .url("${BuildConfig.SITE_URL}$path")
                .method(method, payload ?: if (method == "POST") ByteArray(0).toRequestBody() else null)
                .header("X-App-Platform", APP_PLATFORM)
                .header("X-App-Version", APP_VERSION),
        ).build()

        try {
            http.newCall(request).execute().use { response ->
                if (response.code == 426) AppUpdate.required = true
                if (response.code == 204) return@withContext null
                val text = response.body?.string()
                if (!response.isSuccessful) {
                    val error = errorOf(response.code, text)
                    if (error.status == 401) session.refused(request)
                    throw error
                }
                text
            }
        } catch (_: IOException) {
            throw ApiError(0, "network", "Cannot reach the server. Check your connection.")
        }
    }

    private fun errorOf(status: Int, text: String?): ApiError {
        val body = parseObject(text)
        val detail = body?.optJSONObject("error")
        val message = if (detail != null) detail.optString("message") else body?.optString("error").orEmpty()
        return ApiError(status, detail?.optString("code").orEmpty().ifEmpty { "unknown" }, message.ifEmpty { "Something went wrong" })
    }

    private fun parseObject(text: String?): JSONObject? {
        if (text.isNullOrBlank()) return null
        return try {
            JSONObject(text)
        } catch (_: JSONException) {
            null
        }
    }
}
