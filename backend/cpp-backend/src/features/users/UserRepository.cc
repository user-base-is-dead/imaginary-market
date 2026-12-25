#include "features/users/UserRepository.h"

#include "core/database/Database.h"

namespace features::users
{
namespace
{
const char *const kUserColumns = "id, username, display_name, bio, photo";

User toUser(const drogon::orm::Row &row)
{
    return User{row["id"].as<int64_t>(),
                row["username"].as<std::string>(),
                row["display_name"].as<std::string>(),
                row["bio"].as<std::string>(),
                row["photo"].as<std::string>()};
}
}

Json::Value toJson(const User &user)
{
    Json::Value json;
    json["id"] = std::to_string(user.id);
    json["username"] = user.username;
    json["displayName"] = user.displayName;
    json["bio"] = user.bio;
    json["photo"] = user.photo;
    return json;
}

drogon::Task<std::optional<Account>> UserRepository::findAccount(int64_t id)
{
    const auto result = co_await core::database::client()->execSqlCoro(
        std::string("SELECT ") + kUserColumns + ", disabled_at, deleted_at FROM users WHERE id = $1", id);
    if (result.empty())
        co_return std::nullopt;
    co_return Account{toUser(result[0]), !result[0]["disabled_at"].isNull(), !result[0]["deleted_at"].isNull()};
}

drogon::Task<std::optional<User>> UserRepository::findById(int64_t id)
{
    const auto result = co_await core::database::client()->execSqlCoro(
        std::string("SELECT ") + kUserColumns + " FROM users WHERE id = $1 AND deleted_at IS NULL", id);
    if (result.empty())
        co_return std::nullopt;
    co_return toUser(result[0]);
}

drogon::Task<std::optional<User>> UserRepository::findByUsername(std::string username)
{
    const auto result = co_await core::database::client()->execSqlCoro(
        std::string("SELECT ") + kUserColumns + " FROM users WHERE lower(username) = lower($1) AND deleted_at IS NULL", username);
    if (result.empty())
        co_return std::nullopt;
    co_return toUser(result[0]);
}

drogon::Task<bool> UserRepository::isStaff(int64_t id)
{
    const auto result = co_await core::database::client()->execSqlCoro("SELECT 1 FROM users WHERE id = $1 AND staff", id);
    co_return !result.empty();
}

drogon::Task<std::vector<User>> UserRepository::search(std::string query, int64_t excludeUserId, int limit)
{
    std::string escaped;
    for (const char c : query)
    {
        if (c == '%' || c == '_' || c == '\\')
            escaped += '\\';
        escaped += c;
    }

    const auto result = co_await core::database::client()->execSqlCoro(
        std::string("SELECT ") + kUserColumns +
            " FROM users WHERE lower(username) LIKE '%' || lower($1) || '%' AND id <> $2 AND disabled_at IS NULL AND deleted_at IS NULL "
            "ORDER BY lower(username) = lower($4) DESC, lower(username) LIKE lower($1) || '%' DESC, "
            "length(username), lower(username) LIMIT $3",
        escaped,
        excludeUserId,
        static_cast<int64_t>(limit),
        query);

    std::vector<User> users;
    users.reserve(result.size());
    for (const auto &row : result)
        users.push_back(toUser(row));
    co_return users;
}

drogon::Task<int64_t> UserRepository::touchLastSeen(int64_t id)
{
    const auto result = co_await core::database::client()->execSqlCoro(
        "UPDATE users SET last_seen_at = now() WHERE id = $1 "
        "RETURNING (extract(epoch FROM last_seen_at) * 1000)::bigint AS last_seen",
        id);
    co_return result.empty() ? 0 : result[0]["last_seen"].as<int64_t>();
}

drogon::Task<std::optional<bool>> UserRepository::showsLastSeen(int64_t id)
{
    const auto result =
        co_await core::database::client()->execSqlCoro("SELECT show_last_seen FROM users WHERE id = $1", id);
    if (result.empty())
        co_return std::nullopt;
    co_return result[0]["show_last_seen"].as<bool>();
}

drogon::Task<> UserRepository::setShowLastSeen(int64_t id, bool show)
{
    co_await core::database::client()->execSqlCoro("UPDATE users SET show_last_seen = $2 WHERE id = $1", id, show);
}

drogon::Task<std::optional<int64_t>> UserRepository::lastSeenAt(int64_t id)
{
    const auto result = co_await core::database::client()->execSqlCoro(
        "SELECT (extract(epoch FROM last_seen_at) * 1000)::bigint AS last_seen FROM users WHERE id = $1", id);
    if (result.empty() || result[0]["last_seen"].isNull())
        co_return std::nullopt;
    co_return result[0]["last_seen"].as<int64_t>();
}

drogon::Task<> UserRepository::setBio(int64_t id, std::string bio)
{
    co_await core::database::client()->execSqlCoro("UPDATE users SET bio = $2 WHERE id = $1", id, bio);
}
}
