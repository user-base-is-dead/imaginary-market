#include "features/buysell/wallet/activity/OutsideLedger.h"

#include <algorithm>
#include <map>
#include <mutex>
#include <unordered_map>

#include <drogon/drogon.h>

#include "core/database/Database.h"
#include "core/market/Market.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/Network.h"
#include "features/buysell/wallet/chain/others/ChainHttp.h"

namespace features::buysell::wallet::ledger
{
namespace
{
constexpr size_t kMostPerWallet = 20000;
constexpr size_t kMostInMemory = 100000;
constexpr size_t kMostPutAside = 3000;

struct Ledger
{
    std::vector<Movement> items;
    std::unordered_map<std::string, std::vector<size_t>> known;
    std::map<std::string, std::string> cursors;
    std::set<int> silent;
    int reading = 0;
    bool readOnce = false;
    bool loaded = false;
    bool changed = false;
    int64_t usedAt = 0;
};

std::mutex mutex;
std::map<int64_t, Ledger> ledgers;

std::string sameness(const Movement &m)
{
    return std::to_string(m.chainId) + "|" + m.hash + "|" + m.direction + "|" + m.asset + "|" + m.amount + "|" + m.peer;
}

std::string streamKey(int chainId, const std::string &stream)
{
    return std::to_string(chainId) + "/" + stream;
}

/** The same transaction has the same id every time it is read, so pages and open details stay in place. */
int64_t idOf(const std::string &text)
{
    uint64_t hash = 14695981039346656037ULL;
    for (const unsigned char c : text)
        hash = (hash ^ c) * 1099511628211ULL;
    return static_cast<int64_t>(hash & 0x7fffffffffffffffULL) | 1;
}

/** Not every source tells a transfer's place in its transaction (then it is negative), so without one the same words mean the same transfer. */
void insert(Ledger &ledger, Movement movement)
{
    const auto key = sameness(movement);
    auto &places = ledger.known[key];
    for (const auto place : places)
    {
        auto &old = ledger.items[place];
        if (old.logIndex == movement.logIndex || (movement.logIndex < 0 && old.logIndex >= 0))
            return;
        if (old.logIndex < 0 && movement.logIndex >= 0)
        {
            old.logIndex = movement.logIndex;
            ledger.changed = true;
            return;
        }
    }
    if (ledger.items.size() >= kMostPerWallet)
        return;
    movement.id = idOf(key + "|" + std::to_string(places.size()));
    places.push_back(ledger.items.size());
    ledger.items.push_back(std::move(movement));
    ledger.changed = true;
}

/** Wallets nobody has looked at for the longest make room. */
void makeRoom(int64_t keep)
{
    size_t total = 0;
    for (const auto &[id, ledger] : ledgers)
        total += ledger.items.size() + 20;
    while (total > kMostInMemory)
    {
        auto oldest = ledgers.end();
        for (auto it = ledgers.begin(); it != ledgers.end(); ++it)
        {
            if (it->first != keep && it->second.reading == 0 && !it->second.changed &&
                (oldest == ledgers.end() || it->second.usedAt < oldest->second.usedAt))
                oldest = it;
        }
        if (oldest == ledgers.end())
            return;
        total -= oldest->second.items.size() + 20;
        ledgers.erase(oldest);
    }
}

Json::Value rowOf(const Movement &m)
{
    Json::Value row(Json::arrayValue);
    row.append(m.chainId);
    row.append(m.direction);
    row.append(m.hash);
    row.append(static_cast<Json::Int64>(m.logIndex));
    row.append(m.asset);
    row.append(m.peer);
    row.append(m.amount);
    row.append(static_cast<Json::Int64>(m.createdAt));
    return row;
}
}

drogon::Task<> load(int64_t walletId)
{
    {
        std::lock_guard lock(mutex);
        auto &ledger = ledgers[walletId];
        ledger.usedAt = nowMs();
        if (ledger.loaded)
            co_return;
    }
    const auto put = co_await core::market::keptHistory(walletId);
    std::vector<Movement> found;
    if (!put.isObject())
    {
        // Found before outside transactions stopped going into the database. Only read; nothing is added there any more.
        const auto rows = co_await core::database::client()->execSqlCoro(
            "SELECT chain_id, direction, hash, log_index, asset, peer, amount, (extract(epoch FROM created_at) * 1000)::bigint AS at "
            "FROM wallet_movements WHERE wallet_id = $1 ORDER BY created_at DESC LIMIT 5000", walletId);
        for (const auto &row : rows)
            found.push_back(Movement{0, row["chain_id"].as<int>(), row["direction"].as<std::string>(), row["hash"].as<std::string>(),
                                     row["log_index"].as<int64_t>(), row["asset"].as<std::string>(), row["peer"].as<std::string>(),
                                     row["amount"].as<std::string>(), row["at"].as<int64_t>()});
    }
    std::lock_guard lock(mutex);
    auto &ledger = ledgers[walletId];
    if (ledger.loaded)
        co_return;
    for (auto &movement : found)
        insert(ledger, std::move(movement));
    if (put.isObject())
    {
        for (const auto &row : put["items"])
        {
            if (row.isArray() && row.size() == 8)
                insert(ledger, Movement{0, row[0].asInt(), row[1].asString(), row[2].asString(), row[3].asInt64(), row[4].asString(),
                                        row[5].asString(), row[6].asString(), row[7].asInt64()});
        }
        for (const auto &key : put["cursors"].getMemberNames())
            ledger.cursors.try_emplace(key, put["cursors"][key].asString());
        ledger.readOnce = true;
    }
    ledger.loaded = true;
    ledger.changed = false;
    makeRoom(walletId);
}

drogon::Task<> save(int64_t walletId)
{
    std::string text;
    {
        std::lock_guard lock(mutex);
        const auto it = ledgers.find(walletId);
        if (it == ledgers.end() || !it->second.loaded || !it->second.changed)
            co_return;
        auto &ledger = it->second;
        ledger.changed = false;
        auto items = ledger.items;
        std::sort(items.begin(), items.end(), [](const Movement &a, const Movement &b) { return a.createdAt > b.createdAt; });
        Json::Value put;
        put["items"] = Json::Value(Json::arrayValue);
        put["cursors"] = Json::Value(Json::objectValue);
        for (size_t i = 0; i < std::min(items.size(), kMostPutAside); ++i)
            put["items"].append(rowOf(items[i]));
        // A longer history is not put aside whole, so its older part has to be read again.
        if (items.size() <= kMostPutAside)
        {
            for (const auto &[key, value] : ledger.cursors)
                put["cursors"][key] = value;
        }
        text = compactJson(put);
    }
    co_await core::market::keepHistory(walletId, std::move(text));
}

void add(int64_t walletId, Movement movement)
{
    std::lock_guard lock(mutex);
    insert(ledgers[walletId], std::move(movement));
}

bool has(int64_t walletId, int chainId, const std::string &hash, const std::string &direction, const std::string &asset, const std::string &amount)
{
    std::lock_guard lock(mutex);
    const auto &items = ledgers[walletId].items;
    return std::any_of(items.begin(), items.end(), [&](const Movement &m) {
        return m.hash == hash && m.chainId == chainId && m.direction == direction && m.asset == asset && m.amount == amount;
    });
}

bool uses(int64_t walletId, int chainId)
{
    std::lock_guard lock(mutex);
    const auto &items = ledgers[walletId].items;
    return std::any_of(items.begin(), items.end(), [&](const Movement &m) { return m.chainId == chainId; });
}

std::vector<Movement> list(int64_t walletId, const std::function<bool(const Movement &)> &wanted)
{
    std::vector<Movement> found;
    {
        std::lock_guard lock(mutex);
        for (const auto &movement : ledgers[walletId].items)
        {
            if (wanted(movement))
                found.push_back(movement);
        }
    }
    std::sort(found.begin(), found.end(), [](const Movement &a, const Movement &b) {
        return a.createdAt != b.createdAt ? a.createdAt > b.createdAt : a.id > b.id;
    });
    return found;
}

std::optional<std::string> cursor(int64_t walletId, int chainId, const std::string &stream)
{
    std::lock_guard lock(mutex);
    const auto &cursors = ledgers[walletId].cursors;
    const auto it = cursors.find(streamKey(chainId, stream));
    return it == cursors.end() ? std::nullopt : std::optional(it->second);
}

void setCursor(int64_t walletId, int chainId, const std::string &stream, const std::string &cursor)
{
    std::lock_guard lock(mutex);
    auto &ledger = ledgers[walletId];
    ledger.cursors[streamKey(chainId, stream)] = cursor;
    ledger.changed = true;
}

void begin(int64_t walletId)
{
    std::lock_guard lock(mutex);
    ++ledgers[walletId].reading;
}

void end(int64_t walletId, int chainId, bool answered)
{
    std::lock_guard lock(mutex);
    auto &ledger = ledgers[walletId];
    if (answered)
        ledger.silent.erase(chainId);
    else
        ledger.silent.insert(chainId);
    if (--ledger.reading == 0)
        ledger.readOnce = true;
}

bool reading(int64_t walletId)
{
    std::lock_guard lock(mutex);
    const auto &ledger = ledgers[walletId];
    return ledger.reading > 0 && !ledger.readOnce;
}

std::set<int> silent(int64_t walletId)
{
    std::lock_guard lock(mutex);
    return ledgers[walletId].silent;
}
}
