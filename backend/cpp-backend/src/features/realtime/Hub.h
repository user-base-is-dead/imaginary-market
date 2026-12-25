#pragma once

#include <cstdint>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

#include <drogon/WebSocketConnection.h>
#include <json/value.h>

namespace features::realtime
{
const auto kSignedOut = static_cast<drogon::CloseCode>(4001);

class Hub
{
  public:
    bool add(int64_t userId, int64_t deviceId, const drogon::WebSocketConnectionPtr &connection, bool visible);
    bool remove(int64_t userId, const drogon::WebSocketConnectionPtr &connection, bool visible);
    bool isOnline(int64_t userId) const;
    void send(int64_t userId, const std::string &event, const Json::Value &data) const;
    void broadcast(const std::string &event, const Json::Value &data) const;
    void signOut(const std::vector<int64_t> &deviceIds) const;

  private:
    mutable std::mutex mutex_;
    std::unordered_map<int64_t, std::unordered_map<drogon::WebSocketConnectionPtr, int64_t>> connections_;
    std::unordered_map<int64_t, int> visibleCounts_;
};

Hub &hub();
}
