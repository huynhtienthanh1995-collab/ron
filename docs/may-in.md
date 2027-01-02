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

## In báo khổ A4

Máy in ảnh DNP không in được A4, nên cần thêm một máy in A4 thường (phun màu hoặc laser):

1. Cài driver máy in A4 (Brother DCP-T226, DCP-T236, DCP-T530DW: bấm **Trang tải driver** ở cuối trang Máy in), rồi chọn máy ở ô **Máy in khổ A4** trong **Quản trị → Máy in**, bấm **In thử**.
2. **Khung ảnh → Tạo khung**, chọn khổ **A4**. Ảnh khung PNG làm cỡ 2480x3508 px (dọc) hoặc 3508x2480 px (ngang); chọn ảnh xong app tự nhận khổ A4 và tự đặt ô ảnh.
3. Brother DCP-T226, DCP-T236 và DCP-T530DW in thường chừa lề trắng khoảng 3 mm mỗi bên (in được rộng 204 mm trên giấy 210 mm), viền khung sát mép sẽ mất. Có hai cách:
   - Giữ lề trắng: thu nhỏ khung trong **Căn chỉnh khi in** (thử 96%).
   - In tràn viền: cả ba máy đều in tràn viền được khổ A4. Trên Windows bấm **Cài đặt driver…** ở ô Máy in khổ A4, thẻ **Basic**, chọn A4 và bật **Borderless**. Ô này bị mờ thì đổi loại giấy (Media Type) hoặc chất lượng in. Máy phóng ảnh lớn hơn giấy một chút nên mép khung bị cắt nhẹ. Trên Mac (T530DW) chọn khổ giấy có chữ "Borderless".

### In báo nhanh hơn

Ở ô **Máy in khổ A4** chọn được **Chất lượng in** (Nhanh / Thường / Đẹp), **Loại giấy** (giấy thường, giấy in phun, giấy ảnh bóng) và **Viền** (chừa lề trắng hoặc in tràn viền). Các mục lưu riêng cho khung A4 và luôn in một mặt. Nhanh nhất là Nhanh, Giấy thường, Chừa lề trắng.
Brother ghi rõ là một số tổ hợp loại giấy và chất lượng không bật được tràn viền (kể cả T226, T530DW). Khi đó app giữ chừa lề trắng, báo lý do và hiện nút cho các tổ hợp máy chấp nhận. Driver không cho app tự bật thì bấm **Cài đặt driver…**, thẻ **Basic**, bật **Borderless**; app đọc lại và hiện đúng trên ba ô. Nhật ký lần đặt gần nhất nằm ở `in-a4.txt` trong thư mục dữ liệu.
Trên Windows, app đọc lại và báo mục nào driver đã nhận; mục chưa xác nhận được thì chỉnh trong **Cài đặt driver…**. In tràn viền thường chậm hơn in chừa lề.
Trên Mac, app lấy các lựa chọn có trong driver (T530DW qua AirPrint: `cupsPrintQuality`, `MediaType`, `Duplex=None`, khổ `A4` hoặc `A4.Fullbleed`) và gửi kèm từng lệnh in, không đổi mặc định của máy in. Hàng in T530DW trên Mac thường để sẵn in hai mặt, nên chọn một mục để chắc chắn in một mặt.
Cài đặt này không dùng cho khung đã chọn **Máy in riêng** khác với máy ở ô này.

### In song song hai máy A4

Chọn máy thứ nhất ở **Máy in khổ A4**, máy còn lại ở **Máy in A4 thứ 2** (ô này hiện ra sau khi chọn máy thứ nhất). Mỗi máy giữ chất lượng, loại giấy và viền riêng; căn chỉnh khi in dùng chung.
Mỗi tờ là một lệnh in riêng, gửi ra máy ít việc nhất; hai máy cùng rảnh thì luân phiên. Máy tắt, hết giấy, kẹt giấy, hoặc có lệnh in đứng yên quá 4 phút thì tờ mới sang máy kia. Tờ đã nằm trong hàng chờ của máy lỗi không tự chuyển (để không in trùng), nó in tiếp khi máy được sửa.
Màn hình khách báo ảnh in ở máy nào. Khung đã chọn **Máy in riêng** thì chỉ in ra máy đó.

DCP-T226 chỉ nối bằng cáp USB; trang của Brother có mục cho cả Windows và macOS.
DCP-T236 chỉ có driver Windows và Linux trên trang của Brother, không liệt kê macOS. DCP-T530DW có cả Windows và macOS.

Để trống ô Máy in khổ A4 thì khung A4 in ra máy in chính. Nếu máy đó không có khổ A4, app báo lỗi chứ không in ra giấy 4x6.

Mỗi tờ là một lệnh in một bản. Số bản lưu trong cài đặt driver (Copies) không được dùng. Nếu máy phản hồi chậm sau khi đã nhận ảnh thì app không gửi lại tờ đó sang máy kia, chỉ nhắc nhân viên xem máy. Mỗi lần in được ghi vào `in-a4-nhat-ky.txt` trong thư mục dữ liệu.

## Trên Mac

Trên Mac, RonBooth in qua hệ thống in CUPS của macOS (lệnh `lp`), nên chọn được khổ giấy riêng của driver cho từng khung:

1. Cài driver DNP cho macOS, thêm máy in trong System Settings → Printers & Scanners.
2. Trong RonBooth → Khung ảnh → sửa khung dải 2x6 → **Khổ giấy của driver (Mac)**: chọn khổ 4x6 có chữ `div2`
   (tên chính xác tuỳ driver, ví dụ `w288h432-div2`). Khung 4x6 thường chọn khổ 4x6 không có `div2`.
3. Bấm **In thử** ở mục Máy in để kiểm tra.

Muốn xem tên khổ giấy driver hỗ trợ: chạy `lpoptions -p <tên máy in> -l` trong Terminal, xem dòng `PageSize`.

## Giới hạn số tờ in

Đặt trong từng sự kiện ("Giới hạn tờ in"). Khi hết, khách vẫn tải được ảnh qua QR. Nút **Đặt lại số in** nằm ở danh sách sự kiện.
