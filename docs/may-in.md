# Máy in

Chọn máy in trong **Quản trị → Máy in**, bấm **In thử** để kiểm tra.

RonBooth in thẳng không hiện hộp thoại, khổ 4x6 inch (10x15 cm), không lề.

## Máy DNP (DS620, DS-RX1HS, QW410...) và dải 2x6 cắt đôi — Windows

Khung "Dải 2x6" được ghép thành 2 dải giống nhau đặt cạnh nhau trên tờ 4x6. Muốn máy cắt đôi:

1. Cài driver DNP mới nhất.
2. Trong Windows → Printers & scanners, thêm **một bản sao** của máy DNP (Add printer → chọn cùng cổng USB, đặt tên ví dụ `DNP cat doi`).
3. Mở Printing Preferences của bản sao đó: chọn khổ **PC_6x4 (2x6x2)** hoặc khổ 4x6 rồi bật **2 inch cut**.
4. Trong RonBooth → Khung ảnh → sửa khung dải → **Máy in riêng cho khung này**: chọn `DNP cat doi`.

Khung 4x6 thường vẫn in qua máy in chung (không cắt).

## Trên Mac

Trên Mac, RonBooth in qua hệ thống in CUPS của macOS (lệnh `lp`), nên chọn được khổ giấy riêng của driver cho từng khung:

1. Cài driver DNP cho macOS, thêm máy in trong System Settings → Printers & Scanners.
2. Trong RonBooth → Khung ảnh → sửa khung dải 2x6 → **Khổ giấy của driver (Mac)**: chọn khổ 4x6 có chữ `div2`
   (tên chính xác tuỳ driver, ví dụ `w288h432-div2`). Khung 4x6 thường chọn khổ 4x6 không có `div2`.
3. Bấm **In thử** ở mục Máy in để kiểm tra.

Muốn xem tên khổ giấy driver hỗ trợ: chạy `lpoptions -p <tên máy in> -l` trong Terminal, xem dòng `PageSize`.

## Giới hạn số tờ in

Đặt trong từng sự kiện ("Giới hạn tờ in"). Khi hết, khách vẫn tải được ảnh qua QR. Nút **Đặt lại số in** nằm ở danh sách sự kiện.
