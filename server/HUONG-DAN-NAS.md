# Cài máy chủ tài khoản RonBooth lên Synology DS923+

Máy chủ này lo việc khách đăng ký bằng email (nhận mã 6 số), dùng thử 7 ngày mỗi email, và cấp key.
Bạn quản lý khách ở trang `/admin` (xem danh sách, gia hạn, khoá, thêm máy).

## 1. Cài Container Manager
Package Center → tìm **Container Manager** → Cài đặt.

## 2. Chép thư mục máy chủ lên NAS
1. Giải nén `ronbooth-license-server.zip` (trên Desktop của Mac, trong thư mục Ron Collection).
2. Mở File Station, vào thư mục `docker` (chưa có thì tạo), tạo thư mục con `ronbooth-license`.
3. Kéo toàn bộ file đã giải nén vào `docker/ronbooth-license`. Bên trong phải có thư mục `data` chứa file `private.pem`.
   File `private.pem` là khoá bí mật để ký key: không chia sẻ cho ai.

## 3. Sửa cấu hình
Mở `docker-compose.yml` bằng Text Editor của Synology (hoặc sửa trên Mac trước khi chép), đổi:
- `ADMIN_PASSWORD`: mật khẩu vào trang quản lý khách.
- `SMTP_USER`: địa chỉ Gmail dùng để gửi mã cho khách.
- `SMTP_PASS`: **mật khẩu ứng dụng** của Gmail đó (không phải mật khẩu Gmail thường).
  Tạo ở https://myaccount.google.com/apppasswords (tài khoản phải bật xác minh 2 bước), đặt tên "RonBooth", Google cho một chuỗi 16 ký tự.

## 4. Chạy
Container Manager → **Dự án (Project)** → **Tạo** → Tên `ronbooth-license`, Đường dẫn chọn `docker/ronbooth-license`,
Nguồn: "Dùng docker-compose.yml có sẵn" → Tiếp → Xong. Đợi build xong, trạng thái chuyển sang Đang chạy.
Thử trong mạng nhà: mở `http://<IP-của-NAS>:8787/admin` trên trình duyệt.

## 5. Mở ra Internet (để máy khách ở nơi khác dùng được)
1. **DDNS**: Control Panel → External Access → DDNS → Thêm → Nhà cung cấp Synology, đặt tên ví dụ `ronbooth.synology.me`,
   tích "Get a certificate from Let's Encrypt".
2. **Reverse Proxy**: Control Panel → Login Portal → Advanced → Reverse Proxy → Tạo:
   - Nguồn: HTTPS, Hostname `ronbooth.synology.me`, Cổng `8443`
   - Đích: HTTP, Hostname `localhost`, Cổng `8787`
3. **Chứng chỉ**: Control Panel → Security → Certificate → Settings, gán chứng chỉ `ronbooth.synology.me` cho dịch vụ reverse proxy vừa tạo.
4. **Router**: mở (port forward) cổng `8443` về địa chỉ IP của NAS.
5. Thử từ điện thoại dùng 4G: `https://ronbooth.synology.me:8443/admin`.

Gửi địa chỉ đó cho Claude để gắn vào app RonBooth.

## Cập nhật máy chủ
1. Chép đè các file `.mjs`, `Dockerfile`, `package.json`, `package-lock.json` mới vào `docker/ronbooth-license`.
   Giữ nguyên thư mục `data` và file `docker-compose.yml` đang dùng.
2. Container Manager → Dự án → `ronbooth-license` → Dừng, rồi Hành động → **Xây dựng (Build)** để tạo lại và chạy.
3. Mở `/admin`: thấy hai mục **Khách** và **Booth từ xa** là xong.

## Booth từ xa
Trên booth: Admin → Hệ thống → **Bật hỗ trợ từ xa**, nhập PIN. Booth phải có internet và đã đăng nhập bằng email (mục Bản quyền).
Sau đó mở `/admin` → **Booth từ xa**, bấm vào booth:
- **Tổng quan**: tình trạng, máy in, căn chỉnh, in thử, thông số máy ảnh (ISO, khẩu độ, tốc độ, cân bằng trắng...), cập nhật app.
- **Khung**: thay ảnh PNG, thêm khung, kéo ô ảnh, chọn khung cho sự kiện.
- **Sự kiện**: đổi sự kiện đang chạy, tạo, sửa, xoá.
- **Album**: xem và xoá ảnh khách chụp. Phải bật riêng trên booth: Admin → Hệ thống → **Cho xem ảnh từ xa**.
- **Cài đặt**: xoay/lật hình, chia sẻ QR, Wi-Fi, kiosk, mã PIN, mở lại app.

