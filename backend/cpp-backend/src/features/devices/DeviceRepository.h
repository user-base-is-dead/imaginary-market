#pragma once

#include <cstdint>
#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>

namespace features::devices
{
class DeviceRepository
{
  public:
    drogon::Task<> setPushToken(int64_t id, std::string token);
    drogon::Task<> clearPushToken(std::string token);
    drogon::Task<std::vector<std::string>> pushTokens(int64_t userId);
};
}
