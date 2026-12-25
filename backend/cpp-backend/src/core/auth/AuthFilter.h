#pragma once

#include <cstdint>

#include <drogon/HttpFilter.h>

namespace core::auth
{
class AuthFilter : public drogon::HttpCoroFilter<AuthFilter>
{
  public:
    drogon::Task<drogon::HttpResponsePtr> doFilter(const drogon::HttpRequestPtr &request) override;
};

class InternalFilter : public drogon::HttpFilter<InternalFilter>
{
  public:
    void doFilter(const drogon::HttpRequestPtr &request,
                  drogon::FilterCallback &&reject,
                  drogon::FilterChainCallback &&next) override;
};

int64_t currentUserId(const drogon::HttpRequestPtr &request);
int64_t currentDeviceId(const drogon::HttpRequestPtr &request);
bool isMuted(const drogon::HttpRequestPtr &request);
void requireVoice(const drogon::HttpRequestPtr &request);
}