- **Đổi tên** (nút cạnh tên booth): đặt tên theo địa điểm hoặc tên máy, booth đang tắt cũng đổi được. Tên này hiện ở mọi mục của trang quản lý, không đổi tên trong Windows và không hiện cho khách. Để trống thì hiện lại tên máy tính.

Bốn mục Khung, Sự kiện, Album, Cài đặt và thông số máy ảnh cần booth chạy bản 0.1.10 trở lên.

- Ảnh và file chỉ đi qua bộ nhớ của máy chủ tối đa vài phút, không ghi vào ổ đĩa. Ai có mật khẩu quản lý đều xem được album của booth đã bật.

- Xoá ảnh từ xa (booth 0.1.26 trở lên): trong Album bấm **Chọn ảnh để xoá**, hoặc mở một ảnh rồi bấm **Xoá lượt này**.
  - Trên booth: ảnh vào Thùng rác của máy, lấy lại được tới khi dọn Thùng rác.
  - Trên web: album online và trang tải ảnh của khách bị xoá hẳn, lấy lại từ Thùng rác cũng không đưa lên lại.
  - Bản đã chép sang album Google Drive / thư mục NAS không bị xoá, phải xoá tay ở đó.
- Booth tự gọi ra máy chủ, không cần mở cổng ở nơi đặt booth.
- Lệnh booth chưa nhận trong 2 phút thì tự huỷ. Mỗi lệnh chỉ giao một lần.
- Nhập sai mật khẩu quản lý 8 lần thì địa chỉ mạng đó bị khoá 15 phút.
- Không làm được từ xa: booth mất mạng, app không mở, kẹt giấy, bảng cài đặt driver của Windows, nút xoay chế độ và zoom của máy ảnh, thư mục lưu album.

## Đặt khung, màn hình chờ và màu cho nhiều booth cùng lúc
Mở `/admin` → **Đặt nhiều booth**. Chọn sự kiện, ảnh khung PNG, hình nền màn hình chờ, đánh dấu các booth rồi bấm **Áp dụng**. Kết quả hiện ở từng booth.

- **Màu chủ đạo** đi theo sự kiện: nút và điểm nhấn trên màn hình khách, trang web tải ảnh. App từ 0.1.23 tự đổi chữ sang đen khi màu nhạt; app cũ hơn chỉ có chữ trắng nên màu nhạt được làm đậm hơn.
- Khung cần booth bản 0.1.10 trở lên, hình nền màn hình chờ cần bản 0.1.22 trở lên. Không phải cập nhật app nếu booth đã ở bản này.
- Khung đang có trên booth không bị xoá. Chỉ thay ảnh khung trùng tên khi đánh dấu mục đó.
- Booth mất kết nối vẫn đánh dấu được, khi có mạng lại thì tự áp dụng. Bấm Áp dụng xong là đóng trang được. Khởi động lại máy chủ cũng không mất.
- Đặt lại cho một booth thì cài đặt mới thay cái đang chờ. Mỗi booth có nút **Huỷ**, và **Thử lại** khi bị lỗi.
- Quá ngày hết hạn chờ thì tự bỏ. Khi chọn sửa sự kiện đang chạy, booth đã chuyển sang sự kiện khác thì không đổi.
- Khách đang chụp thì đợi khách chụp xong. App bản cũ: làm phần làm được, hình nền chờ tới khi app được cập nhật.
- Ảnh đang chờ nằm trong `data/dat-san`, tự dọn khi không còn booth nào cần.

## Hình trực tiếp từ booth
Booth cần bản 0.1.13 trở lên. Trên booth: Admin → Hệ thống → **Cho xem hình trực tiếp**, nhập PIN. Sau đó mở `/admin` → **Hình trực tiếp**.

- Khoảng 5 hình/giây, còn 3 hình/giây khi khách đang chụp. Mỗi booth tốn chừng 1 đến 2 Mbps tải lên khi có người xem, không ai xem thì không gửi.
- Máy chủ chỉ giữ khung hình mới nhất trong bộ nhớ, không ghi lại. Mỗi lần xem có ghi vào nhật ký thao tác.
- Góc trên bên phải màn hình booth hiện biểu tượng máy ảnh nhỏ khi có người xem. Trang tự dừng sau 30 phút.

