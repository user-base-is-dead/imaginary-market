#include "core/market/Market.h"

#include <drogon/HttpClient.h>
#include <drogon/drogon.h>
#include <drogon/utils/Utilities.h>

#include "core/config/Settings.h"
#include "core/http/ApiError.h"

namespace core::market
{
namespace
{
constexpr double kTimeout = 10.0;
constexpr double kPhotoTimeout = 40.0;

drogon::Task<drogon::HttpResponsePtr> send(drogon::HttpRequestPtr request, double timeout)
{
    const auto &settings = config::settings();
    request->addHeader("x-internal-key", settings.internalKey);
    const auto client =
        drogon::HttpClient::newHttpClient(settings.marketUrl, trantor::EventLoop::getEventLoopOfCurrentThread());
    client->setUserAgent(request->getHeader("user-agent"));
    co_return co_await client->sendRequestCoro(request, timeout);
}

http::ApiError busy()
{
    return http::ApiError(drogon::k503ServiceUnavailable, "unavailable", "Server is busy, try again");
}
}

drogon::Task<drogon::HttpResponsePtr> ask(drogon::HttpRequestPtr request)
{
    co_return co_await send(std::move(request), kTimeout);
}

drogon::Task<bool> usernameFree(std::string username)
{
    auto request = drogon::HttpRequest::newHttpRequest();
    request->setPath("/internal/username");
    request->setParameter("name", username);
    drogon::HttpResponsePtr response;
    try
    {
        response = co_await send(request, kTimeout);
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Username check failed: " << error.what();
    }
    const auto body = response ? response->getJsonObject() : nullptr;
    if (!body || !(*body)["free"].isBool())
        throw busy();
    co_return (*body)["free"].asBool();
}

drogon::Task<Json::Value> keptHistory(int64_t walletId)
{
    auto request = drogon::HttpRequest::newHttpRequest();
    request->setPath("/internal/outside/" + std::to_string(walletId));
    try
    {
        const auto response = co_await send(request, kTimeout);
        const auto body = response->getStatusCode() == drogon::k200OK ? response->getJsonObject() : nullptr;
        if (body && body->isObject())
            co_return *body;
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Kept history not read: " << error.what();
    }
    co_return Json::Value();
}

drogon::Task<> keepHistory(int64_t walletId, std::string json)
{
    auto request = drogon::HttpRequest::newHttpRequest();
    request->setMethod(drogon::Put);
    request->setPath("/internal/outside/" + std::to_string(walletId));
    request->setContentTypeCode(drogon::CT_APPLICATION_JSON);
    request->setBody(std::move(json));
    try
    {
        co_await send(request, kTimeout);
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "History not kept: " << error.what();
    }
}

drogon::Task<StoredPhoto> savePhoto(int64_t userId, std::string bytes)
{
    auto request = drogon::HttpRequest::newHttpRequest();
    request->setMethod(drogon::Post);
    request->setPath("/internal/photo");
    request->setParameter("user", std::to_string(userId));
    request->setContentTypeCode(drogon::CT_APPLICATION_OCTET_STREAM);
    request->setBody(std::move(bytes));
    drogon::HttpResponsePtr response;
    try
    {
        response = co_await send(request, kPhotoTimeout);
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Photo not stored: " << error.what();
    }
    const auto body = response ? response->getJsonObject() : nullptr;
    if (!body || !body->isObject())
        throw http::ApiError(drogon::k503ServiceUnavailable, "photo_failed", "The photo could not be saved. Try again in a moment.");
    if (response->getStatusCode() != drogon::k200OK)
        throw http::ApiError(response->getStatusCode(), "invalid_photo", (*body)["error"].asString());
    co_return StoredPhoto{(*body)["url"].asString(), (*body)["bytes"].asInt64()};
}
}
