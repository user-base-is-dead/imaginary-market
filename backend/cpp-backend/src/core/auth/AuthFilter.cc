#include "core/auth/AuthFilter.h"

#include "core/auth/Sessions.h"
#include "core/config/Settings.h"
#include "core/http/ApiError.h"
#include "core/security/Security.h"

namespace core::auth
{
drogon::Task<drogon::HttpResponsePtr> AuthFilter::doFilter(const drogon::HttpRequestPtr &request)
{
    const auto result = co_await check(visitorOf(request));
    if (result.access == Access::refused)
        co_return http::errorResponse(http::ApiError(drogon::k401Unauthorized, "unauthorized", "Sign in to continue"));
    if (result.access == Access::unavailable)
        co_return http::errorResponse(
            http::ApiError(drogon::k503ServiceUnavailable, "unavailable", "Server is busy, try again"));
    request->attributes()->insert("userId", result.session.userId);
    request->attributes()->insert("deviceId", result.session.deviceId);
    request->attributes()->insert("muted", result.session.muted);
    co_return {};
}

void InternalFilter::doFilter(const drogon::HttpRequestPtr &request,
                              drogon::FilterCallback &&reject,
                              drogon::FilterChainCallback &&next)
{
    if (security::sameSecret(request->getHeader("x-internal-key"), config::settings().internalKey))
        next();
    else
        reject(http::errorResponse(http::ApiError(drogon::k404NotFound, "not_found", "Not found")));
}

int64_t currentUserId(const drogon::HttpRequestPtr &request)
{
    return request->attributes()->get<int64_t>("userId");
}

int64_t currentDeviceId(const drogon::HttpRequestPtr &request)
{
    return request->attributes()->get<int64_t>("deviceId");
}

bool isMuted(const drogon::HttpRequestPtr &request)
{
    return request->attributes()->get<bool>("muted");
}

void requireVoice(const drogon::HttpRequestPtr &request)
{
    if (isMuted(request))
        throw http::ApiError(drogon::k403Forbidden,
                             "muted",
                             "An admin has turned off chat for your account. You can still write in your order chats and to Support.");
}
}