## Bật hỗ trợ từ xa cho máy phụ ngay từ máy chính
Booth cần bản 0.1.16 trở lên và đã đăng nhập bằng email. Không phải nhập PIN tại booth.

1. Mở `/admin` bằng trình duyệt → **Khách**, tìm tài khoản của công ty, bấm **Máy của công ty**. Làm một lần cho mỗi tài khoản (booth cùng tài khoản với máy chính thì không cần).
2. Trên máy chính: RonBooth → Admin → **Quản lý** → **Booth từ xa**. Booth chưa bật hiện ở đầu trang sau khoảng 1 phút, bấm **Bật hỗ trợ từ xa**.
3. Mở booth đó, phần **Quyền xem từ xa**, bật thêm **xem ảnh** hoặc **xem hình trực tiếp**.

- Chỉ bật được từ app trên máy chính. Vào trang bằng mật khẩu thì không bật thay booth được.
- Mục nào người ở booth đã tắt thì chỉ bật lại được tại booth, bằng PIN.
- Tài khoản mới đăng ký luôn chưa có dấu này. Đừng đánh dấu tài khoản ngoài công ty. Bán hoặc cho lại máy thì bỏ dấu, hoặc đăng xuất tài khoản trên máy đó: các mục máy chính đã bật sẽ tự tắt.

## Tổng quan sự kiện
Mở `/admin` → **Tổng quan sự kiện** để xem số lượt chụp, ảnh, tờ in, GIF của từng sự kiện, cộng tất cả booth và riêng từng booth. Chỉ cần booth bật **Hỗ trợ từ xa** và dùng bản mới; mục này không có ảnh của khách.

- Các booth cùng tài khoản, chạy sự kiện **cùng tên và cùng ngày** thì được cộng chung. Nếu tên hoặc ngày khác nhau thì hiện thành hai sự kiện.
- Bấm **Hôm nay**, **Hôm qua** hoặc chọn một ngày để xem số riêng của ngày đó (giờ Việt Nam). **Cả sự kiện** là tổng mọi ngày.
  - Booth cần bản 0.1.31 trở lên. Cập nhật xong thì xem được cả các ngày trước. Booth chưa cập nhật hiện dấu – và không được cộng vào tổng của ngày.
  - Tờ in lại vào hôm sau tính cho hôm sau. Tờ đã in trước khi lên bản 0.1.31 tính theo ngày chụp.
  - Bấm **Báo cáo** ở từng booth để xem theo khung ảnh và theo giờ, giống mục Báo cáo trong Admin của booth, chọn được ngày. Booth phải đang có mạng.
  - Booth gửi tối đa 60 ngày gần nhất có khách của mỗi sự kiện.
- Booth mất kết nối vẫn giữ số ở lần kết nối cuối, có ghi rõ giờ.
- Xoá ảnh trong album của booth thì số của lượt đó cũng mất, giống mục Báo cáo trong Admin.

## Mở trang quản lý ngay trong app (máy chính)
1. Trên máy của bạn: RonBooth 0.1.11 trở lên, Admin → Bản quyền, đăng nhập bằng email và xem **Mã máy**.
2. Mở `/admin` bằng trình duyệt → **Khách**, tìm đúng mã máy đó, bấm **đặt làm máy chính**.
3. Trong app, rời Admin rồi vào lại: có mục **Quản lý**, không cần mật khẩu quản lý.

- Quyền gắn với từng máy, không phải cả tài khoản. Bấm **máy chính (bỏ)** là máy đó bị chặn ngay.
- Đăng xuất rồi đăng nhập lại email trên máy đó thì phải đặt lại.
- Đổi Gmail gửi mã, mật khẩu và chọn máy chính chỉ làm được khi mở bằng trình duyệt với mật khẩu.
- Ai vào được Admin trên máy chính đều quản lý được khách, nên đặt PIN riêng cho máy này.

## Công ty mua phần mềm
Mở `/admin` bằng trình duyệt → **Công ty mua**.

1. **Thêm công ty**: tên, email người quản trị, số máy, dung lượng ảnh. Trang hiện mật khẩu tạm một lần, chép gửi cho họ cùng địa chỉ `/cong-ty`.
2. **Thêm tài khoản booth**: email mà booth của họ dùng để đăng nhập, chưa đăng ký cũng thêm được. Một email dùng được cho nhiều máy.
3. Đặt hạn bản quyền. Chưa đặt thì mỗi tài khoản theo hạn riêng của nó (dùng thử hoặc đã mua).

