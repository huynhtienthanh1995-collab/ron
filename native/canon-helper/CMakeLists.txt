# Cấu trúc EDSDK thường gặp: <dir>/EDSDK/Header, <dir>/EDSDK_64/Library, <dir>/EDSDK_64/Dll
find_path(EDSDK_INCLUDE EDSDK.h PATHS "${CANON_EDSDK_DIR}/EDSDK/Header" "${CANON_EDSDK_DIR}/Header" REQUIRED NO_DEFAULT_PATH)
find_library(EDSDK_LIB EDSDK PATHS "${CANON_EDSDK_DIR}/EDSDK_64/Library" "${CANON_EDSDK_DIR}/Library" REQUIRED NO_DEFAULT_PATH)
find_path(EDSDK_DLL_DIR EDSDK.dll PATHS "${CANON_EDSDK_DIR}/EDSDK_64/Dll" "${CANON_EDSDK_DIR}/Dll" REQUIRED NO_DEFAULT_PATH)

add_executable(ronbooth-canon-helper main.cpp)
target_include_directories(ronbooth-canon-helper PRIVATE ${EDSDK_INCLUDE})
target_link_libraries(ronbooth-canon-helper PRIVATE ${EDSDK_LIB} ole32)

set(OUT "${HELPER_OUT}/canon")
add_custom_command(TARGET ronbooth-canon-helper POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E make_directory "${OUT}"
  COMMAND ${CMAKE_COMMAND} -E copy "$<TARGET_FILE:ronbooth-canon-helper>" "${OUT}/"
  COMMAND ${CMAKE_COMMAND} -E copy_directory "${EDSDK_DLL_DIR}" "${OUT}/")
