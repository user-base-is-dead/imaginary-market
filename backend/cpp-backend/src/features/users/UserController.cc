#include "features/users/UserController.h"

#include "core/auth/AuthFilter.h"
#include "core/http/ApiError.h"
#include "core/text/Text.h"
#include "features/chats/ChatService.h"
#include "features/realtime/Presence.h"

namespace features::users
{
using core::auth::currentUserId;
using core::http::ApiError;
using core::http::errorResponse;
using core::http::jsonResponse;
using core::http::requireJson;
using core::http::stringField;

namespace
{
constexpr size_t kMaxBio = 140;

ApiError notFound()
{
    return ApiError(drogon::k404NotFound, "user_not_found", "User not found");
}
}

drogon::Task<drogon::HttpResponsePtr> UserController::search(drogon::HttpRequestPtr request)
{
    const auto query = request->getParameter("q");
    Json::Value body(Json::arrayValue);
    if (query.size() < 2 || query.size() > 32)
        co_return jsonResponse(body);

    const auto users = co_await users_.search(query, currentUserId(request), 20);
    for (const auto &user : users)
        body.append(toJson(user));
    co_return jsonResponse(body);
}

drogon::Task<drogon::HttpResponsePtr> UserController::me(drogon::HttpRequestPtr request)
{
    const auto user = co_await users_.findById(currentUserId(request));
    if (!user)
        co_return errorResponse(notFound());
    auto body = toJson(*user);
    body["muted"] = core::auth::isMuted(request);
    body["staff"] = co_await users_.isStaff(user->id);
    co_return jsonResponse(body);
}

drogon::Task<drogon::HttpResponsePtr> UserController::updateProfile(drogon::HttpRequestPtr request)
{
    try
    {
        core::auth::requireVoice(request);
        const auto userId = currentUserId(request);
        const auto bio = core::text::trim(stringField(requireJson(request), "bio"));
        if (core::text::characterCount(bio) > kMaxBio)
            throw ApiError(drogon::k400BadRequest, "invalid_bio", "Bio can be at most 140 characters");
        co_await users_.setBio(userId, bio);
        const auto user = co_await users_.findById(userId);
        if (!user)
            throw notFound();
        co_await chats::notifyPeersChanged(userId);
        co_return jsonResponse(toJson(*user));
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> UserController::privacy(drogon::HttpRequestPtr request)
{
    Json::Value body;
    body["showLastSeen"] = (co_await users_.showsLastSeen(currentUserId(request))).value_or(true);
    co_return jsonResponse(body);
}

drogon::Task<drogon::HttpResponsePtr> UserController::setPrivacy(drogon::HttpRequestPtr request)
{
    try
    {
        const auto &body = requireJson(request);
        if (!body["showLastSeen"].isBool())
            throw ApiError(drogon::k400BadRequest, "invalid_value", "showLastSeen must be true or false");
        const bool show = body["showLastSeen"].asBool();
        const auto userId = currentUserId(request);
        co_await users_.setShowLastSeen(userId, show);
        co_await realtime::announceVisibility(userId, show);
        Json::Value reply;
        reply["showLastSeen"] = show;
        co_return jsonResponse(reply);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}
}