- Người quản trị công ty chỉ thấy booth, sự kiện, ảnh của công ty họ. Họ không gia hạn, thêm hay gỡ máy, thêm tài khoản hay tăng dung lượng được.
- **Máy của công ty** ở mục Khách là máy của chính bạn, không dùng cho công ty mua.
- Khoá công ty: người quản trị bị thoát, booth của họ ngừng dùng được khi có mạng. Link ảnh đã phát vẫn mở được.
- Hết dung lượng: chỉ công ty đó ngừng đưa ảnh lên, booth quay về mã QR trong Wi-Fi.
- Bạn vẫn xem được ảnh của công ty mua từ `/admin`. Mỗi lần mở album hoặc hình trực tiếp có ghi vào nhật ký mà công ty đó xem được. Mở thẳng thư mục bằng File Station thì không ghi.
- Ảnh khách gửi từ điện thoại của họ nằm riêng trong `data/khach-gui/Công ty mua/<tên công ty>/`.
- Thêm tài khoản đã có album thì trang hỏi có cho công ty xem album cũ không. Chọn không thì họ chỉ thấy album tạo từ lúc thêm; sự kiện đang chạy dở có album từ trước nên cũng ẩn. Album cũ vẫn tính vào dung lượng.
- Ảnh còn trong máy booth thì ai điều khiển booth đó đều xem được. Bán hoặc chuyển máy đã dùng thì xoá sự kiện và ảnh cũ trên máy trước.
- Tài khoản đã thuộc một công ty thì không chuyển sang công ty khác được, vì ảnh cũ đi theo tài khoản.
- Nhật ký nằm trong `data/nhat-ky-cong-ty`.

## Trang web tải ảnh cho khách
Booth cần bản 0.1.17 trở lên, có internet và đã đăng nhập bằng email. Khách quét mã QR là mở được trang tải ảnh bằng 4G.

1. Mở `/admin` → **Khách**, bấm **Máy của công ty** cho tài khoản của booth (nếu chưa). Tài khoản khác không đưa ảnh lên NAS được.
2. Booth bản 0.1.19 trở lên tự chuyển sang **Trang web tải ảnh** trong vài phút, một lần duy nhất, kể cả booth đang dùng Google Drive hoặc Wi‑Fi. Đổi sang cách khác sau đó thì booth giữ nguyên lựa chọn mới. Booth đang tắt chia sẻ QR thì không bị đổi.
3. Booth bản 0.1.17 và 0.1.18: mở `/admin` → **Booth từ xa**, bấm **Dùng trang web tải ảnh cho mọi booth**. Chỉ các booth đang kết nối và đã bật hỗ trợ từ xa nhận được lệnh.

Đổi riêng từng booth, hoặc đổi số ngày giữ ảnh: Admin → Chia sẻ QR trên booth, hoặc `/admin` → Booth từ xa → Cài đặt.

