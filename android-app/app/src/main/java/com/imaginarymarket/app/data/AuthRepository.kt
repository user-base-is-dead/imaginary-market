package com.imaginarymarket.app.data

import org.json.JSONObject

data class User(
    val id: String,
    val username: String,
    val displayName: String,
    val bio: String,
    val photo: String,
    val muted: Boolean,
) {
    val name: String get() = displayName.ifEmpty { username }
}

class AuthRepository(
    private val api: ApiClient,
    private val session: Session,
) {
    val hasSession: Boolean get() = session.active

    suspend fun currentUser(): User = requireData(api.authorized("/users/me")).toUser()

    suspend fun savePushToken(token: String): Boolean =
        api.authorized("/devices/me/push", "PUT", JSONObject().put("token", token))?.optBoolean("enabled", false) ?: false

    suspend fun logout(everywhere: Boolean) {
        if (everywhere) {
            api.market("/security/sign-out", "POST", JSONObject().put("scope", "all"))
        } else {
            try {
                api.market("/auth/logout", "POST")
            } catch (_: ApiError) {
            }
        }
        session.clear()
    }

    suspend fun saveBio(bio: String): User =
        requireData(api.authorized("/users/me", "PATCH", JSONObject().put("bio", bio))).toUser()

    suspend fun privacy(): Boolean =
        api.authorized("/users/me/privacy")?.optBoolean("showLastSeen", true) ?: true

    suspend fun setPrivacy(show: Boolean): Boolean =
        requireData(api.authorized("/users/me/privacy", "PATCH", JSONObject().put("showLastSeen", show))).optBoolean("showLastSeen", show)

    private fun requireData(data: JSONObject?): JSONObject =
        data ?: throw ApiError(0, "unknown", "Something went wrong")

    private fun JSONObject.toUser() = User(
        id = getString("id"),
        username = getString("username"),
        displayName = getString("displayName"),
        bio = optString("bio"),
        photo = optString("photo"),
        muted = optBoolean("muted"),
    )
}
