#pragma once

#include <cstdint>
#include <string>

#include <drogon/HttpRequest.h>
#include <drogon/HttpResponse.h>
#include <drogon/utils/coroutine.h>
#include <json/value.h>

namespace core::market
{
struct StoredPhoto
{
    std::string url;
    int64_t size;
};

drogon::Task<drogon::HttpResponsePtr> ask(drogon::HttpRequestPtr request);
drogon::Task<bool> usernameFree(std::string username);
drogon::Task<StoredPhoto> savePhoto(int64_t userId, std::string bytes);
/** What was read from the networks about a wallet, put aside in the site's cache. Null when there is nothing. */
drogon::Task<Json::Value> keptHistory(int64_t walletId);
drogon::Task<> keepHistory(int64_t walletId, std::string json);
}
