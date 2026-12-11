# Cấu trúc Camera Remote SDK thường gặp:
#   <dir>/app/CRSDK/*.h
#   <dir>/external/crsdk/  Cr_Core.lib + Cr_Core.dll (Windows) hoặc libCr_Core.dylib (macOS), kèm thư mục CrAdapter/
find_path(CRSDK_INCLUDE_ROOT CRSDK/CameraRemote_SDK.h PATHS "${SONY_CRSDK_DIR}/app" "${SONY_CRSDK_DIR}" REQUIRED NO_DEFAULT_PATH)
find_library(CRSDK_LIB Cr_Core PATHS "${SONY_CRSDK_DIR}/external/crsdk" REQUIRED NO_DEFAULT_PATH)
set(CRSDK_BIN "${SONY_CRSDK_DIR}/external/crsdk")

add_executable(ronbooth-sony-helper main.cpp)
target_include_directories(ronbooth-sony-helper PRIVATE ${CRSDK_INCLUDE_ROOT})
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
