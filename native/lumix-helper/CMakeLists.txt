# Lumix không cần SDK: app nói chuyện thẳng với driver máy ảnh có sẵn của Windows.
# Bản Mac dùng gphoto2, nên trên Mac và Linux chỉ build phần kiểm thử.
if(WIN32)
  add_executable(ronbooth-lumix-helper main.cpp lumix.cpp wpd.cpp)
  target_link_libraries(ronbooth-lumix-helper PRIVATE ole32 uuid)
  if(MINGW)
    target_link_options(ronbooth-lumix-helper PRIVATE -s -Wl,--no-insert-timestamp)  # build lại ra đúng file cũ
  endif()
  set(OUT "${HELPER_OUT}/lumix")
  add_custom_command(TARGET ronbooth-lumix-helper POST_BUILD
    COMMAND ${CMAKE_COMMAND} -E make_directory "${OUT}"
    COMMAND ${CMAKE_COMMAND} -E copy "$<TARGET_FILE:ronbooth-lumix-helper>" "${OUT}/")
endif()

if(WIN32)
  add_executable(lumix-wpd-check wpd-check.cpp)
  target_link_libraries(lumix-wpd-check PRIVATE ole32 uuid)
  add_test(NAME lumix-wpd COMMAND lumix-wpd-check)
endif()

find_package(Threads REQUIRED)
add_executable(lumix-test test.cpp lumix.cpp)
target_link_libraries(lumix-test PRIVATE Threads::Threads)
add_test(NAME lumix COMMAND lumix-test)

# Chương trình đầy đủ nhưng nối với máy ảnh giả lập, để thử cùng app.
add_executable(ronbooth-lumix-sim main.cpp lumix.cpp)
target_compile_definitions(ronbooth-lumix-sim PRIVATE LUMIX_SIM)
target_link_libraries(ronbooth-lumix-sim PRIVATE Threads::Threads)