- Ảnh nằm trong `docker/ronbooth-license/data/albums` trên NAS, mỗi lượt chụp một thư mục tên ngẫu nhiên. Ảnh không tự xoá, kể cả ảnh đã đưa lên trước bản 0.1.21. Muốn tự xoá sau một số ngày thì đặt ở mục Chia sẻ QR của booth (từ 0.1.21), chỉ áp dụng cho lượt chụp mới.
- Đừng xoá hay đổi tên thư mục trong `data/albums` bằng File Station; muốn xoá một lượt thì xoá trong Admin của booth.
- **Tải tất cả ảnh của sự kiện:** mở `/admin` → **Ảnh trên web**, bấm **Đặt mật khẩu tải tất cả** (hoặc trên booth 0.1.21: Admin → Sự kiện → Sửa). Trang album khi đó có nút **Tải tất cả ảnh**, ai có mật khẩu thì tải được. File zip chia thành từng phần khoảng 500 MB, gồm `anh-in`, `anh-dong` (GIF) và `anh-le` (từng tấm). Xem album và lưu từng ảnh vẫn không cần mật khẩu.
- Mỗi lượt có một link ngẫu nhiên, không có trang nào liệt kê. Ai có link thì xem được, nên khách gửi link cho ai là người đó xem được.
- Booth mất mạng vẫn hiện mã QR, ảnh tự lên khi có mạng lại, kể cả sau khi mở lại app.
- Xoá ảnh trong Admin của booth thì ảnh trên web cũng bị xoá.
- Khi chọn **Trang web tải ảnh**, mã QR **Album cả sự kiện** (màn xem ảnh đã chụp) cũng mở trang web, thay cho Google Drive. Ai có link album đều xem được ảnh của mọi khách. Trong Admin → Sự kiện có thể ẩn mã này, chép link gửi chủ tiệc, hoặc đổi link (cần booth và máy chủ 0.1.18 trở lên).
- Album chỉ có các lượt chụp đã đưa lên web. Mỗi booth có album riêng cho sự kiện của nó.
- Khi chọn **Trang web tải ảnh**, mã QR **Quét mã để gửi ảnh** (khách in ảnh từ điện thoại) cũng mở trang web, khách dùng 4G gửi được (cần booth và máy chủ 0.1.20 trở lên). Link chỉ dùng cho lần mở màn hình đó. Ảnh khách gửi được giữ trong `docker/ronbooth-license/data/khach-gui/<tên sự kiện>/`, đặt tên theo ngày giờ, kể cả khi khách huỷ giữa chừng. Thư mục này không mở được từ web. Xoá lượt chụp trong Admin không xoá ảnh ở đây, cần xoá thì dùng File Station. Booth mất mạng thì màn hình tự đổi sang mã trong Wi‑Fi.
- Trên iPhone, khách bấm **Lưu tất cả ảnh** rồi chọn **Lưu hình ảnh** để ảnh vào ứng dụng Ảnh. Trang web không được phép tự ghi thẳng vào thư viện ảnh.

### Trang quản lý ảnh sự kiện
Mở `/anh` trên địa chỉ máy chủ hoặc trên tên miền trang ảnh của khách.

