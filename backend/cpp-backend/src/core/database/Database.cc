#include "core/database/Database.h"

#include "core/config/Settings.h"

namespace core::database
{
namespace
{
constexpr double kTimeout = 10.0;
constexpr size_t kCredentialsConnections = 2;

drogon::orm::DbClientPtr current;
drogon::orm::DbClientPtr currentCredentials;
}

void open()
{
    const auto &settings = config::settings();
    current = drogon::orm::DbClient::newPgClient(settings.databaseUrl, settings.databaseConnections);
    current->setTimeout(kTimeout);
    currentCredentials = drogon::orm::DbClient::newPgClient(settings.credentialsDatabaseUrl, kCredentialsConnections);
    currentCredentials->setTimeout(kTimeout);
}

drogon::orm::DbClientPtr client()
{
    return current;
}

drogon::orm::DbClientPtr credentials()
{
    return currentCredentials;
}
}
