#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include <drogon/HttpRequest.h>
#include <drogon/utils/coroutine.h>

namespace core::auth
{
struct Session
{
    int64_t userId = 0;
    int64_t deviceId = 0;
    bool muted = false;
};

struct Visitor
{
    std::string token;
    std::string cookies;
    std::string userAgent;
    std::string address;
    std::string timezone;
};

enum class Access
{
    granted,
    refused,
    unavailable
};

struct Check
{
    Access access;
    Session session;
};

Visitor visitorOf(const drogon::HttpRequestPtr &request);
drogon::Task<Check> check(Visitor visitor);
void forgetDevices(const std::vector<int64_t> &deviceIds);
void forgetUsers(const std::vector<int64_t> &userIds);
}
