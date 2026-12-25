#include "features/realtime/RealtimeController.h"

#include "core/app/AppVersions.h"

#include <chrono>
#include <memory>

#include <drogon/drogon.h>
#include <json/reader.h>

#include "core/auth/Sessions.h"
#include "features/chats/ChatRepository.h"
#include "features/realtime/Hub.h"
#include "features/realtime/Presence.h"
#include "features/rooms/RoomRepository.h"
#include "features/users/UserRepository.h"

namespace features::realtime
{
namespace
{
constexpr auto kAuthTimeout = 10.0;
constexpr auto kPingInterval = std::chrono::seconds(20);
const auto kUpdateRequired = static_cast<drogon::CloseCode>(4426);

const auto kBusy = static_cast<drogon::CloseCode>(1013);

struct Session
{
    core::auth::Visitor visitor;
    int64_t userId = 0;
    bool visible = true;
    bool checking = false;
};

drogon::Task<> authorize(std::weak_ptr<drogon::WebSocketConnection> weak, core::auth::Visitor visitor, bool visible)
{
    const auto result = co_await core::auth::check(std::move(visitor));

    const auto connection = weak.lock();
    if (!connection)
        co_return;
    if (result.access != core::auth::Access::granted)
    {
        const bool refused = result.access == core::auth::Access::refused;
        connection->shutdown(refused ? kSignedOut : kBusy, refused ? "Signed out" : "Try again");
        co_return;
    }

    const auto userId = result.session.userId;
    const auto session = connection->getContext<Session>();
    session->userId = userId;
    session->visible = visible;
    const bool cameOnline = hub().add(userId, result.session.deviceId, connection, visible);
    if (!connection->connected())
    {
        hub().remove(userId, connection, visible);
        co_return;
    }
    connection->send(R"({"event":"ready","data":{}})");
    if (cameOnline)
        co_await announcePresence(userId, true);
}

drogon::Task<> relayTyping(int64_t userId, int64_t chatId, bool active)
{
    try
    {
        rooms::RoomRepository rooms;
        if (const auto room = co_await rooms.access(chatId, userId))
        {
            if (room->status != "active" || room->kind != "group" || !room->canInChannel("viewChannel"))
                co_return;
            const auto user = co_await users::UserRepository().findById(userId);
            Json::Value data;
            data["chatId"] = std::to_string(chatId);
            data["userId"] = std::to_string(userId);
            data["active"] = active;
            data["name"] = user ? user->displayName : "";
            if (room->roomId != chatId)
                data["roomId"] = std::to_string(room->roomId);
            const auto ids = co_await rooms.viewerIds(room->roomId, chatId);
            for (const auto id : ids)
                if (id != userId)
                    hub().send(id, "typing", data);
            co_return;
        }

        const auto member = co_await chats::ChatRepository().membership(chatId, userId);
        if (!member || member->status != "active")
            co_return;

        Json::Value data;
        data["chatId"] = std::to_string(chatId);
        data["userId"] = std::to_string(userId);
        data["active"] = active;
        hub().send(member->peerId, "typing", data);
    }
    catch (const std::exception &error)
    {
        LOG_ERROR << "typing relay failed: " << error.what();
    }
}

bool parse(const std::string &text, Json::Value &out)
{
    Json::CharReaderBuilder builder;
    std::string errors;
    std::unique_ptr<Json::CharReader> reader(builder.newCharReader());
    return reader->parse(text.data(), text.data() + text.size(), &out, &errors) && out.isObject();
}

int64_t toId(const Json::Value &value)
{
    if (!value.isString())
        return 0;
    try
    {
        return std::stoll(value.asString());
    }
    catch (...)
    {
        return 0;
    }
}
}

void RealtimeController::handleNewConnection(const drogon::HttpRequestPtr &request,
                                             const drogon::WebSocketConnectionPtr &connection)
{
    auto session = std::make_shared<Session>();
    session->visitor = core::auth::visitorOf(request);
    connection->setContext(session);
    connection->setPingMessage("", kPingInterval);

    std::weak_ptr<drogon::WebSocketConnection> weak = connection;
    drogon::app().getLoop()->runAfter(kAuthTimeout, [weak] {
        const auto connection = weak.lock();
        if (connection && connection->getContext<Session>()->userId == 0)
            connection->shutdown(kBusy, "No answer in time");
    });
}

void RealtimeController::handleNewMessage(const drogon::WebSocketConnectionPtr &connection,
                                          std::string &&message,
                                          const drogon::WebSocketMessageType &type)
{
    if (type != drogon::WebSocketMessageType::Text)
        return;

    Json::Value json;
    if (!parse(message, json))
        return;

    const auto event = json["event"].asString();
    const auto &data = json["data"];
    const auto session = connection->getContext<Session>();

    if (session->userId == 0)
    {
        if (event != "auth")
            return;
        if (!core::app::allowed(data["platform"].asString(), data["version"].asString()))
        {
            connection->shutdown(kUpdateRequired, "update_required");
            return;
        }
        if (session->checking)
            return;
        session->checking = true;
        std::weak_ptr<drogon::WebSocketConnection> weak = connection;
        const auto visitor = session->visitor;
        const bool visible = !data["background"].asBool();
        drogon::async_run([weak, visitor, visible] { return authorize(weak, visitor, visible); });
        return;
    }

    if (event == "typing")
    {
        const auto chatId = toId(data["chatId"]);
        if (chatId == 0)
            return;
        const auto userId = session->userId;
        const bool active = data["active"].asBool();
        drogon::async_run([userId, chatId, active] { return relayTyping(userId, chatId, active); });
    }
}

void RealtimeController::handleConnectionClosed(const drogon::WebSocketConnectionPtr &connection)
{
    const auto session = connection->getContext<Session>();
    if (!session || session->userId == 0)
        return;
    if (hub().remove(session->userId, connection, session->visible))
    {
        const auto userId = session->userId;
        drogon::async_run([userId] { return announcePresence(userId, false); });
    }
}
}
