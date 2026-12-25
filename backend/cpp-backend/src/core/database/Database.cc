#include "core/database/Database.h"

#include "core/config/Settings.h"

namespace core::database
{
namespace
{
constexpr double kTimeout = 10.0;

drogon::orm::DbClientPtr current;
}

void open()
{
    const auto &settings = config::settings();
    current = drogon::orm::DbClient::newPgClient(settings.databaseUrl, settings.databaseConnections);
    current->setTimeout(kTimeout);
}

drogon::orm::DbClientPtr client()
{
    return current;
}
}
