#pragma once

#include <string>

namespace core::security
{
void init();
std::string randomHex(size_t bytes);
bool sameSecret(const std::string &given, const std::string &wanted);
}
