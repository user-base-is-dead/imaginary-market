#include "features/realtime/Hub.h"

#include <algorithm>

#include <json/writer.h>

#include "features/push/PushSender.h"

namespace features::realtime
{
namespace
{
std::string envelope(const std::string &event, const Json::Value &data)
{
    Json::Value body;
    body["event"] = event;
    body["data"] = data;
    Json::StreamWriterBuilder builder;
    builder["indentation"] = "";
    return Json::writeString(builder, body);
}
}

bool Hub::add(int64_t userId, int64_t deviceId, const drogon::WebSocketConnectionPtr &connection, bool visible)
{
    std::lock_guard lock(mutex_);
    connections_[userId][connection] = deviceId;
    if (!visible)
        return false;
    return ++visibleCounts_[userId] == 1;
}

bool Hub::remove(int64_t userId, const drogon::WebSocketConnectionPtr &connection, bool visible)
{
    std::lock_guard lock(mutex_);
    const auto it = connections_.find(userId);
    if (it == connections_.end() || it->second.erase(connection) == 0)
        return false;
    if (it->second.empty())
        connections_.erase(it);
    if (!visible)
        return false;
    const auto count = visibleCounts_.find(userId);
    if (count == visibleCounts_.end() || --count->second > 0)
        return false;
    visibleCounts_.erase(count);
    return true;
}

bool Hub::isOnline(int64_t userId) const
{
    std::lock_guard lock(mutex_);
    return visibleCounts_.contains(userId);
}

void Hub::send(int64_t userId, const std::string &event, const Json::Value &data) const
{
    if (event == "message.new" && data["senderId"].asString() != std::to_string(userId) && !isOnline(userId))
        push::notifyNew(userId, data.get("roomId", data["chatId"]).asString());

    std::vector<drogon::WebSocketConnectionPtr> targets;
    {
        std::lock_guard lock(mutex_);
        const auto it = connections_.find(userId);
        if (it == connections_.end())
            return;
        for (const auto &[connection, deviceId] : it->second)
            targets.push_back(connection);
    }

    const auto payload = envelope(event, data);
    for (const auto &connection : targets)
        connection->send(payload);
}

void Hub::broadcast(const std::string &event, const Json::Value &data) const
{
    std::vector<drogon::WebSocketConnectionPtr> targets;
    {
        std::lock_guard lock(mutex_);
        for (const auto &[userId, open] : connections_)
            for (const auto &[connection, deviceId] : open)
                targets.push_back(connection);
    }
    if (targets.empty())
        return;

    const auto payload = envelope(event, data);
    for (const auto &connection : targets)
        connection->send(payload);
}

void Hub::signOut(const std::vector<int64_t> &deviceIds) const
{
    std::vector<drogon::WebSocketConnectionPtr> targets;
    {
        std::lock_guard lock(mutex_);
        for (const auto &[userId, open] : connections_)
            for (const auto &[connection, deviceId] : open)
                if (std::find(deviceIds.begin(), deviceIds.end(), deviceId) != deviceIds.end())
                    targets.push_back(connection);
    }
    for (const auto &connection : targets)
        connection->shutdown(kSignedOut, "Signed out");
}

Hub &hub()
{
    static Hub instance;
    return instance;
}
}
