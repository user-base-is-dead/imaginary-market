#pragma once

#include <cstdint>
#include <functional>
#include <optional>
#include <set>
#include <string>
#include <vector>

#include <drogon/utils/coroutine.h>

#include "features/buysell/wallet/activity/MovementRepository.h"

/*
 * Transactions a wallet made or got outside this site. They belong to the blockchain, not to our database: they are read
 * from the networks, kept in memory while someone looks at them, and put aside in the shared cache for a few days.
 */
namespace features::buysell::wallet::ledger
{
drogon::Task<> load(int64_t walletId);
drogon::Task<> save(int64_t walletId);
void add(int64_t walletId, Movement movement);
bool has(int64_t walletId, int chainId, const std::string &hash, const std::string &direction, const std::string &asset, const std::string &amount);
bool uses(int64_t walletId, int chainId);
std::vector<Movement> list(int64_t walletId, const std::function<bool(const Movement &)> &wanted);
std::optional<std::string> cursor(int64_t walletId, int chainId, const std::string &stream);
void setCursor(int64_t walletId, int chainId, const std::string &stream, const std::string &cursor);

/** Reading the networks: how many are being asked, and which did not answer. */
void begin(int64_t walletId);
void end(int64_t walletId, int chainId, bool answered);
bool reading(int64_t walletId);
std::set<int> silent(int64_t walletId);
}
