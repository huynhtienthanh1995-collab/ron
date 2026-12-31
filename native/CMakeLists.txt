# Build các chương trình điều khiển máy ảnh cho RonBooth (Windows x64 hoặc macOS).
#
# Windows (Visual Studio 2022):
#   cmake -S native -B native/build -A x64 -DCANON_EDSDK_DIR=C:/sdk/EDSDK -DSONY_CRSDK_DIR=C:/sdk/CrSDK
#   cmake --build native/build --config Release
# macOS (Xcode Command Line Tools):
#   cmake -S native -B native/build -DCMAKE_BUILD_TYPE=Release -DCANON_EDSDK_DIR=$HOME/sdk/EDSDK -DSONY_CRSDK_DIR=$HOME/sdk/CrSDK
#   cmake --build native/build
#
# Kết quả được chép vào resources/camera-helper/<hãng>/ (Mac) hoặc resources/camera-helper-win/<hãng>/ (Windows) để electron-builder đóng gói.
cmake_minimum_required(VERSION 3.20)
project(ronbooth_camera_helpers CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(MSVC)
  add_compile_options(/utf-8 /W3 /EHsc)
  add_compile_definitions(UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN)
endif()
if(MINGW)
  # Build chéo từ Linux/Mac (phần Sony cần thêm clang, xem sony-helper/CMakeLists.txt): gộp sẵn thư viện chạy của GCC.
  add_compile_definitions(UNICODE _UNICODE NOMINMAX WIN32_LEAN_AND_MEAN)
  add_link_options(-static)
endif()
if(APPLE)
  # Thư viện của SDK nằm cạnh file chạy.
  set(CMAKE_BUILD_RPATH "@executable_path")
  set(CMAKE_INSTALL_RPATH "@executable_path")
endif()

set(CANON_EDSDK_DIR "" CACHE PATH "Thư mục EDSDK của Canon")
set(SONY_CRSDK_DIR "" CACHE PATH "Thư mục Camera Remote SDK của Sony")
if(WIN32)
  set(HELPER_OUT "${CMAKE_CURRENT_SOURCE_DIR}/../resources/camera-helper-win")
else()
  set(HELPER_OUT "${CMAKE_CURRENT_SOURCE_DIR}/../resources/camera-helper")
endif()

enable_testing()
add_subdirectory(lumix-helper)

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
