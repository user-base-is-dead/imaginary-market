#include "core/auth/Sessions.h"

#include <algorithm>
#include <chrono>
#include <mutex>
#include <optional>
#include <unordered_map>

#include <drogon/drogon.h>

#include "core/market/Market.h"

namespace core::auth
{
namespace
{
using Clock = std::chrono::steady_clock;

constexpr auto kCookie = "im_session";
constexpr auto kFresh = std::chrono::seconds(45);
constexpr auto kKept = std::chrono::minutes(10);
constexpr size_t kMaxKnown = 50000;

struct Known
{
    Session session;
    Clock::time_point at;
};

std::mutex mutex;
std::unordered_map<std::string, Known> known;
std::unordered_map<int64_t, Clock::time_point> ended;
Clock::time_point lastSweep;

void sweep(Clock::time_point now)
{
    if (now - lastSweep < kFresh)
        return;
    lastSweep = now;
    std::erase_if(known, [now](const auto &entry) { return now - entry.second.at > kKept; });
    std::erase_if(ended, [now](const auto &entry) { return now - entry.second > kKept; });
}

std::string keyOf(const Visitor &visitor)
{
    return visitor.token + '\n' + visitor.address + '\n' + visitor.userAgent;
}

bool contains(const std::vector<int64_t> &ids, int64_t id)
{
    return std::find(ids.begin(), ids.end(), id) != ids.end();
}
}

Visitor visitorOf(const drogon::HttpRequestPtr &request)
{
    Visitor visitor;
    visitor.token = request->getCookie(kCookie);
    for (const auto &[name, value] : request->cookies())
        visitor.cookies += (visitor.cookies.empty() ? "" : "; ") + name + "=" + value;
    visitor.userAgent = request->getHeader("user-agent");
    visitor.address = request->getHeader("x-forwarded-for");
    if (visitor.address.empty())
        visitor.address = request->peerAddr().toIp();
    visitor.timezone = request->getHeader("x-timezone");
    return visitor;
}

drogon::Task<Check> check(Visitor visitor)
{
    if (visitor.token.empty())
        co_return Check{Access::refused, {}};

    const auto key = keyOf(visitor);
    std::optional<Session> earlier;
    {
        std::lock_guard lock(mutex);
        const auto now = Clock::now();
        const auto it = known.find(key);
        if (it != known.end() && now - it->second.at < kFresh)
            co_return Check{Access::granted, it->second.session};
        if (it != known.end() && now - it->second.at < kKept)
            earlier = it->second.session;
        sweep(now);
    }

    auto request = drogon::HttpRequest::newHttpRequest();
    request->setPath("/internal/session");
    request->addHeader("cookie", visitor.cookies);
    request->addHeader("user-agent", visitor.userAgent);
    request->addHeader("x-forwarded-for", visitor.address);
    if (!visitor.timezone.empty())
        request->addHeader("x-timezone", visitor.timezone);

    drogon::HttpResponsePtr response;
    try
    {
        response = co_await market::ask(request);
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Session check failed: " << error.what();
    }

    if (response && response->getStatusCode() == drogon::k401Unauthorized)
    {
        std::lock_guard lock(mutex);
        known.erase(key);
        co_return Check{Access::refused, {}};
    }
    const auto body = response && response->getStatusCode() == drogon::k200OK ? response->getJsonObject() : nullptr;
    if (!body || !(*body)["userId"].isString() || !(*body)["deviceId"].isString())
        co_return earlier ? Check{Access::granted, *earlier} : Check{Access::unavailable, {}};

    const Session session{std::stoll((*body)["userId"].asString()), std::stoll((*body)["deviceId"].asString()),
                          (*body)["muted"].asBool()};
    std::lock_guard lock(mutex);
    if (ended.contains(session.deviceId))
        co_return Check{Access::refused, {}};
    if (known.size() < kMaxKnown || known.contains(key))
        known[key] = Known{session, Clock::now()};
    co_return Check{Access::granted, session};
}

void forgetDevices(const std::vector<int64_t> &deviceIds)
{
    std::lock_guard lock(mutex);
    for (const auto id : deviceIds)
        ended[id] = Clock::now();
    std::erase_if(known, [&deviceIds](const auto &entry) { return contains(deviceIds, entry.second.session.deviceId); });
}

void forgetUsers(const std::vector<int64_t> &userIds)
{
    std::lock_guard lock(mutex);
    std::erase_if(known, [&userIds](const auto &entry) { return contains(userIds, entry.second.session.userId); });
}
}
