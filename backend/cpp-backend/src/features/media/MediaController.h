#pragma once

#include <drogon/HttpController.h>

namespace features::media
{
class MediaController : public drogon::HttpController<MediaController>
{
  public:
    METHOD_LIST_BEGIN
    ADD_METHOD_TO(MediaController::uploadPhoto, "/v1/media/photo", drogon::Post, "core::auth::AuthFilter");
    METHOD_LIST_END

    drogon::Task<drogon::HttpResponsePtr> uploadPhoto(drogon::HttpRequestPtr request);
};
}
