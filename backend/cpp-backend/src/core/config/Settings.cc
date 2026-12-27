#include "core/config/Settings.h"

#include <cstdlib>
#include <stdexcept>

#include <drogon/drogon.h>

namespace core::config
{
namespace
{
Settings current;

std::string fromEnv(const char *name, const std::string &fallback)
{
    const char *value = std::getenv(name);
    return value && *value ? value : fallback;
}

std::string required(const char *name)
{
    const auto value = fromEnv(name, "");
    if (value.empty())
        throw std::runtime_error(std::string(name) + " is missing. Start this server with \"npm run dev\" or \"npm start\"");
    return value;
}
}

std::string configFile()
{
    return fromEnv("IM_CHAT_CONFIG", "config/config.json");
}

void load()
{
    const auto &custom = drogon::app().getCustomConfig();

    current.host = fromEnv("IM_CHAT_HOST", "127.0.0.1");
    current.port = std::stoi(fromEnv("IM_CHAT_PORT", "8788"));
    current.databaseUrl = required("IM_DATABASE_URL");
    current.credentialsDatabaseUrl = required("IM_CREDENTIALS_DATABASE_URL");
    current.databaseConnections = std::stoi(fromEnv("IM_DATABASE_CONNECTIONS", "6"));
    current.marketUrl = fromEnv("IM_MARKET_URL", "http://127.0.0.1:8787");
    current.appOrigin = required("IM_APP_ORIGIN");
    current.internalKey = required("IM_INTERNAL_KEY");
    if (current.internalKey.size() < 32)
        throw std::runtime_error("IM_INTERNAL_KEY must be at least 32 characters");

    current.nodeId = custom.get("node_id", 1).asInt();
    if (current.nodeId < 0 || current.nodeId > 1023)
        throw std::runtime_error("node_id must be between 0 and 1023");

    current.fcmKeyFile = fromEnv("IM_FCM_KEY", custom.get("fcm_key_file", "").asString());

    current.walletNetwork = fromEnv("IM_WALLET_NETWORK", custom.get("wallet_network", "testnet").asString());
    if (current.walletNetwork != "testnet" && current.walletNetwork != "mainnet")
        throw std::runtime_error("wallet_network must be testnet or mainnet");

    for (const auto &chain : custom["wallet_chains"])
        current.walletChains.push_back(chain.asInt());
    current.walletGasless = custom.get("wallet_gasless", true).asBool();
    current.walletLocalOnly = custom.get("wallet_local_only", false).asBool();

    current.walletRpc = fromEnv("IM_WALLET_RPC", custom.get("wallet_rpc", "").asString());
    current.relayerUrl = fromEnv("IM_RELAYER_URL", custom.get("relayer_url", "http://127.0.0.1:8090").asString());
    current.relayerAccessFile =
        fromEnv("IM_RELAYER_ACCESS", custom.get("relayer_access_file", "relayer/data/access.txt").asString());
}

const Settings &settings()
{
    return current;
}
}
