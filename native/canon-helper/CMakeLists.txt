# Cấu trúc EDSDK thường gặp:
#   Windows: <dir>/EDSDK/Header, <dir>/EDSDK_64/Library/EDSDK.lib, <dir>/EDSDK_64/Dll/*.dll
#   macOS:   <dir>/EDSDK/Header, <dir>/EDSDK/Framework/EDSDK.framework (có thể nằm trong thư mục Macintosh/)
find_path(EDSDK_INCLUDE EDSDK.h
  PATHS "${CANON_EDSDK_DIR}/EDSDK/Header" "${CANON_EDSDK_DIR}/Header" "${CANON_EDSDK_DIR}/Macintosh/EDSDK/Header"
  REQUIRED NO_DEFAULT_PATH)

add_executable(ronbooth-canon-helper main.cpp)
target_include_directories(ronbooth-canon-helper PRIVATE ${EDSDK_INCLUDE})
set(OUT "${HELPER_OUT}/canon")

if(WIN32)
  find_library(EDSDK_LIB EDSDK PATHS "${CANON_EDSDK_DIR}/EDSDK_64/Library" "${CANON_EDSDK_DIR}/Library" REQUIRED NO_DEFAULT_PATH)
  find_path(EDSDK_DLL_DIR EDSDK.dll PATHS "${CANON_EDSDK_DIR}/EDSDK_64/Dll" "${CANON_EDSDK_DIR}/Dll" REQUIRED NO_DEFAULT_PATH)
  target_link_libraries(ronbooth-canon-helper PRIVATE ${EDSDK_LIB} ole32)
  add_custom_command(TARGET ronbooth-canon-helper POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E make_directory "${OUT}"
    COMMAND ${CMAKE_COMMAND} -E copy "$<TARGET_FILE:ronbooth-canon-helper>" "${OUT}/"
    COMMAND ${CMAKE_COMMAND} -E copy_directory "${EDSDK_DLL_DIR}" "${OUT}/")
elseif(APPLE)
  find_path(EDSDK_FW_DIR EDSDK.framework
    PATHS "${CANON_EDSDK_DIR}/EDSDK/Framework" "${CANON_EDSDK_DIR}/Framework" "${CANON_EDSDK_DIR}/Macintosh/EDSDK/Framework"
    REQUIRED NO_DEFAULT_PATH)
  # Header EDSDK dùng macro __MACOS__ để chọn phần dành cho Mac.
  target_compile_definitions(ronbooth-canon-helper PRIVATE __MACOS__)
  target_link_libraries(ronbooth-canon-helper PRIVATE "${EDSDK_FW_DIR}/EDSDK.framework")
  add_custom_command(TARGET ronbooth-canon-helper POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E make_directory "${OUT}"
    COMMAND ${CMAKE_COMMAND} -E copy "$<TARGET_FILE:ronbooth-canon-helper>" "${OUT}/"
    COMMAND ${CMAKE_COMMAND} -E copy_directory "${EDSDK_FW_DIR}/EDSDK.framework" "${OUT}/EDSDK.framework")
else()
  message(FATAL_ERROR "Canon EDSDK chỉ hỗ trợ Windows và macOS")
endif()
