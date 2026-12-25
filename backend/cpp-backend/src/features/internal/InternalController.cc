#include "features/internal/InternalController.h"

#include "core/auth/Sessions.h"
#include "core/http/ApiError.h"
#include "core/http/Params.h"
#include "features/chats/ChatService.h"
#include "features/realtime/Hub.h"

namespace features::internal
{
using core::http::ApiError;
using core::http::errorResponse;
using core::http::jsonResponse;
using core::http::parseId;
using core::http::requireJson;
using core::http::stringField;

namespace
{
drogon::HttpResponsePtr done()
{
    return drogon::HttpResponse::newHttpResponse(drogon::k204NoContent, drogon::CT_NONE);
}

std::vector<int64_t> idList(const Json::Value &value, const char *name)
{
    std::vector<int64_t> ids;
    if (!value.isArray())
        return ids;
    for (const auto &item : value)
        ids.push_back(parseId(item.isString() ? item.asString() : std::string(), name));
    return ids;
}
}

drogon::Task<drogon::HttpResponsePtr> InternalController::sessionsEnded(drogon::HttpRequestPtr request)
{
    try
    {
        const auto devices = idList(requireJson(request)["devices"], "devices");
        core::auth::forgetDevices(devices);
        realtime::hub().signOut(devices);
        co_return done();
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> InternalController::usersChanged(drogon::HttpRequestPtr request)
{
    try
    {
        const auto users = idList(requireJson(request)["users"], "users");
        core::auth::forgetUsers(users);
        for (const auto id : users)
        {
            realtime::hub().send(id, "me.changed", Json::Value(Json::objectValue));
            co_await chats::notifyPeersChanged(id);
        }
        co_return done();
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> InternalController::events(drogon::HttpRequestPtr request)
{
    try
    {
        const auto &body = requireJson(request);
        for (const auto &item : body["events"])
        {
            const auto &data = item["data"];
            for (const auto id : idList(item["to"], "to"))
                realtime::hub().send(id, item["event"].asString(), data.isObject() ? data : Json::Value(Json::objectValue));
        }
        co_return done();
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> InternalController::openOrder(drogon::HttpRequestPtr request)
{
    try
    {
        const auto &body = requireJson(request);
        rooms::OrderChat order{stringField(body, "itemId"),
                               stringField(body, "title"),
                               stringField(body, "about"),
                               idList(body["members"], "members")};
        Json::Value json;
        json["chatId"] = std::to_string(co_await rooms_.openOrder(std::move(order)));
        co_return jsonResponse(json);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> InternalController::roomChanged(drogon::HttpRequestPtr, std::string chatId)
{
    try
    {
        co_await rooms::notifyRoomChanged(parseId(chatId, "chatId"));
        co_return done();
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> InternalController::post(drogon::HttpRequestPtr request, std::string chatId)
{
    try
    {
        const auto &body = requireJson(request);
        const auto sender = body["sender"].isString() ? parseId(body["sender"].asString(), "sender") : messages::kTeam;
        const auto message = co_await rooms_.post(parseId(chatId, "chatId"), sender, stringField(body, "ciphertext"));
        co_return jsonResponse(messages::toJson(message), drogon::k201Created);
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}

drogon::Task<drogon::HttpResponsePtr> InternalController::takeOut(drogon::HttpRequestPtr,
                                                                  std::string chatId,
                                                                  std::string messageId)
{
    try
    {
        co_await rooms_.takeOut(parseId(chatId, "chatId"), parseId(messageId, "messageId"));
        co_return done();
    }
    catch (const ApiError &error)
    {
        co_return errorResponse(error);
    }
}
}
