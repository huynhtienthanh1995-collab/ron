# Build các chương trình điều khiển máy ảnh cho RonBooth (Windows, MSVC x64).
#
#   cmake -S native -B native/build -A x64 ^
#         -DCANON_EDSDK_DIR=C:/sdk/EDSDK_v13 ^
#         -DSONY_CRSDK_DIR=C:/sdk/CrSDK_v2
#   cmake --build native/build --config Release
#
# Kết quả được chép vào resources/camera-helper/<hãng>/ để electron-builder đóng gói.
cmake_minimum_required(VERSION 3.20)
project(ronbooth_camera_helpers CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(MSVC)
  add_compile_options(/utf-8 /W3 /EHsc)
  add_compile_definitions(UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN)
endif()

set(CANON_EDSDK_DIR "" CACHE PATH "Thư mục EDSDK của Canon (chứa EDSDK/Header và EDSDK_64)")
set(SONY_CRSDK_DIR "" CACHE PATH "Thư mục Camera Remote SDK của Sony (chứa app/CRSDK và external/crsdk)")
set(HELPER_OUT "${CMAKE_CURRENT_SOURCE_DIR}/../resources/camera-helper")

if(CANON_EDSDK_DIR)
  add_subdirectory(canon-helper)
else()
  message(STATUS "Bỏ qua Canon: chưa đặt CANON_EDSDK_DIR")
endif()

if(SONY_CRSDK_DIR)
  add_subdirectory(sony-helper)
else()
  message(STATUS "Bỏ qua Sony: chưa đặt SONY_CRSDK_DIR")
endif()
