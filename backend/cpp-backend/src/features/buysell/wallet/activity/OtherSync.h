#pragma once

#include <cstdint>
#include <vector>

#include <drogon/utils/coroutine.h>
#include <json/value.h>

#include "features/buysell/wallet/vault/WalletRepository.h"

namespace features::buysell::wallet
{
void syncOthers(const Wallet &wallet);
/** Main networks whose outside transactions can't be read, or only the new ones. */
std::vector<int> historyGaps(int64_t walletId);
}