- **Tài khoản chính:** tên đăng nhập `admin`, mật khẩu là mật khẩu quản lý. Xem, tải, xoá ảnh trên web của mọi sự kiện. Đăng nhập ở đây chỉ có quyền với ảnh, không vào được `/admin`.
- **Khách:** mở sự kiện, bấm **Tạo tài khoản khách**, rồi gửi tên đăng nhập và mật khẩu cho khách. Khách chỉ xem và tải ảnh của sự kiện đã chọn. Sự kiện chạy nhiều booth có nhiều album, hãy đánh dấu hết các album đó.
- **Lấy link từng sự kiện:** bấm **Chép link album** ở danh sách hoặc trong sự kiện, tài khoản khách cũng có nút này. Ai có link đều xem được album mà không cần đăng nhập.
- **Gửi ảnh chụp thường (không phải booth):** bấm **Tạo sự kiện mới**, rồi **Tải ảnh lên** (JPG, PNG, tối đa 150 MB mỗi ảnh). File gốc giữ nguyên, khách bấm **Tải ảnh gốc** là nhận đúng file đó. Rớt mạng thì trang tự gửi tiếp; lỡ đóng trang thì chọn lại các ảnh cũ, ảnh đã có không bị tải trùng. Máy chủ ngừng nhận ảnh tải lên khi ổ đĩa còn dưới 50 GB, để dành chỗ cho booth.
- **Chụp từ máy ảnh, ảnh tự lên web (bản thử):** mở `/anh` bằng Chrome trên điện thoại Android, vào sự kiện tự tạo, bấm **Chụp từ máy ảnh**, cắm cáp Type-C rồi bấm **Kết nối máy ảnh**. Viết cho Sony A7 IV và Lumix S5IIX, cách đặt máy ảnh có ghi ngay trên trang. Trang chỉ gửi JPEG. Phải để màn hình sáng và mở trang. Rớt mạng thì ảnh nằm chờ trong điện thoại, có mạng lại thì tự lên. Ảnh chụp lúc rút cáp chỉ có trên thẻ nhớ. iPhone không dùng được phần này. Lỗi thì bấm **Chép nhật ký khi gặp lỗi** và gửi lại.
- **Khách tải tất cả hoặc xoá ảnh (chỉ sự kiện tự tạo):** trong link album có nút **Tải tất cả ảnh** và **Chọn ảnh**. Bấm **Chọn ảnh** để đánh dấu vài ảnh rồi tải hoặc xoá, bấm lại vào ảnh để bỏ chọn. Tải và xoá đều hỏi mật khẩu. Mật khẩu có sẵn là `123456`; tài khoản chính và nhân viên đổi cho từng sự kiện bằng nút **Mật khẩu cho khách**. Nhập sai 20 lần thì album khoá phần này 15 phút. Ảnh khách xoá nằm trong Thùng rác, ghi rõ **Khách xoá**. Album của booth vẫn dùng mật khẩu đặt trên booth, và khách không xoá được ảnh.
- **Album tự hiện ảnh mới:** khách mở link album rồi để nguyên, khoảng 10 giây trang tự hỏi ảnh mới một lần (mở lâu thì thưa hơn, tắt màn hình thì dừng). Ảnh mới nằm ngoài màn hình thì có nút **Có … ảnh mới**.
- **Khách tải tất cả ảnh trên điện thoại:** ảnh gốc vào thẳng máy, không qua file zip. iPhone (iOS 17 trở lên, mở bằng Safari) chia từng đợt khoảng 200 MB, mỗi đợt khách bấm nút rồi chọn **Lưu … hình ảnh**. iPhone có thêm lựa chọn **Ảnh nhẹ 2048px**, ít đợt hơn nhiều; dùng bản xem có sẵn nên NAS không phải thu nhỏ lại. Android tự tải lần lượt. Dừng giữa chừng thì mở lại album, bấm **Tải tất cả ảnh** để lưu tiếp phần còn lại. Máy tính vẫn tải file zip.
- **Album là một trang cuộn dài:** cuộn tới đâu ảnh hiện tới đó. Ảnh giữ nguyên tỉ lệ và xếp sát nhau. Bấm **Ẩn giờ chụp trong album** trong sự kiện để bỏ dòng giờ dưới mỗi ảnh cho gọn, bấm lại để hiện.
- **Nhân viên:** vào **Tài khoản**, bấm **Tạo tài khoản**, chọn loại **Nhân viên**. Nhân viên tạo sự kiện, tải lên và xoá ảnh chụp thường của mọi sự kiện loại này; không thấy ảnh booth, không tạo được tài khoản.
- **Freelancer:** chọn loại **Freelancer** rồi đánh dấu các sự kiện được giao. Họ chỉ thấy các sự kiện đó, kể cả trong app điện thoại; tải ảnh lên và xoá ảnh (vào Thùng rác) được, không tạo, đổi tên, xoá sự kiện hay đổi mật khẩu khách. Bấm **Sửa** để giao thêm hoặc bỏ bớt, có hiệu lực ngay.
- **Thùng rác:** ảnh xoá ở đây giữ 30 ngày rồi mới mất hẳn, và vẫn chiếm chỗ trên ổ đĩa tới lúc đó; dọn ngay thì vào **Thùng rác**. Ảnh trên máy booth không bị xoá. Xoá từ booth hoặc từ mục Booth từ xa thì ảnh trên web mất hẳn ngay.
- Ảnh của công ty mua phần mềm không hiện ở trang này, xem ở `/admin`.
- Xoá tài khoản khách không làm hỏng link ảnh khách đã lưu: ai có link album hoặc link ảnh vẫn mở được như trước.

### Dùng tên miền riêng cho trang ảnh
1. Trỏ tên miền phụ (vd. `anh.tenmien.vn`) về NAS, thêm chứng chỉ và một reverse proxy cho tên miền đó về cùng cổng `8787`. Reverse proxy phải giữ nguyên header Host (mặc định của Synology).
2. Mở `/admin` bằng trình duyệt → **Khách**, nhập tên miền ở ô **Tên miền trang ảnh của khách**, bấm **Kiểm tra và lưu**. Cổng khác 443 thì ghi kèm, vd. `anh.tenmien.vn:8443`.

Tên miền này chỉ mở trang ảnh và trang `/anh`, không mở trang quản lý `/admin`. Booth tự dùng tên miền mới từ lượt chụp sau, không cần cập nhật app. Mã QR đã phát trước đó vẫn mở được.

- Ổ đĩa NAS còn dưới 100 GB thì trang quản lý hiện lời nhắc. Còn dưới 5 GB thì máy chủ ngừng nhận ảnh, booth quay về mã QR trong Wi-Fi.

## Sao lưu
Thư mục `data` chứa `db.json` (danh sách khách), `private.pem`, ảnh trên web (`albums`, `album-events`) và ảnh khách gửi (`khach-gui`). Bật Hyper Backup hoặc Snapshot cho thư mục `docker`.

## Lấy ảnh từ Google Drive

