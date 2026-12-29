cmake_minimum_required(VERSION 3.22)
project(CliGraphLinuxSession LANGUAGES CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(AGENTSPEED_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(AGENTSPEED_BUILD_APP OFF CACHE BOOL "" FORCE)
set(AGENTSPEED_BUILD_RELAY OFF CACHE BOOL "" FORCE)
find_package(OpenSSL REQUIRED COMPONENTS Crypto)
add_subdirectory("${CMAKE_CURRENT_LIST_DIR}/../../upstream/agent-speed/linux" "${CMAKE_CURRENT_BINARY_DIR}/agentspeed" EXCLUDE_FROM_ALL)
add_executable(p1-linux-session-exporter p1_session_exporter.cpp)
target_link_libraries(p1-linux-session-exporter PRIVATE agentspeed_base OpenSSL::Crypto)
set_target_properties(p1-linux-session-exporter PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_LIST_DIR}/../../build")

add_executable(modular-linux-session-exporter modular_session_exporter.cpp)
target_link_libraries(modular-linux-session-exporter PRIVATE agentspeed_base OpenSSL::Crypto)
set_target_properties(modular-linux-session-exporter PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_LIST_DIR}/../../build")

# Independent DSH session adapter: linker pulls the DSH parser and generic
# objects only, not Monitor or other vendor adapters.
add_executable(dsh-linux-session-adapter dsh_session_adapter.cpp)
target_link_libraries(dsh-linux-session-adapter PRIVATE agentspeed_base OpenSSL::Crypto)
set_target_properties(dsh-linux-session-adapter PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${CMAKE_CURRENT_LIST_DIR}/../../build")
