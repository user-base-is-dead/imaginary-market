#pragma once

#include <string>

#include <drogon/HttpController.h>

#include "features/rooms/RoomService.h"

namespace features::internal
{
class InternalController : public drogon::HttpController<InternalController>
{
  public:
    METHOD_LIST_BEGIN
    ADD_METHOD_TO(InternalController::sessionsEnded, "/internal/sessions/ended", drogon::Post, "core::auth::InternalFilter");
    ADD_METHOD_TO(InternalController::usersChanged, "/internal/users/changed", drogon::Post, "core::auth::InternalFilter");
    ADD_METHOD_TO(InternalController::events, "/internal/events", drogon::Post, "core::auth::InternalFilter");
    ADD_METHOD_TO(InternalController::openOrder, "/internal/orders", drogon::Post, "core::auth::InternalFilter");
    ADD_METHOD_TO(InternalController::roomChanged, "/internal/rooms/{1}/changed", drogon::Post, "core::auth::InternalFilter");
    ADD_METHOD_TO(InternalController::post, "/internal/rooms/{1}/messages", drogon::Post, "core::auth::InternalFilter");
    ADD_METHOD_TO(InternalController::takeOut, "/internal/rooms/{1}/messages/{2}", drogon::Delete, "core::auth::InternalFilter");
    METHOD_LIST_END

    drogon::Task<drogon::HttpResponsePtr> sessionsEnded(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> usersChanged(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> events(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> openOrder(drogon::HttpRequestPtr request);
    drogon::Task<drogon::HttpResponsePtr> roomChanged(drogon::HttpRequestPtr request, std::string chatId);
    drogon::Task<drogon::HttpResponsePtr> post(drogon::HttpRequestPtr request, std::string chatId);
    drogon::Task<drogon::HttpResponsePtr> takeOut(drogon::HttpRequestPtr request, std::string chatId, std::string messageId);

  private:
    rooms::RoomService rooms_;
};
}