Ở trang `/anh`, mở sự kiện tự tạo, bấm **Lấy từ Google Drive** rồi dán link thư mục. Tài khoản chính và nhân viên dùng được, freelancer thì không.

- Muốn dán nhiều link: ở danh sách sự kiện bấm **Dán link Google Drive**, mỗi link một dòng, tối đa 50 link. Mỗi link thành một sự kiện mang tên thư mục, hoặc gộp tất cả vào một sự kiện. Dán nhiều link trong một sự kiện cũng được. NAS tải lần lượt từng sự kiện.
- Lần đầu, tài khoản chính nhập khoá Google (miễn phí) của dự án đã bật Google Drive API: file JSON của service account (nên dùng), hoặc API key. Google hay tạm chặn API key khi tải nhiều ảnh; lúc đó NAS tự đợi từ 5 phút tới 1 giờ rồi tải tiếp, các sự kiện sau cùng đợi. Bấm **Đổi khoá Google** để thay khoá, đổi xong NAS tải tiếp ngay. Khoá lưu trong `data/db.json`, không gửi ra trình duyệt.
- Thư mục phải để quyền **Bất kỳ ai có đường liên kết**. Chỉ lấy JPG, PNG tới 150 MB, kể cả trong thư mục con, tối đa 10.000 ảnh. Ảnh trên Drive không bị đổi.
- NAS tải ở nền: khoá JSON tải hai ảnh cùng lúc và có nghỉ, bị Google chặn thì về từng ảnh một rồi tăng dần; API key luôn tải từng ảnh. Trang hiện tốc độ và thời gian còn lại. Máy chủ khởi động lại thì làm tiếp. **Lấy lại** chỉ tải ảnh mới, không đưa ảnh trong Thùng rác trở lại.

## NAS nóng

Tải Google Drive và quét khuôn mặt chạy nền, có nghỉ giữa các ảnh. CPU nóng tới 80°C thì hai việc này tự nghỉ, nguội xuống 70°C thì làm tiếp. Ở đầu trang `/anh`, tài khoản chính thấy nhiệt độ và nút **Tạm dừng tất cả**; đã tạm dừng thì khởi động lại vẫn dừng tới khi bấm **Chạy tiếp**. Trang báo không đọc được nhiệt độ thì phải tự xem trong DSM. Chụp, in và xem ảnh không bị ảnh hưởng.

## Khách hàng có nhiều sự kiện

Khi tạo hoặc sửa sự kiện, hoặc khi dán link Google Drive, nhập tên khách hàng. Các sự kiện cùng tên khách hàng nằm chung một nhóm ở trang `/anh`.

- **Chép link chung** cho link `/k/<mã>`: ai có link đều xem được mọi sự kiện của khách hàng. Link riêng của từng sự kiện vẫn dùng được. Freelancer và khách có tài khoản không thấy link chung.
- Selfie ở link chung tìm trong mọi sự kiện đang bật tìm khuôn mặt. Tài khoản chính bật cho cả nhóm bằng nút **Bật tìm khuôn mặt**.

## Tìm ảnh theo khuôn mặt

Mặc định tắt. Tài khoản chính mở sự kiện ở trang `/anh`, bấm **Bật** trong ô **Tìm ảnh theo khuôn mặt** và xác nhận khách đã được báo và đồng ý. Khách mở link album, bấm **Tìm ảnh có mặt bạn**, đồng ý rồi gửi selfie.

- Ảnh được quét ngay trên NAS trong một tiến trình phụ, ưu tiên thấp nhất, dùng một nhân CPU và khoảng 350 MB RAM. Tiến trình tự tắt sau một phút hết việc.
- Khách lưu hết các ảnh tìm được bằng một nút, không cần mật khẩu album. iPhone lưu qua bảng chia sẻ, chia từng đợt; Android tải thẳng từng ảnh.
- Selfie chỉ nằm trong bộ nhớ lúc so, không lưu. Dữ liệu khuôn mặt nằm ở `data/albums/<mã>/faces.bin`, bị xoá khi xoá ảnh (kể cả khi mới chuyển vào Thùng rác), khi bấm **Tắt**, và tự xoá sau 30 ngày.
- Khuôn mặt là dữ liệu cá nhân nhạy cảm theo Luật 91/2025/QH15 và Nghị định 356/2025/NĐ-CP.

## Hoá trang AI

