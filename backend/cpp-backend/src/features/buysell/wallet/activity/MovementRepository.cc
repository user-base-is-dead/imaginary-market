#include "features/buysell/wallet/activity/MovementRepository.h"

#include <algorithm>
#include <map>
#include <set>

#include "core/database/Database.h"
#include "features/buysell/wallet/activity/OutsideLedger.h"
#include "features/buysell/wallet/chain/Encoding.h"
#include "features/buysell/wallet/chain/Network.h"

namespace features::buysell::wallet
{
namespace
{
bool inTime(int64_t at, int64_t id, const HistoryFilter &filter)
{
    if ((filter.from && at < filter.from) || (filter.to && at > filter.to))
        return false;
    return !filter.beforeAt || at < filter.beforeAt || (at == filter.beforeAt && id < filter.beforeId);
}

bool onNetwork(int chainId, const HistoryFilter &filter)
{
    return filter.chainId ? chainId == filter.chainId : findNetwork(chainId) != nullptr;
}
}

drogon::Task<std::vector<std::string>> MovementRepository::addresses()
{
    const auto rows = co_await core::database::client()->execSqlCoro("SELECT DISTINCT lower(address) AS address FROM wallets");
    std::vector<std::string> addresses;
    for (const auto &row : rows)
        addresses.push_back(row["address"].as<std::string>());
    co_return addresses;
}

drogon::Task<std::optional<int64_t>> MovementRepository::scannedBlock(int chainId)
{
    const auto rows = co_await core::database::client()->execSqlCoro("SELECT block FROM wallet_scans WHERE chain_id = $1", chainId);
    if (rows.empty())
        co_return std::nullopt;
    co_return rows[0]["block"].as<int64_t>();
}

drogon::Task<> MovementRepository::setScannedBlock(int chainId, int64_t block)
{
    co_await core::database::client()->execSqlCoro(
        "INSERT INTO wallet_scans (chain_id, block) VALUES ($1, $2) ON CONFLICT (chain_id) DO UPDATE SET block = $2",
        chainId,
        block);
}

drogon::Task<std::vector<int64_t>> MovementRepository::add(std::string address, int chainId, Movement movement)
{
    const auto owners = co_await core::database::client()->execSqlCoro(
        "SELECT id FROM wallets WHERE lower(address) = $1", address);
    movement.chainId = chainId;
    std::vector<int64_t> wallets;
    for (const auto &owner : owners)
    {
        wallets.push_back(owner["id"].as<int64_t>());
        co_await ledger::load(wallets.back());
        ledger::add(wallets.back(), movement);
    }
    co_return wallets;
}

drogon::Task<std::set<std::string>> MovementRepository::sentHere(int64_t walletId)
{
    const auto rows = co_await core::database::client()->execSqlCoro("SELECT hash FROM wallet_transfers WHERE wallet_id = $1", walletId);
    std::set<std::string> hashes;
    for (const auto &row : rows)
        hashes.insert(row["hash"].as<std::string>());
    co_return hashes;
}

drogon::Task<std::vector<OutsideSwap>> MovementRepository::outsideSwaps(int64_t walletId, HistoryFilter filter, int limit)
{
    co_await ledger::load(walletId);
    const auto sent = co_await sentHere(walletId);
    struct Sides
    {
        std::optional<Movement> out;
        std::vector<Movement> in;
    };
    std::map<std::pair<int, std::string>, Sides> found;
    for (const auto &m : ledger::list(walletId, [&](const Movement &m) { return onNetwork(m.chainId, filter) && !sent.contains(m.hash); }))
    {
        auto &sides = found[{m.chainId, m.hash}];
        if (m.direction == "in")
            sides.in.push_back(m);
        else if (!sides.out || m.logIndex < sides.out->logIndex)
            sides.out = m;
    }
    std::vector<OutsideSwap> swaps;
    for (const auto &[key, sides] : found)
    {
        if (!sides.out || !inTime(sides.out->createdAt, sides.out->id, filter))
            continue;
        const Movement *got = nullptr;
        for (const auto &m : sides.in)
        {
            if (m.asset != sides.out->asset && (!got || m.logIndex > got->logIndex))
                got = &m;
        }
        if (!got || (!filter.asset.empty() && filter.asset != got->asset && filter.asset != sides.out->asset))
            continue;
        const auto &out = *sides.out;
        swaps.push_back(OutsideSwap{out.id, out.chainId, out.hash, out.asset, out.amount, got->asset, got->amount, out.createdAt});
    }
    std::sort(swaps.begin(), swaps.end(), [](const OutsideSwap &a, const OutsideSwap &b) {
        return a.createdAt != b.createdAt ? a.createdAt > b.createdAt : a.id > b.id;
    });
    if (swaps.size() > static_cast<size_t>(limit))
        swaps.resize(limit);
    co_return swaps;
}

drogon::Task<std::vector<Movement>> MovementRepository::listOwn(int64_t walletId, HistoryFilter filter, int limit)
{
    co_await ledger::load(walletId);
    const auto sent = co_await sentHere(walletId);
    auto movements = ledger::list(walletId, [&](const Movement &m) {
        return onNetwork(m.chainId, filter) && inTime(m.createdAt, m.id, filter) &&
               (filter.direction.empty() || m.direction == filter.direction) && (filter.asset.empty() || m.asset == filter.asset) &&
               !sent.contains(m.hash);
    });
    if (movements.size() > static_cast<size_t>(limit))
        movements.erase(movements.begin() + limit, movements.end());
    co_return movements;
}

drogon::Task<std::vector<Movement>> MovementRepository::counted(int64_t walletId, HistoryFilter filter)
{
    co_await ledger::load(walletId);
    const auto sent = co_await sentHere(walletId);
    co_return ledger::list(walletId, [&](const Movement &m) {
        return onNetwork(m.chainId, filter) && (filter.asset.empty() || m.asset == filter.asset) &&
               (m.direction == "in" || !sent.contains(m.hash));
    });
}

drogon::Task<std::vector<Change>> MovementRepository::lastDay(int64_t walletId)
{
    co_await ledger::load(walletId);
    const auto since = nowMs() - 25LL * 60 * 60 * 1000;
    std::vector<Change> changes;
    for (const auto &m : ledger::list(walletId, [&](const Movement &m) { return m.createdAt > since && findNetwork(m.chainId); }))
    {
        if (changes.size() == 1000)
            break;
        changes.push_back(Change{m.createdAt, m.chainId, m.asset, (m.direction == "in" ? "" : "-") + m.amount});
    }
    co_return changes;
}
}
