# Cấu trúc Camera Remote SDK thường gặp:
#   <dir>/app/CRSDK/*.h
#   <dir>/external/crsdk/  Cr_Core.lib + Cr_Core.dll (Windows) hoặc libCr_Core.dylib (macOS), kèm thư mục CrAdapter/
find_path(CRSDK_INCLUDE_ROOT CRSDK/CameraRemote_SDK.h PATHS "${SONY_CRSDK_DIR}/app" "${SONY_CRSDK_DIR}" REQUIRED NO_DEFAULT_PATH NO_CMAKE_FIND_ROOT_PATH)
set(CRSDK_BIN "${SONY_CRSDK_DIR}/external/crsdk")
if(NOT EXISTS "${CRSDK_BIN}")
  set(CRSDK_BIN "${SONY_CRSDK_DIR}/CRSDK/crsdk")
endif()
if(WIN32)
  set(CRSDK_LIB "${CRSDK_BIN}/Cr_Core.lib")
else()
  find_library(CRSDK_LIB Cr_Core PATHS "${CRSDK_BIN}" REQUIRED NO_DEFAULT_PATH)
endif()

if(MINGW)
  # Lớp C++ của SDK theo quy ước MSVC: riêng sdk.cpp build bằng clang rồi ghép vào.
  find_program(CLANGXX NAMES clang++ clang++-18 REQUIRED)
  execute_process(COMMAND ${CLANGXX} -print-resource-dir OUTPUT_VARIABLE CLANG_RES OUTPUT_STRIP_TRAILING_WHITESPACE)
  set(SDK_OBJ "${CMAKE_CURRENT_BINARY_DIR}/sdk.obj")
  add_custom_command(OUTPUT "${SDK_OBJ}"
    COMMAND ${CLANGXX} -target x86_64-pc-windows-msvc -std=c++17 -O2 -w -fno-exceptions -fno-rtti -fno-threadsafe-statics
      -nostdinc++ "-I${CMAKE_CURRENT_SOURCE_DIR}/std-stub" "-I${CLANG_RES}/include" "-I${CRSDK_INCLUDE_ROOT}"
      -DUNICODE -D_UNICODE -c "${CMAKE_CURRENT_SOURCE_DIR}/sdk.cpp" -o "${SDK_OBJ}"
    DEPENDS sdk.cpp sdk.h VERBATIM)
  set_source_files_properties("${SDK_OBJ}" PROPERTIES EXTERNAL_OBJECT TRUE GENERATED TRUE)
  add_executable(ronbooth-sony-helper main.cpp "${SDK_OBJ}")
else()
  add_executable(ronbooth-sony-helper main.cpp sdk.cpp)
  target_include_directories(ronbooth-sony-helper PRIVATE ${CRSDK_INCLUDE_ROOT})
endif()
if(WIN32)
  target_link_libraries(ronbooth-sony-helper PRIVATE ${CRSDK_LIB} ole32)
else()
  target_link_libraries(ronbooth-sony-helper PRIVATE ${CRSDK_LIB})
endif()

set(OUT "${HELPER_OUT}/sony")
add_custom_command(TARGET ronbooth-sony-helper POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E make_directory "${OUT}"
  COMMAND ${CMAKE_COMMAND} -E copy "$<TARGET_FILE:ronbooth-sony-helper>" "${OUT}/"
  COMMAND ${CMAKE_COMMAND} -E copy_directory "${CRSDK_BIN}" "${OUT}/")

if(WIN32)
  add_custom_command(TARGET ronbooth-sony-helper POST_BUILD COMMAND ${CMAKE_COMMAND} -E rm -f "${OUT}/Cr_Core.lib")
  # Driver USB của Sony (Driver.zip trong SDK, đã giải nén) cho nút "Cài driver Sony".
  set(SONY_DRIVER_DIR "" CACHE PATH "Thư mục chứa srcameradriver.inf")
  if(SONY_DRIVER_DIR)
    add_custom_command(TARGET ronbooth-sony-helper POST_BUILD
      COMMAND ${CMAKE_COMMAND} -E make_directory "${OUT}/driver"
      COMMAND ${CMAKE_COMMAND} -E copy "${SONY_DRIVER_DIR}/srcameradriver.inf" "${SONY_DRIVER_DIR}/srcameradriver.cat" "${OUT}/driver/"
      COMMAND ${CMAKE_COMMAND} -E copy_directory "${SONY_DRIVER_DIR}/amd64" "${OUT}/driver/amd64"
      COMMAND ${CMAKE_COMMAND} -E copy_directory "${SONY_DRIVER_DIR}/x86" "${OUT}/driver/x86")
  endif()
  # DLL của SDK cần Visual C++ Runtime; để cạnh chương trình cho máy chưa cài.
  set(VC_RUNTIME_DIR "" CACHE PATH "Thư mục chứa msvcp140.dll, vcruntime140.dll, vcruntime140_1.dll")
  if(VC_RUNTIME_DIR)
    add_custom_command(TARGET ronbooth-sony-helper POST_BUILD
      COMMAND ${CMAKE_COMMAND} -E copy "${VC_RUNTIME_DIR}/msvcp140.dll" "${VC_RUNTIME_DIR}/vcruntime140.dll" "${VC_RUNTIME_DIR}/vcruntime140_1.dll" "${OUT}/")
  endif()
endif()
