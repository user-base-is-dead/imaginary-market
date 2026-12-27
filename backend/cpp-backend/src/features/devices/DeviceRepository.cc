#include "features/devices/DeviceRepository.h"

#include "core/database/Database.h"

namespace features::devices
{
drogon::Task<> DeviceRepository::setPushToken(int64_t id, std::string token)
{
    if (!token.empty())
        co_await core::database::credentials()->execSqlCoro(
            "UPDATE sessions SET push_token = NULL WHERE push_token = $1 AND device_id <> $2", token, id);
    co_await core::database::credentials()->execSqlCoro(
        "UPDATE sessions SET push_token = NULLIF($2, '') WHERE device_id = $1", id, token);
}

drogon::Task<> DeviceRepository::clearPushToken(std::string token)
{
    co_await core::database::credentials()->execSqlCoro("UPDATE sessions SET push_token = NULL WHERE push_token = $1", token);
}

drogon::Task<std::vector<std::string>> DeviceRepository::pushTokens(int64_t userId)
{
    const auto result = co_await core::database::credentials()->execSqlCoro(
        "SELECT s.push_token FROM sessions s JOIN accounts a ON a.id = s.user_id "
        "WHERE a.uid = $1 AND s.push_token IS NOT NULL AND s.expires_at > now()",
        userId);
    std::vector<std::string> tokens;
    for (const auto &row : result)
        tokens.push_back(row["push_token"].as<std::string>());
    co_return tokens;
}
}
