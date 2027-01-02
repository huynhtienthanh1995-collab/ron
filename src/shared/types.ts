import type { PrintSetup } from './print-preset'
import type { PrintAdjust } from './print-adjust'

// Kiểu dữ liệu dùng chung giữa main process và giao diện.

/** Ô ảnh trong khung, toạ độ tính theo tỉ lệ 0..1 của một dải/khổ in. */
export interface Slot {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Khổ in:
 * - '4x6': một ảnh 4x6 inch (1200x1800 px @300dpi khi dọc).
 * - '2x6': dải 2x6 inch, in hai dải cạnh nhau trên giấy 4x6 rồi máy DNP cắt đôi.
 * - 'A4': 210x297 mm, để in báo trên máy in A4 (máy in ảnh DNP không có khổ này).
 */
export type PaperKind = '4x6' | '2x6' | '5x7' | '6x8' | 'A4'
export type Orientation = 'portrait' | 'landscape'

/** Mã QR tải ảnh in trên tờ ảnh. */
export interface PrintQr {
  /** Góc trên bên trái, tỉ lệ 0..1 của trang thiết kế. */
  x: number
  y: number
  /** Cạnh của ô trắng chứa mã, tính bằng mm trên giấy để biết chắc quét được. */
  mm: number
}

export interface Template {
  id: string
  name: string
  paper: PaperKind
  orientation: Orientation
  /** Màu nền dưới ảnh. */
  background: string
  /** Ảnh PNG trong suốt phủ lên trên (đường dẫn tuyệt đối trên máy), có thể để trống. */
  overlayPath?: string
  slots: Slot[]
  /** Vẽ tên sự kiện và ngày ở dải chân khung khi không có overlay. */
  showCaption: boolean
  /** In mã QR mở trang tải ảnh của đúng lượt chụp (chỉ khi mã QR mở trang web). Trống = không in. */
  qr?: PrintQr
  /** Tên máy in riêng cho khung này (vd. bản sao máy DNP đã bật cắt 2 inch). Trống = máy in mặc định. */
  printerName?: string
  /**
   * Khổ giấy của driver máy in cho khung này (tên CUPS trên macOS, tên khổ giấy trên Windows),
   * vd. khổ 4x6 cắt đôi của DNP. Trống = khổ mặc định của driver.
   */
  cupsPageSize?: string
}

export interface BoothEvent {
  id: string
  name: string
  /** Dòng phụ hiện trên màn chào, vd. "Lễ cưới Minh & Lan". */
  welcomeText: string
  /** Hình nền màn chờ (JPG/PNG trong thư mục dữ liệu). Không có = nền màu chủ đạo. */
  welcomeImagePath?: string
  /** Làm tối hình nền màn chờ, 0..80 (%), mặc định WELCOME_DIM. */
  welcomeDim?: number
  /** Có hình nền thì ẩn tên sự kiện và lời chào (hình đã có sẵn chữ). */
  welcomeHideText?: boolean
  date: string
  templateIds: string[]
  countdownSec: number
  /** Số bản in mặc định mỗi lượt chụp. */
  copies: number
  /** Giới hạn tổng số tờ in của sự kiện, 0 = không giới hạn. */
  printLimit: number
  printCount: number
  accentColor: string
  createdAt: number
  /** Cho khách quét mã QR, gửi ảnh từ điện thoại lên để ghép khung và in. */
  phoneUpload?: boolean
  /** Cho khách xem lại ảnh đã chụp của sự kiện trên màn hình (in lại, lấy lại mã QR). Mặc định bật. */
  guestGallery?: boolean
  /**
   * Link album cả sự kiện (thư mục Google Drive đã chia sẻ "Bất kỳ ai có đường liên kết", album Synology Photos...).
   * Có link thì màn xem ảnh hiện thêm mã QR mở album. Khách cần có internet để mở.
   * Khi mã QR đang mở trang web (share.qrSource = 'web') thì album cũng mở trang web, link này chỉ để dự phòng.
   */
  albumUrl?: string
  /** Hiện mã QR album cả sự kiện cho khách ở màn xem ảnh. Mặc định bật. */
  albumQr?: boolean
  /** albumUrl do app tự lấy từ thư mục Google Drive của sự kiện (đổi tên sự kiện thì app tự cập nhật). */
  albumAuto?: boolean
  /** Số giây hiện to ảnh vừa chụp trước khi chụp tấm tiếp theo (mặc định 2, 0 = không hiện). */
  reviewSec?: number
  /** Màn hình chụp: hiện hình máy ảnh lúc đếm ngược (mặc định bật; tắt thì chỉ thấy số đếm). */
  shootLiveView?: boolean
  /** Màn hình chụp: cắt hình xem trước theo đúng tỉ lệ ô ảnh của khung (mặc định bật). */
  shootCrop?: boolean
  /** Màn hình chụp: phủ phần ảnh khung của ô đang chụp lên hình xem trước để khách canh dáng (mặc định bật). */
  shootFrame?: boolean
  /** Vị trí dải ảnh nhỏ: dưới (mặc định), trên, trái, phải. */
  thumbPosition?: 'bottom' | 'top' | 'left' | 'right'
  /** Màn hình chụp: chớp trắng khi chụp (mặc định bật). */
  shootFlash?: boolean
  /** Màn hình chụp: hiện ảnh nhỏ các tấm đã chụp (mặc định bật). */
  shootThumbs?: boolean
  /** Màn hình chụp: nút Huỷ để khách thoát giữa chừng (mặc định bật). */
  shootCancel?: boolean
  /** Chữ hiện lúc máy đang chụp, sau đếm ngược. Không có = "Cười lên nào!", chuỗi rỗng = tắt. */
  cheeseText?: string
  /** Ảnh PNG hiện lúc máy đang chụp (thay cho chữ). */
  cheeseImagePath?: string
  /** Bộ lọc màu: tắt, cố định một bộ lọc, hoặc cho khách chọn ở màn xem lại. */
  filterMode?: 'off' | 'fixed' | 'guest'
  /** Mã bộ lọc (xem FILTERS) dùng khi cố định, hoặc chọn sẵn khi khách chọn. */
  filter?: string
  /** Làm mịn da 0..10, 0 = tắt. */
  beauty?: number
  /** Cho chỉnh sáng và nhiệt độ màu của ảnh ở màn xem lại (mặc định bật). */
  toneAdjust?: boolean
  /** Cho chỉnh mịn da và trang điểm (son, má hồng) ở màn xem lại (mặc định bật). */
  makeupAdjust?: boolean
  /** Nút "Gửi qua Zalo" ở màn cảm ơn (mặc định bật). */
  zalo?: boolean
  /** Nút AirDrop ở màn cảm ơn (chỉ Mac, mặc định bật). */
  airdrop?: boolean
  /** Phông xanh: tách nền màu và thay bằng ảnh nền. */
  greenScreen?: GreenScreen
  /** Chế độ ảnh động GIF (4 tấm nối nhau) trên màn chào. */
  gifMode?: boolean
  /** Chế độ Boomerang (clip ngắn chạy tới rồi lui) trên màn chào. */
  boomerangMode?: boolean
  /** Chụp theo khung có từ 2 ảnh: ghép thêm các ảnh đó thành một ảnh GIF gửi khách (mặc định bật). */
  frameGif?: boolean
  /** Cho khách hoá trang ảnh bằng AI ở màn xem lại (chỉ booth được máy chủ cho phép, cần internet). */
  aiMode?: boolean
  /** Hoá trang AI: cho khách tự mô tả nhân vật (mặc định tắt, chỉ chọn nhân vật có sẵn). */
  aiFreeText?: boolean
  /** Hoá trang AI: số ảnh AI tối đa mỗi lượt chụp (mặc định AI_TRIES). */
  aiTries?: number
  /** Hoá trang AI: mã các nhân vật hiện ở sự kiện này. Không có = mọi nhân vật có sẵn, không có nhân vật đặt riêng nào. */
  aiPick?: string[]
  /** Hoá trang AI: in dòng "Ảnh tạo bằng AI" ở góc ảnh (mặc định tắt). */
  aiLabel?: boolean
  /** Ảnh PNG trong suốt phủ lên từng khung hình của GIF/Boomerang (logo, tên sự kiện). */
  motionOverlayPath?: string
}

export type CameraDriverKind = 'webcam' | 'canon' | 'sony' | 'lumix' | 'gphoto2'

/** Máy in cho một loại khung. */
export interface PrinterChoice {
  name?: string
  /** Khổ giấy của driver. */
  cupsPageSize?: string
  /** Windows: cài đặt driver đã lưu (DEVMODE, base64), vd. bật "2inch cut" chỉ cho khung dải. */
  devmode?: string
  /** Mac: tuỳ chọn driver đã lưu cho lệnh lp, vd. "cupsPrintQuality=Draft". */
  cupsOptions?: string[]
  /** Cài đặt in đã chọn trong app và được driver nhận (máy in A4), để hiện lại trên giao diện. */
  setup?: Partial<PrintSetup>
}

export type RemoteWhat = 'enabled' | 'photos' | 'live'

/** Các công tắc hỗ trợ từ xa, xem remote-allow.ts. */
export interface RemoteSettings {
  enabled: boolean
  /** Cho xem ảnh đã chụp từ xa (công tắc riêng, mặc định tắt). */
  photos?: boolean
  /** Cho xem hình máy ảnh trực tiếp từ xa (công tắc riêng, mặc định tắt). */
  live?: boolean
  /** Mục do máy chính bật, và tài khoản lúc bật. */
  byMain?: RemoteWhat[]
  account?: string
  /** Mục mà người ở booth đã tắt: máy chính không bật lại được. */
  refused?: RemoteWhat[]
}

/** Góc xoay theo chiều kim đồng hồ. */
export type Turn = 0 | 90 | 180 | 270

export interface Settings {
  adminPin: string
  currentEventId: string | null
  camera: {
    driver: CameraDriverKind
    /** deviceId của webcam / thẻ HDMI capture khi dùng driver webcam. */
    webcamDeviceId?: string
    mirrorLiveView: boolean
    /** Xoay hình máy ảnh (máy gắn dọc): áp cho cả hình xem trước và ảnh chụp. */
    rotate?: Turn
    /** Góc xoay thêm cho riêng hình xem trước, app tự nhận từ thẻ xoay của ảnh vừa chụp (máy ảnh rời gắn dọc). */
    previewTurn?: Turn
    /** Góc xoay hình xem trước do người dùng tự chọn, thay cho góc tự nhận. Không ảnh hưởng ảnh chụp. Trống = tự động. */
    liveRotate?: Turn
    /** Tự dò máy ảnh cắm qua USB, chọn đúng cách kết nối và kết nối luôn (mặc định bật). */
    autoDetect?: boolean
  }
  printer: {
    /** Máy in chính: khung 4x6 (không cắt). */
    name?: string
    /** Khổ giấy của driver cho máy in chính. */
    cupsPageSize?: string
    /** Windows: cài đặt driver đã lưu cho máy in chính. */
    devmode?: string
    enabled: boolean
    /**
     * Máy in thứ 2 cho khung dải 2x6 (cắt đôi): bản sao máy DNP đã bật cắt, hoặc cùng máy nhưng khổ "div2" trên Mac.
     * Trống = khung dải in ra máy in chính.
     */
    strip?: PrinterChoice
    /** Máy in cho khổ 5x7, 6x8 và A4 (thường là máy khác hoặc cuộn giấy khác). Trống = máy in chính. */
    sizes?: { '5x7'?: PrinterChoice; '6x8'?: PrinterChoice; A4?: PrinterChoice }
    /** Máy in A4 thứ 2: có chọn thì tờ A4 được chia cho cả hai máy, mỗi máy giữ cài đặt driver riêng. */
    a4Second?: PrinterChoice
    /** Căn chỉnh khung khi in, riêng cho từng khổ. */
    adjust?: Partial<Record<PaperKind, PrintAdjust>>
  }
  share: {
    enabled: boolean
    port: number
    wifiName: string
    wifiPassword: string
    /**
     * Mã QR từng lượt chụp: 'local' mở trang trên máy này (khách vào cùng Wi‑Fi),
     * 'drive' mở thẳng ảnh trên Google Drive (khách dùng 4G được, cần thư mục album Google Drive và internet),
     * 'web' mở trang tải ảnh trên máy chủ RonBooth (khách dùng 4G được, booth cần đăng nhập và có internet).
     */
    qrSource?: 'local' | 'drive' | 'web'
    /** Đã áp dụng mặc định trang web, hoặc đã có người tự chọn: từ đó app không tự đổi qrSource nữa. */
    webDefault?: boolean
    /** Số ngày giữ ảnh trên trang web, tính từ lúc đưa lên. 0 hoặc trống: không tự xoá. */
    webKeepDays?: number
  }
  /**
   * Album: sau mỗi lượt chụp, chép ảnh vào các thư mục này (thư mục Google Drive trên Mac,
   * thư mục đồng bộ với NAS...). App đồng bộ lo việc đẩy lên mạng.
   */
  album: {
    folders: string[]
    /** Chép cả ảnh gốc từng tấm vào album; tắt thì chỉ chép ảnh in (đã ghép khung). Mặc định bật. */
    originals: boolean
  }
  /** Hỗ trợ từ xa qua trang quản lý trên máy chủ. Mặc định tắt, bật bằng PIN trong Admin > Hệ thống. */
  remote?: RemoteSettings
  /** Giây không thao tác thì quay về màn chào. */
  idleResetSec: number
  kiosk: boolean
}

export interface GreenScreen {
  enabled: boolean
  /** Màu nền cần xoá, dạng #rrggbb. */
  color: string
  /** Độ nhạy 0..100: cao thì xoá rộng hơn quanh màu nền. */
  tolerance: number
  /** Độ mịn viền 0..100. */
  smoothness: number
  /** Ảnh nền (đường dẫn trong thư mục dữ liệu). */
  backgrounds: string[]
  /** Khách chọn nền ở màn xem lại, hoặc tự đổi lần lượt mỗi lượt chụp. */
  pick: 'guest' | 'cycle'
}

/** Tên file GIF ghép từ các ảnh của khung, trong thư mục lượt chụp. */
export const GIF_NAME = 'ronbooth-gif.gif'

export type SessionKind = 'photo' | 'gif' | 'boomerang'

/** Đăng nhập vào ảnh sự kiện trên web (cùng tài khoản với app điện thoại). */
export interface PhoneAlbumStatus {
  signedIn: boolean
  name?: string
  /** Sự kiện mở lần trước. */
  event?: string
}
export interface PhoneEvent {
  id: string
  title: string
  count: number
}
export interface PhoneShot {
  id: string
  at: number
  name: string
  /** Ảnh gốc đã lên đủ; chưa đủ thì mới có ảnh vừa, cạnh dài 2048. */
  full: boolean
}
export interface PhoneShots {
  title: string
  total: number
  /** Mới nhất trước. */
  items: PhoneShot[]
}

export interface SessionSaveInput {
  eventId: string
  templateId: string
  /** Ảnh in (JPEG data URL) hoặc ảnh động (GIF data URL) khi kind là gif/boomerang. */
  composite: string
  photos: string[]
  source?: 'booth' | 'phone'
  kind?: SessionKind
  /** Lượt ảnh in sẽ có thêm GIF, gửi sau bằng session.addGif. */
  gifPending?: boolean
  /** Mã trang web đã in thành QR trên ảnh, lấy từ share.reserveWeb. */
  webId?: string
  /** Mã trên web của các ảnh gửi từ app điện thoại, để biết ảnh nào đã in. */
  phoneShots?: string[]
  /** Tờ 4x6 không khung (templateId trống): chiều của tờ. */
  plain?: Orientation
}

export interface SessionRecord {
  id: string
  eventId: string
  templateId: string
  createdAt: number
  compositeFile: string
  photoFiles: string[]
  printed: number
  /** Số tờ in theo ngày in (YYYY-MM-DD, giờ Việt Nam). Tờ in trước bản 0.1.31 không có ở đây. */
  printDays?: Record<string, number>
  /** Ảnh chụp tại booth hay khách gửi từ điện thoại (lượt cũ không có = booth). */
  source?: 'booth' | 'phone'
  /** Loại lượt: ảnh in (mặc định), GIF hoặc Boomerang. Với ảnh động, compositeFile là file .gif. */
  kind?: SessionKind
  /** GIF ghép từ các ảnh của khung (chỉ lượt ảnh in). Tạo ở nền nên có sau khi lưu lượt chụp vài giây. */
  gifFile?: string
  /** GIF đang được tạo. */
  gifPending?: boolean
  /** Mã trang web tải ảnh của lượt này (có khi mã QR từng mở trang web). */
  webId?: string
  /** Lượt in ảnh từ app điện thoại: mã trên web của từng ảnh. */
  phoneShots?: string[]
  /** Tờ 4x6 không khung: chiều của tờ. */
  plain?: Orientation
}

/** Link trang web của một lượt chụp; không có link thì `note` nói lý do. */
export interface WebLink {
  url: string | null
  note: string | null
  /** Album sự kiện: đã đặt mật khẩu để tải tất cả ảnh. */
  download?: boolean
}

/** Mã trang web giữ trước cho lượt đang chụp, để in thành QR trên ảnh trước khi lưu. */
export interface WebReserve {
  webId: string
  url: string
}

export interface WebAlbumStatus {
  signedIn: boolean
  /** Số lượt chụp chưa gửi xong. */
  waiting: number
  error?: string
  lastOk?: number
}

export interface CameraStatus {
  driver: CameraDriverKind
  connected: boolean
  model?: string
  message?: string
}

export interface ShareInfo {
  running: boolean
  url?: string
  ip?: string
  port?: number
  wifiName?: string
  wifiPassword?: string
}

export interface AlbumStatus {
  folders: string[]
  /** Lần chép gần nhất (ms), null nếu chưa chép lần nào từ khi mở app. */
  lastRun: number | null
  copied: number
  errors: string[]
}

export interface PrintResult {
  ok: boolean
  error?: string
  /** Ghi chú kèm kết quả in thử (vd. app có tự bật được cắt đôi không), hoặc ảnh in ở máy nào khi chia cho hai máy. */
  note?: string
  printCount?: number
  /** Số tờ đã gửi được khi có lỗi giữa chừng. */
  sent?: number
  limitReached?: boolean
}

/** Tình trạng bản quyền của máy. */
export interface LicenseStatus {
  /** unregistered: chưa đăng ký dùng thử; trial: đang dùng thử; expired: hết dùng thử; licensed: đã kích hoạt key. */
  state: 'unregistered' | 'trial' | 'expired' | 'licensed'
  machineCode: string
  name?: string
  phone?: string
  trialDays?: number
  trialEndsAt?: number
  daysLeft?: number
  licensedTo?: string
  /** Ngày hết hạn của key (không có = vĩnh viễn). */
  expiresAt?: number
  /** Email tài khoản đã đăng nhập. */
  email?: string
  /** Máy chính: được mở trang quản lý trong app (máy chủ vẫn kiểm tra lại từng yêu cầu). */
  manager?: boolean
  /** Có máy chủ tài khoản thì đăng ký bằng email; không thì dùng thử tính trên máy. */
  server?: string
}

/** Tình trạng cập nhật app. */
export interface UpdateStatus {
  current: string
  state: 'idle' | 'none' | 'available' | 'downloading' | 'installing' | 'error'
  latest?: string
  notes?: string
  size?: number
  progress?: number
  canInstall?: boolean
  checkedAt?: number
  error?: string
}

/** Số ảnh AI tối đa mỗi lượt chụp khi sự kiện chưa đặt. */
export const AI_TRIES = 2

export interface AiCharacter {
  id: string
  label: string
  /** Trống khi nhân vật đặt riêng chưa có ảnh. */
  image: string
  /** Nhân vật đặt riêng, chỉ hiện ở sự kiện có chọn. */
  own?: boolean
}
/** Nhân vật hiện ở một sự kiện. */
export const aiCharactersFor = (all: AiCharacter[], pick?: string[]): AiCharacter[] => all.filter((c) => (pick ? pick.includes(c.id) : !c.own))

export interface AiStatus {
  ready: boolean
  /** Nhân vật bấm chọn, `image` là ảnh mẫu dạng data URL. */
  characters: AiCharacter[]
  error?: string
}
export type AiWish = { character: string } | { text: string }
/** error null: khách đã huỷ. */
export type AiResult = { image: string } | { error: string | null }

/** Địa chỉ để khách gửi ảnh lên; `web`: trang trên máy chủ, mở được bằng 4G. */
export interface UploadLink {
  url: string
  web: boolean
}
