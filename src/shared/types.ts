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
 */
export type PaperKind = '4x6' | '2x6'
export type Orientation = 'portrait' | 'landscape'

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
  /** Tên máy in riêng cho khung này (vd. bản sao máy DNP đã bật cắt 2 inch). Trống = máy in mặc định. */
  printerName?: string
  /**
   * Chỉ dùng trên macOS: khổ giấy CUPS của driver máy in cho khung này,
   * vd. khổ 4x6 cắt đôi của DNP. Trống = khổ mặc định của driver.
   */
  cupsPageSize?: string
}

export interface BoothEvent {
  id: string
  name: string
  /** Dòng phụ hiện trên màn chào, vd. "Lễ cưới Minh & Lan". */
  welcomeText: string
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
   * Có link thì màn cảm ơn và màn xem ảnh hiện thêm mã QR mở album. Khách cần có internet để mở.
   */
  albumUrl?: string
  /** albumUrl do app tự lấy từ thư mục Google Drive của sự kiện (đổi tên sự kiện thì app tự cập nhật). */
  albumAuto?: boolean
}

export type CameraDriverKind = 'webcam' | 'canon' | 'sony' | 'gphoto2'

export interface Settings {
  adminPin: string
  currentEventId: string | null
  camera: {
    driver: CameraDriverKind
    /** deviceId của webcam / thẻ HDMI capture khi dùng driver webcam. */
    webcamDeviceId?: string
    mirrorLiveView: boolean
  }
  printer: {
    name?: string
    enabled: boolean
  }
  share: {
    enabled: boolean
    port: number
    wifiName: string
    wifiPassword: string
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
  /** Giây không thao tác thì quay về màn chào. */
  idleResetSec: number
  kiosk: boolean
}

export interface SessionRecord {
  id: string
  eventId: string
  templateId: string
  createdAt: number
  compositeFile: string
  photoFiles: string[]
  printed: number
  /** Ảnh chụp tại booth hay khách gửi từ điện thoại (lượt cũ không có = booth). */
  source?: 'booth' | 'phone'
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
  printCount?: number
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
