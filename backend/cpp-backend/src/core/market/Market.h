#pragma once

#include <cstdint>
#include <string>

#include <drogon/HttpRequest.h>
#include <drogon/HttpResponse.h>
#include <drogon/utils/coroutine.h>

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
}
