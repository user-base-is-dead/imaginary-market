cmake_minimum_required(VERSION 3.20)
project(imaginary_market_chat LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(NOT CMAKE_BUILD_TYPE)
    set(CMAKE_BUILD_TYPE Release)
endif()

if(MINGW)
    get_filename_component(MINGW_ROOT "${CMAKE_CXX_COMPILER}/../.." ABSOLUTE)
    set(PostgreSQL_ROOT "${MINGW_ROOT}")
endif()

include(FetchContent)

set(BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(BUILD_CTL OFF CACHE BOOL "" FORCE)
set(BUILD_TESTING OFF CACHE BOOL "" FORCE)
set(BUILD_MYSQL OFF CACHE BOOL "" FORCE)
set(BUILD_SQLITE OFF CACHE BOOL "" FORCE)
set(BUILD_REDIS OFF CACHE BOOL "" FORCE)
set(JWT_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(JWT_BUILD_TESTS OFF CACHE BOOL "" FORCE)

# OpenSSL 4 hands out the certificate name read-only; the version of trantor inside drogon 1.9.10 does not expect that yet.
set(OPENSSL_4_FIX ${CMAKE_COMMAND} -P ${CMAKE_CURRENT_SOURCE_DIR}/cmake/openssl-4.cmake)

FetchContent_Declare(
    drogon
    GIT_REPOSITORY https://github.com/drogonframework/drogon.git
    GIT_TAG v1.9.10
    GIT_SHALLOW TRUE
    GIT_SUBMODULES_RECURSE TRUE
    PATCH_COMMAND ${OPENSSL_4_FIX}
    UPDATE_DISCONNECTED TRUE
)
FetchContent_Declare(
    jwt-cpp
    GIT_REPOSITORY https://github.com/Thalhammer/jwt-cpp.git
    GIT_TAG v0.7.1
    GIT_SHALLOW TRUE
)
FetchContent_MakeAvailable(drogon jwt-cpp)

find_package(ZLIB REQUIRED)
find_path(SODIUM_INCLUDE_DIR sodium.h REQUIRED)
find_library(SODIUM_LIBRARY NAMES sodium libsodium REQUIRED)

file(GLOB_RECURSE SOURCES CONFIGURE_DEPENDS src/*.cc)

add_executable(imaginary-chat ${SOURCES})
target_include_directories(imaginary-chat PRIVATE src ${SODIUM_INCLUDE_DIR})
target_link_libraries(imaginary-chat PRIVATE drogon jwt-cpp::jwt-cpp ZLIB::ZLIB ${SODIUM_LIBRARY})