Mặc định tắt. Khách chụp xong bấm **Hoá trang bằng AI** ở màn xem lại, chọn nhân vật hoặc tự mô tả, rồi in ảnh AI hay giữ ảnh thường. Chỉ máy tính được bạn đánh dấu mới dùng được, kể cả trong cùng một tài khoản. Máy của công ty mua chưa dùng được.

1. Tạo khoá **trả phí** ở https://aistudio.google.com/apikey. Khoá miễn phí thì Google được dùng ảnh gửi lên để cải thiện sản phẩm.
2. Mở `/admin` bằng trình duyệt → **Khách**, nhập khoá ở ô **Chụp AI hoá trang** và số ảnh tối đa mỗi ngày (tính chung mọi booth). Nên đặt thêm hạn mức chi tiêu ở phía Google.
3. Cũng ở ô đó, đánh dấu từng máy ở **Máy được chụp AI**. Máy mới luôn tắt.
4. Trên booth: Admin → Sự kiện → Sửa → **Hoá trang AI**.

- Khoá nằm trong `data/db.json` trên NAS, không gửi xuống booth. Ảnh gửi đi và mô tả của khách chỉ ở trong bộ nhớ máy chủ, không ghi ra ổ đĩa.
- Dùng Nano Banana 3, ảnh 2K, khoảng 0,05 USD mỗi ảnh (giá tháng 12/2026). Số tiền trên trang quản lý là ước tính.
- Điều khoản Gemini API không cho dùng trong ứng dụng mà người dưới 18 tuổi dễ dùng tới. Booth bắt khách xác nhận mọi người đều từ 18 tuổi, và AI được dặn từ chối ảnh có trẻ em, nhưng không thể chắc chắn hoàn toàn: tiệc có nhiều trẻ em thì tắt mục này.
- Dòng **Ảnh tạo bằng AI** ở góc ảnh mặc định tắt, bật lại theo từng sự kiện. Ảnh gốc vẫn được lưu cùng lượt chụp.
- **Nhân vật đặt riêng** (khách thuê booth đặt trước): `/admin` → **Khách** → **Nhân vật đặt riêng**. Nhập tên, mô tả, tối đa 3 ảnh mẫu tham khảo, tạo ảnh thử trên người mẫu không có thật, rồi đánh dấu nhân vật trong sự kiện. Ảnh nằm trong `data/ai-nhan-vat`.
- Mất mạng thì nút không hiện, booth vẫn chụp và in bình thường.

## RonManager: lịch show, phân công, lợi nhuận
Mở `/show` trên tên miền trang ảnh, đăng nhập bằng `admin` và mật khẩu quản lý. Nhân viên và freelancer dùng chung một tài khoản cho trang ảnh `/anh` và RonManager. Muốn ai xem được lịch thì vào mục Phân công, bấm **Cho xem lịch** ở tài khoản đó và chọn tên trong lịch; họ chỉ thấy show được xếp cho mình. Máy chủ không gửi số tiền, khách hàng và ghi chú riêng cho họ. Tài khoản khách không mở được RonManager.

- **Lịch**: show đã thu đủ tiền có màu xanh lá; thêm, sửa, nhân bản show; báo khi một người bị xếp hai show trùng giờ; chép lịch dạng chữ (không có số tiền) để gửi nhân sự.
- **Phân công**: bảng tuần theo từng người, ai rảnh, ai trùng giờ, show nào chưa có người. Bấm vào show để xếp.
- **Ảnh đại diện**: bấm vào vòng tròn cạnh tên ở mục Phân công để chọn ảnh. Nhân sự tự đổi được ảnh của mình. Ảnh nằm trong `data/so-show/anh`.
- **Lợi nhuận**: doanh thu trừ chi phí từng show và chi phí chung. Show giữ chỗ và đã huỷ không tính. Show được tính vào tháng diễn ra, dù khách trả tiền lúc nào.
- **Công nợ**: các show đã làm mà chưa thu đủ, gộp theo khách hàng.
- **Nhập từ Sheets**: dán các dòng chép từ bảng Google Sheets. Dán lại không bị trùng.
- **Trên điện thoại**: iPhone mở bằng Safari, bấm Chia sẻ → Thêm vào MH chính. Android mở bằng Chrome, bấm menu → Thêm vào màn hình chính.
- Dữ liệu nằm trong `data/so-show`, giữ thêm 60 bản cũ, mỗi ngày có sửa một bản. Xoá nhầm thì bấm **Lấy lại** ngay sau khi xoá.
