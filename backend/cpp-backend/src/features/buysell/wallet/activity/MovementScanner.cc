#include "features/buysell/wallet/activity/MovementScanner.h"

#include <algorithm>
#include <map>
#include <mutex>
#include <set>
#include <string>
#include <vector>

#include <drogon/drogon.h>

#include "features/buysell/wallet/activity/MovementRepository.h"
#include "features/buysell/wallet/activity/OutsideLedger.h"
#include "features/buysell/wallet/activity/TokenRepository.h"
#include "features/buysell/wallet/chain/ChainClient.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/ListedTokens.h"
#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
namespace
{
constexpr double kHomeEverySeconds = 3.0;
constexpr double kOtherEverySeconds = 12.0;
constexpr double kExtraEverySeconds = 120.0;
constexpr int64_t kOverlap = 20;
constexpr int64_t kMaxRange = 5000;
constexpr int64_t kMaxCatchUp = 5000000;
constexpr int kMaxRefusals = 5;
constexpr size_t kAddressesPerCall = 100;
constexpr size_t kContractsPerCall = 10;

const std::string kTransferTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

std::mutex mutex;
std::set<int> running;
std::map<int, int> refusals;

/** Free nodes give no old blocks. Asking for the same ones for ever would find nothing new either, so then the scan goes on from here. */
bool refusedTooOften(int chainId)
{
    std::lock_guard lock(mutex);
    return ++refusals[chainId] >= kMaxRefusals;
}

void answered(int chainId)
{
    std::lock_guard lock(mutex);
    refusals.erase(chainId);
}

std::string hexOf(int64_t value)
{
    char text[32];
    std::snprintf(text, sizeof(text), "0x%llx", static_cast<unsigned long long>(value));
    return text;
}

std::string addressFromTopic(const Json::Value &topic)
{
    const auto text = topic.asString();
    return text.size() == 66 ? "0x" + text.substr(26) : std::string();
}

ChainCall logsCall(int64_t from, int64_t to, const Json::Value &contracts, const Json::Value &owners, bool incoming)
{
    Json::Value filter;
    filter["address"] = contracts;
    filter["fromBlock"] = hexOf(from);
    filter["toBlock"] = hexOf(to);
    filter["topics"].append(kTransferTopic);
    if (incoming)
        filter["topics"].append(Json::Value());
    filter["topics"].append(owners);
    Json::Value params(Json::arrayValue);
    params.append(filter);
    return ChainCall{"eth_getLogs", params};
}

drogon::Task<> saveLog(MovementRepository &movements, int chainId, Json::Value log, bool incoming, std::set<int64_t> &touched)
{
    const auto &topics = log["topics"];
    if (log["removed"].isBool() && log["removed"].asBool())
        co_return;
    if (!topics.isArray() || topics.size() != 3 || !isHexText(log["transactionHash"].asString(), 66, 66))
        co_return;
    const auto *coin = coinByContract(chainId, log["address"].asString());
    const auto amount = hexToUnits(log["data"].asString());
    const auto sender = addressFromTopic(topics[1]);
    const auto receiver = addressFromTopic(topics[2]);
    if (!coin || !amount || *amount == 0 || receiver.empty() || sender.empty())
        co_return;
    const auto seconds = hexToInt(log["blockTimestamp"]);
    const auto wallets = co_await movements.add(incoming ? receiver : sender,
                           chainId,
                           Movement{0,
                                    chainId,
                                    incoming ? "in" : "out",
                                    log["transactionHash"].asString(),
                                    hexToInt(log["logIndex"]),
                                    coin->symbol,
                                    incoming ? sender : receiver,
                                    unitsToText(*amount),
                                    seconds > 0 ? seconds * 1000 : nowMs()});
    touched.insert(wallets.begin(), wallets.end());
}

drogon::Task<> scan(Network network)
{
    MovementRepository movements;
    ChainClient chain;
    const auto chainId = network.chainId;
    const auto addresses = co_await movements.addresses();
    std::vector<std::string> contracts;
    for (const auto &coin : coinsOf(chainId))
    {
        if (!coin.contract.empty())
            contracts.push_back(coin.contract);
    }
    TokenRepository tokens;
    const auto held = co_await tokens.held(chainId);
    for (const auto &contract : held)
    {
        if (listedToken(chainId, contract))
            contracts.push_back(contract);
    }
    if (addresses.empty() || contracts.empty())
        co_return;

    const auto head = co_await chain.call(network, ChainCall{"eth_blockNumber", Json::Value(Json::arrayValue)});
    const auto latest = hexToInt(head.value) - network.behindHead;
    if (!head.error.empty() || latest <= 0)
        co_return;

    const auto saved = co_await movements.scannedBlock(chainId);
    if (!saved || *saved > latest + kOverlap || latest - *saved > kMaxCatchUp)
    {
        LOG_INFO << "Movement scan of " << network.name << " starts at block " << latest;
        co_await movements.setScannedBlock(chainId, latest);
        co_return;
    }
    const auto from = std::max<int64_t>(*saved - kOverlap, 0);
    const auto to = std::min(latest, from + kMaxRange);
    if (to <= *saved)
        co_return;

    std::vector<ChainCall> calls;
    for (size_t start = 0; start < addresses.size(); start += kAddressesPerCall)
    {
        Json::Value owners(Json::arrayValue);
        for (size_t i = start; i < std::min(start + kAddressesPerCall, addresses.size()); ++i)
            owners.append("0x" + paddedWord(addresses[i]));
        for (size_t first = 0; first < contracts.size(); first += kContractsPerCall)
        {
            Json::Value group(Json::arrayValue);
            for (size_t i = first; i < std::min(first + kContractsPerCall, contracts.size()); ++i)
                group.append(contracts[i]);
            calls.push_back(logsCall(from, to, group, owners, true));
            calls.push_back(logsCall(from, to, group, owners, false));
        }
    }
    std::vector<ChainResult> results;
    std::string refusal;
    try
    {
        results = co_await chain.callAll(network, std::move(calls));
    }
    catch (const ChainUnavailable &error)
    {
        refusal = error.what();
    }
    for (const auto &result : results)
    {
        if (!result.error.empty() || !result.value.isArray())
            refusal = result.error.empty() ? "no list" : result.error;
    }
    if (!refusal.empty())
    {
        LOG_WARN << "Movement scan of " << network.name << " skipped: " << refusal;
        if (latest - from > kMaxRange && refusedTooOften(chainId))
        {
            LOG_WARN << "Movement scan of " << network.name << " leaves out blocks " << from << " to " << latest - kMaxRange;
            answered(chainId);
            co_await movements.setScannedBlock(chainId, latest - kMaxRange + kOverlap);
        }
        co_return;
    }
    answered(chainId);
    std::set<int64_t> touched;
    for (size_t i = 0; i < results.size(); ++i)
    {
        for (const auto &log : results[i].value)
            co_await saveLog(movements, chainId, log, i % 2 == 0, touched);
    }
    for (const auto walletId : touched)
        co_await ledger::save(walletId);
    co_await movements.setScannedBlock(chainId, to);
}

bool begin(int chainId)
{
    std::lock_guard lock(mutex);
    return running.insert(chainId).second;
}

void finish(int chainId)
{
    std::lock_guard lock(mutex);
    running.erase(chainId);
}

drogon::Task<> guardedScan(Network network)
{
    try
    {
        co_await scan(network);
    }
    catch (const std::exception &error)
    {
        LOG_WARN << "Movement scan of " << network.name << " failed: " << error.what();
    }
    finish(network.chainId);
}
}

void startMovementScanner()
{
    for (const auto &network : networks())
    {
        if (network.kind != "evm")
            continue;
        const bool home = network.chainId == homeNetwork().chainId;
        drogon::app().getLoop()->runEvery(home ? kHomeEverySeconds : network.extra ? kExtraEverySeconds : kOtherEverySeconds, [network] {
            if (begin(network.chainId))
                drogon::async_run([network]() -> drogon::Task<> { co_await guardedScan(network); });
        });
    }
}
}
