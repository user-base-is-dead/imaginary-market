#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

namespace features::users
{
struct User
{
    int64_t id;
    std::string username;
    std::string displayName;
    std::string bio;
    std::string photo;
};

struct Account
{
    User user;
    bool disabled;
    bool deleted;
};

class UserRepository
{
  public:
    drogon::Task<std::optional<Account>> findAccount(int64_t id);
    drogon::Task<std::optional<User>> findById(int64_t id);
    drogon::Task<std::optional<User>> findByUsername(std::string username);
    drogon::Task<bool> isStaff(int64_t id);
    drogon::Task<std::vector<User>> search(std::string query, int64_t excludeUserId, int limit);
    drogon::Task<int64_t> touchLastSeen(int64_t id);
    drogon::Task<std::optional<bool>> showsLastSeen(int64_t id);
    drogon::Task<> setShowLastSeen(int64_t id, bool show);
    drogon::Task<std::optional<int64_t>> lastSeenAt(int64_t id);
    drogon::Task<> setBio(int64_t id, std::string bio);
};

Json::Value toJson(const User &user);
}
