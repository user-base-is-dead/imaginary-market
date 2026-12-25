#pragma once

#include <drogon/orm/DbClient.h>

namespace core::database
{
void open();
drogon::orm::DbClientPtr client();
}
