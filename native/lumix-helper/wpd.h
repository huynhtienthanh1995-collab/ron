// Gửi lệnh PTP qua Windows Portable Devices: driver máy ảnh có sẵn của Windows, không cần cài thêm gì.
#pragma once

#include <memory>

#include "ptp.h"

std::unique_ptr<PtpLink> makeWpdLink();
