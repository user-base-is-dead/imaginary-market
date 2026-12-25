#include <algorithm>
#include <cctype>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <thread>

#include <drogon/drogon.h>

#include "core/app/AppVersions.h"
#include "core/config/Settings.h"
#include "core/database/Database.h"
#include "core/http/ApiError.h"
#include "core/http/RateLimit.h"
#include "core/security/Security.h"
#include "features/buysell/wallet/activity/MovementScanner.h"
#include "features/buysell/wallet/chain/ListedTokens.h"
#include "features/buysell/wallet/chain/Network.h"
#include "features/realtime/Hub.h"

namespace
{
using core::http::ApiError;
using core::http::errorResponse;

bool isWalletPath(std::string path)
{
    std::transform(path.begin(), path.end(), path.begin(), [](unsigned char letter) { return std::tolower(letter); });
    for (const char *part : {"/v1/wallets", "/v1/swaps"})
    {
        if (path.rfind(part, 0) == 0)
            return true;
    }
    return false;
}

bool isInternalPath(const std::string &path)
{
    return path.rfind("/internal/", 0) == 0;
}

bool fromOurPages(const drogon::HttpRequestPtr &request)
{
    if ((request->method() == drogon::Get || request->method() == drogon::Head) && request->path() != "/v1/ws")
        return true;
    const auto &origin = request->getHeader("origin");
    if (!origin.empty())
        return origin == core::config::settings().appOrigin;
    const auto &site = request->getHeader("sec-fetch-site");
    return site.empty() || site == "same-origin";
}

bool worksOnAnyVersion(const drogon::HttpRequestPtr &request)
{
    const auto &path = request->path();
    return path == "/v1/health" || path == "/v1/app/version" || path.rfind("/v1/app/download/", 0) == 0 || path == "/v1/ws";
}

void stopWithParent()
{
    const char *watch = std::getenv("IM_PARENT_PIPE");
    if (!watch || std::string(watch) != "1")
        return;
    std::thread([] {
        while (std::getchar() != EOF)
        {
        }
        drogon::app().getLoop()->queueInLoop([] { drogon::app().quit(); });
        std::this_thread::sleep_for(std::chrono::seconds(3));
        std::_Exit(0);
    }).detach();
}
}

int main()
{
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    drogon::app().loadConfigFile(core::config::configFile());
    drogon::app().setFileTypes({});
    try
    {
        core::config::load();
        core::security::init();
        features::buysell::wallet::loadNetworks();
        features::buysell::wallet::loadCoins();
        features::buysell::wallet::loadListedTokens();
    }
    catch (const std::exception &error)
    {
        std::fprintf(stderr, "%s\n", error.what());
        return 1;
    }
    core::database::open();
    drogon::app().addListener(core::config::settings().host, static_cast<uint16_t>(core::config::settings().port));

    drogon::app().registerHandler(
        "/v1/health",
        [](const drogon::HttpRequestPtr &, std::function<void(const drogon::HttpResponsePtr &)> &&callback) {
            auto shared = std::make_shared<std::function<void(const drogon::HttpResponsePtr &)>>(std::move(callback));
            core::database::client()->execSqlAsync(
                "SELECT 1",
                [shared](const drogon::orm::Result &) {
                    Json::Value body;
                    body["status"] = "ok";
                    body["database"] = "ok";
                    (*shared)(drogon::HttpResponse::newHttpJsonResponse(body));
                },
                [shared](const drogon::orm::DrogonDbException &) {
                    Json::Value body;
                    body["status"] = "error";
                    body["database"] = "down";
                    auto response = drogon::HttpResponse::newHttpJsonResponse(body);
                    response->setStatusCode(drogon::k503ServiceUnavailable);
                    (*shared)(response);
                });
        },
        {drogon::Get});

    drogon::app().registerPreSendingAdvice(
        [](const drogon::HttpRequestPtr &, const drogon::HttpResponsePtr &response) {
            if (response->getHeader("cache-control").empty())
                response->addHeader("Cache-Control", "no-store");
            response->addHeader("X-Content-Type-Options", "nosniff");
            response->addHeader("X-Frame-Options", "DENY");
            response->addHeader("Referrer-Policy", "no-referrer");
        });

    drogon::app().registerPostRoutingAdvice(
        [](const drogon::HttpRequestPtr &request, drogon::AdviceCallback &&stop, drogon::AdviceChainCallback &&next) {
            const auto &path = request->path();
            if (isInternalPath(path))
            {
                next();
                return;
            }
            if (!fromOurPages(request))
            {
                stop(errorResponse(ApiError(drogon::k403Forbidden, "wrong_origin", "Open the site itself to do this")));
                return;
            }
            if (core::config::settings().walletLocalOnly && isWalletPath(path) && !core::http::fromThisComputer(request))
            {
                stop(errorResponse(ApiError(
                    drogon::k403Forbidden, "wallet_local_only", "The wallet works only on the main computer for now")));
                return;
            }
            if (worksOnAnyVersion(request) ||
                core::app::allowed(request->getHeader("x-app-platform"), request->getHeader("x-app-version")))
            {
                next();
                return;
            }
            stop(errorResponse(ApiError(
                drogon::k426UpgradeRequired, "update_required", "Please update Imaginary Market to keep using it")));
        });
    drogon::app().registerBeginningAdvice([] {
        core::app::onVersionChange([](const std::string &platform) {
            Json::Value data;
            data["platform"] = platform;
            features::realtime::hub().broadcast("app.version", data);
        });
        core::app::startVersionWatch();
        features::buysell::wallet::startMovementScanner();
        LOG_INFO << "Chats and wallet are ready on " << core::config::settings().host << ":" << core::config::settings().port;
        stopWithParent();
    });

    drogon::app().run();
}
