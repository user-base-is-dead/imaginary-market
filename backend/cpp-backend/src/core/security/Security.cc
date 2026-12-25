#include "core/security/Security.h"

#include <stdexcept>

#include <sodium.h>

namespace core::security
{
void init()
{
    if (sodium_init() < 0)
        throw std::runtime_error("libsodium failed to initialise");
}

std::string randomHex(size_t bytes)
{
    std::string raw(bytes, '\0');
    randombytes_buf(raw.data(), bytes);
    std::string hex(bytes * 2 + 1, '\0');
    sodium_bin2hex(hex.data(), hex.size(), reinterpret_cast<const unsigned char *>(raw.data()), bytes);
    hex.pop_back();
    return hex;
}

bool sameSecret(const std::string &given, const std::string &wanted)
{
    return !wanted.empty() && given.size() == wanted.size() && sodium_memcmp(given.data(), wanted.data(), wanted.size()) == 0;
}
}
