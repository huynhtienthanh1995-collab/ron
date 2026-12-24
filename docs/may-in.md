# Máy in

Chọn máy in trong **Quản trị → Máy in**, bấm **In thử** để kiểm tra.

RonBooth in thẳng không hiện hộp thoại, khổ 4x6 inch (10x15 cm), không lề.

## Máy DNP (DS620, DS-RX1HS, QW410...) và dải 2x6 cắt đôi — Windows

Khung "Dải 2x6" được ghép thành 2 dải giống nhau đặt cạnh nhau trên tờ 4x6. App tự bật tuỳ chọn "2inch cut" của driver
khi in khung dải và tự tắt khi in khung khác, nên một máy DNP dùng chung được cho cả hai:

1. Cài driver DNP mới nhất.
2. RonBooth → Máy in: chọn máy DNP ở **Máy in chính** và **Máy in thứ 2**, khổ giấy `PR (4x6)` (không chọn khổ có "x 2").
3. Bấm **In thử** ở Máy in thứ 2: dòng báo "đã tự bật cắt đôi" nghĩa là driver đã nhận.
4. Nếu báo không tự bật được: trong Windows → Printers & scanners, thêm **một bản sao** của máy DNP
   (cùng cổng USB, đặt tên ví dụ `DNP cat doi`), mở Printing Preferences của bản sao, chọn khổ 4x6 và bật **2inch cut**.
   Sau đó chọn bản sao này ở **Máy in thứ 2**, để khổ giấy là mặc định.

Khi khổ giấy để mặc định: app giữ khổ đang đặt trong driver nếu đúng cỡ khung, không thì tự chọn khổ gần nhất.

## Viền bị cắt sát: căn chỉnh khi in

Trong **Quản trị → Máy in**, mỗi khổ có mục **Căn chỉnh khi in**: phóng to / thu nhỏ khung, dời ngang, dời dọc, và riêng dải 2x6 là
tách hai dải ra khỏi đường cắt. Chỉnh trên hình xem trước rồi bấm **In thử khung này**. Viền mỏng đều thì thu nhỏ khung (thử 96%),
lệch một bên thì dời, chỉ thiếu viền ở giữa thì tách hai dải. Căn chỉnh chỉ áp cho tờ in, ảnh trong album và mã QR giữ nguyên.

## Trên Mac

Trên Mac, RonBooth in qua hệ thống in CUPS của macOS (lệnh `lp`), nên chọn được khổ giấy riêng của driver cho từng khung:

1. Cài driver DNP cho macOS, thêm máy in trong System Settings → Printers & Scanners.
2. Trong RonBooth → Khung ảnh → sửa khung dải 2x6 → **Khổ giấy của driver (Mac)**: chọn khổ 4x6 có chữ `div2`
   (tên chính xác tuỳ driver, ví dụ `w288h432-div2`). Khung 4x6 thường chọn khổ 4x6 không có `div2`.
3. Bấm **In thử** ở mục Máy in để kiểm tra.

Muốn xem tên khổ giấy driver hỗ trợ: chạy `lpoptions -p <tên máy in> -l` trong Terminal, xem dòng `PageSize`.

## Giới hạn số tờ in

Đặt trong từng sự kiện ("Giới hạn tờ in"). Khi hết, khách vẫn tải được ảnh qua QR. Nút **Đặt lại số in** nằm ở danh sách sự kiện.
