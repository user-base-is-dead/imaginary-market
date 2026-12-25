#include "features/media/MediaController.h"

#include "core/auth/AuthFilter.h"
#include "core/database/Database.h"
#include "core/http/ApiError.h"
#include "core/http/RateLimit.h"
#include "core/id/Snowflake.h"
#include "core/market/Market.h"

namespace features::media
{
namespace
{
using core::http::ApiError;
using core::http::errorResponse;
using core::http::jsonResponse;

constexpr size_t kMaxPhotoSize = 5 * 1024 * 1024;
constexpr size_t kUploadsPerMinute = 12;
constexpr int64_t kStoragePerUser = 20 * 1024 * 1024;

bool isPhoto(std::string_view body)
{
    return (body.size() > 3 && body.substr(0, 3) == "\xFF\xD8\xFF") ||
           (body.size() > 8 && body.substr(0, 8) == std::string_view("\x89PNG\r\n\x1A\n", 8)) ||
           (body.size() > 12 && body.substr(0, 4) == "RIFF" && body.substr(8, 4) == "WEBP");
}
}

drogon::Task<drogon::HttpResponsePtr> MediaController::uploadPhoto(drogon::HttpRequestPtr request)
{
    try
    {
        core::auth::requireVoice(request);
        const auto userId = core::auth::currentUserId(request);
        core::http::takeTurn("media.upload", userId, kUploadsPerMinute);
        const auto body = request->body();
        if (body.empty() || body.size() > kMaxPhotoSize)
            throw ApiError(drogon::k400BadRequest, "invalid_photo", "Photo must be under 5 MB");
        if (!isPhoto(body))
            throw ApiError(drogon::k400BadRequest, "invalid_photo", "Photo must be JPG, PNG or WebP");

        const auto stored = co_await core::database::client()->execSqlCoro(
            "SELECT COALESCE(sum(size), 0)::bigint AS used FROM media WHERE owner_id = $1", userId);
        if (stored[0]["used"].as<int64_t>() >= kStoragePerUser)
            throw ApiError(drogon::k413RequestEntityTooLarge,
                           "storage_full",
                           "You have reached your photo storage limit. Delete some photos and try again.");

        const auto photo = co_await core::market::savePhoto(userId, std::string(body));
        const auto id = core::id::next();
        co_await core::database::client()->execSqlCoro(
            "INSERT INTO media (id, owner_id, storage_key, size) VALUES ($1, $2, $3, $4)", id, userId, photo.url, photo.size);

        Json::Value json;
        json["id"] = std::to_string(id);
        json["url"] = photo.url;
        co_return jsonResponse(json, drogon::k201Created);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}
}
