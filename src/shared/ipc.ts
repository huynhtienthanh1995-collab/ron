import type { RemoteDrawJob, RemoteInfo } from './remote'
import type { CameraProp, CameraPropKey } from './camera-props'
import type { PresetReply, PrintSetup } from './print-preset'
import type { UsbPrinter } from './printer-drivers'
import type {
  AiResult,
  AiStatus,
  AiWish,
  AlbumStatus,
  BoothEvent,
  LicenseStatus,
  PhoneAlbumStatus,
  PhoneEvent,
  PhoneShots,
  UpdateStatus,
  CameraStatus,
  PrintResult,
  SessionRecord,
  SessionSaveInput,
  Settings,
  ShareInfo,
  Template,
  UploadLink,
  WebAlbumStatus,
  WebLink,
  WebReserve
} from './types'

/** API mà preload đưa ra cho giao diện qua window.ronbooth. */
export interface ManagerRect {
  x: number
  y: number
  width: number
  height: number
}

export interface RonBoothApi {
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
    checkPin(pin: string): Promise<boolean>
    /** Cài đặt vừa bị đổi từ xa: các màn đang mở cần đọc lại. */
    onChanged(cb: () => void): () => void
  }
  events: {
    list(): Promise<BoothEvent[]>
    save(ev: BoothEvent): Promise<BoothEvent>
    remove(id: string): Promise<void>
    current(): Promise<BoothEvent | null>
    setCurrent(id: string): Promise<void>
    resetPrintCount(id: string): Promise<void>
  }
  templates: {
    list(): Promise<Template[]>
    save(t: Template): Promise<Template>
    remove(id: string): Promise<void>
    pickOverlay(): Promise<string | null>
    /** Đọc ảnh overlay thành data URL để vẽ lên canvas. */
    readOverlay(path: string): Promise<string | null>
    /** Chọn nhiều ảnh nền (JPG/PNG) cho phông xanh, chép vào thư mục dữ liệu; trả về đường dẫn mới. */
    pickBackgrounds(): Promise<string[]>
    /** Chọn hình nền màn chờ (JPG/PNG), chép vào thư mục dữ liệu; null nếu bấm huỷ. */
    pickWelcome(): Promise<string | null>
  }
  camera: {
    status(): Promise<CameraStatus>
    connect(): Promise<CameraStatus>
    disconnect(): Promise<void>
    startLiveView(): Promise<void>
    stopLiveView(): Promise<void>
    /** Chụp bằng máy ảnh rời; trả về data URL JPEG. */
    capture(): Promise<string>
    /** Thông số chụp của máy ảnh rời (ISO, khẩu độ, tốc độ, bù sáng, cân bằng trắng). */
    props(): Promise<CameraProp[]>
    setProp(key: CameraPropKey, value: string): Promise<CameraProp[]>
    /** Windows: cài driver USB của Sony đi kèm app, trả về lời nhắn cho người dùng. */
    installSonyDriver(): Promise<string>
    onLiveViewFrame(cb: (dataUrl: string) => void): () => void
    /** App vừa tự dò thấy / mất máy ảnh: trạng thái mới và câu báo cho người dùng. */
    onAutoDetect(cb: (info: { status: CameraStatus; message: string }) => void): () => void
  }
  session: {
    /** Đưa các lượt chụp vào Thùng rác (lấy lại được). Trả về số lượt đã xoá. */
    remove(eventId: string, sessionIds: string[]): Promise<number>
    save(input: SessionSaveInput): Promise<SessionRecord>
    /** Thêm GIF (data URL) ghép từ các ảnh của khung vào lượt đã lưu; null nếu lượt đã bị xoá. */
    addGif(eventId: string, sessionId: string, gif: string): Promise<SessionRecord | null>
    list(eventId: string): Promise<SessionRecord[]>
    openFolder(eventId: string): Promise<void>
    /** Ảnh in của một lượt, thu nhỏ còn cạnh rộng `width` px, dạng data URL (null nếu không có). */
    image(eventId: string, sessionId: string, width: number): Promise<string | null>
    /** GIF ghép từ các ảnh của khung, null nếu lượt không có. */
    gif(eventId: string, sessionId: string): Promise<string | null>
    /** Lưu file CSV báo cáo (hỏi nơi lưu). Trả về đường dẫn đã lưu, null nếu huỷ. */
    exportCsv(fileName: string, csv: string): Promise<string | null>
  }
  printer: {
    list(): Promise<{ name: string; isDefault: boolean }[]>
    print(input: { sessionId: string; eventId: string; copies: number; printerName?: string }): Promise<PrintResult>
    test(printerName?: string, cupsPageSize?: string, strip?: boolean, inches?: [number, number], image?: string, devmode?: string, cupsOptions?: string[]): Promise<PrintResult>
    /** Windows: mở bảng cài đặt của driver; trả về cài đặt đã chọn (không có devmode nếu bấm Cancel). */
    driverSetup(printerName?: string, devmode?: string): Promise<{ printer?: string; devmode?: string; error?: string }>
    /** setup trống: chỉ đọc lại cài đặt trong devmode. Đặt chất lượng in, loại giấy, tràn viền (luôn in một mặt) cho máy in A4. Windows trả về devmode, Mac trả về khổ giấy và cupsOptions. */
    preset(printerName: string | undefined, setup: Partial<PrintSetup>, devmode?: string): Promise<Partial<PresetReply> & { printer?: string; devmode?: string; cupsPageSize?: string; cupsOptions?: string[]; error?: string }>
    /** Máy in đang cắm USB (Mac), kèm đã có driver chưa. */
    usbDevices(): Promise<UsbPrinter[]>
    /** Mở trang tải driver chính hãng theo mã hãng trong PRINTER_DRIVERS. */
    openDriverPage(id: string): Promise<void>
    /** Mở phần cài đặt máy in của hệ điều hành. */
    openSystemSettings(): Promise<void>
    /** Danh sách khổ giấy của driver máy in (CUPS trên macOS, tên khổ giấy trên Windows). */
    pageSizes(printerName?: string): Promise<{ value: string; label: string; isDefault: boolean }[]>
    /** Mac: tên driver của hàng in (vd. "Generic PostScript Printer" là chưa cài driver đúng). */
    model(printerName?: string): Promise<string | null>
  }
  share: {
    info(): Promise<ShareInfo>
    restart(): Promise<ShareInfo>
    urlFor(sessionId: string): Promise<string | null>
    /** Link Google Drive của ảnh lượt chụp (chờ chép và đồng bộ xong, tối đa ~1 phút), null nếu không lấy được. */
    driveLink(sessionId: string, what?: 'gif'): Promise<string | null>
    /** Link trang web tải ảnh (khách dùng 4G), ảnh được đưa lên ở nền. */
    webLink(sessionId: string): Promise<WebLink>
    /** Giữ trước mã trang web để in QR lên ảnh, có cả khi mất mạng. null nếu mã QR không mở trang web hoặc máy chủ không nhận. */
    reserveWeb(): Promise<WebReserve | null>
    webStatus(): Promise<WebAlbumStatus>
    /** Link album cả sự kiện cho khách: trang web khi mã QR mở trang web, không thì link Drive hoặc link tự dán. */
    albumLink(eventId: string): Promise<WebLink & { web: boolean }>
    /** Mật khẩu để tải tất cả ảnh của sự kiện trên web, trống là tắt. Trả về lỗi, hoặc null nếu xong. */
    albumPassword(eventId: string, password: string): Promise<string | null>
    /** Đổi link album trên web, link cũ thôi dùng được. */
    albumRenew(eventId: string): Promise<WebLink>
    /** Mac: mở menu chia sẻ (AirDrop) với ảnh của lượt chụp. */
    airdrop(input: { sessionId: string; eventId: string }): Promise<boolean>
  }
  /** Khách gửi ảnh từ điện thoại qua mã QR (máy chủ chia sẻ phải đang bật). */
  upload: {
    /** Mở một "hộp nhận" mới cho `need` ảnh, trả về địa chỉ để làm mã QR; null nếu máy chủ chia sẻ chưa chạy. */
    start(need: number): Promise<UploadLink | null>
    stop(): Promise<void>
    onPhoto(cb: (dataUrl: string) => void): () => void
    /** Mã QR phải đổi (mất hoặc có lại mạng), hoặc null: khách vừa mở trang hay đang gửi ảnh. */
    onChange(cb: (link: UploadLink | null) => void): () => void
  }
  /** Ảnh app điện thoại gửi lên sự kiện trên web, để in từ máy tính. */
  phoneAlbum: {
    status(): Promise<PhoneAlbumStatus>
    /** Trả về câu báo lỗi hoặc null. */
    login(name: string, password: string): Promise<string | null>
    logout(): Promise<void>
    /** null: phiên đăng nhập đã hết. */
    events(): Promise<PhoneEvent[] | null>
    choose(event: string): Promise<void>
    /** null: phiên đăng nhập đã hết. */
    shots(event: string, want: number): Promise<PhoneShots | null>
    /** Ảnh dạng data URL. */
    image(id: string, size: 'thumb' | 'view' | 'full'): Promise<string>
  }
  /** Hoá trang AI qua máy chủ RonBooth. */
  ai: {
    status(): Promise<AiStatus>
    /** Gửi một ảnh (JPEG data URL) đi hoá trang; chỉ gọi sau khi khách đã đồng ý. */
    draw(photo: string, wish: AiWish): Promise<AiResult>
    /** Link để khách nhập mô tả bằng điện thoại, null nếu không mở được. */
    ask(): Promise<string | null>
    cancel(): Promise<void>
    onWish(cb: (text: string) => void): () => void
  }
  /** Album trên Google Drive / NAS qua thư mục đồng bộ. */
  album: {
    status(): Promise<AlbumStatus>
    /** Chọn thư mục (hộp thoại của hệ điều hành); null nếu huỷ. */
    pickFolder(): Promise<string | null>
    /** Chép ngay mọi ảnh còn thiếu của sự kiện đang chạy. */
    syncNow(): Promise<AlbumStatus>
  }
  /** Bản quyền: dùng thử và kích hoạt key. */
  license: {
    status(): Promise<LicenseStatus>
    startTrial(name: string, phone: string): Promise<LicenseStatus>
    activate(key: string): Promise<{ ok: boolean; reason?: string; status: LicenseStatus }>
    /** Máy này có khoá bí mật để cấp key không (chỉ máy chủ phần mềm). */
    canIssue(): Promise<boolean>
    issue(input: { name: string; machineCode: string; days: number }): Promise<string>
    /** Đăng ký / đăng nhập bằng email qua máy chủ tài khoản. Lỗi thì trả về error. */
    requestCode(email: string): Promise<{ ok: boolean; error?: string }>
    verifyCode(input: { email: string; code: string; name?: string; phone?: string }): Promise<{ ok: boolean; error?: string; status?: LicenseStatus }>
    refresh(): Promise<LicenseStatus>
    logout(): Promise<LicenseStatus>
  }
  /** Cập nhật app từ máy chủ RonBooth. */
  update: {
    status(): Promise<UpdateStatus>
    check(): Promise<UpdateStatus>
    install(): Promise<UpdateStatus>
  }
  /** Hỗ trợ từ xa. */
  remote: {
    info(): Promise<RemoteInfo>
    /** Bật/tắt, cần đúng PIN. Trả về câu báo lỗi hoặc null. */
    setEnabled(on: boolean, pin: string): Promise<string | null>
    /** Bật/tắt riêng phần xem ảnh đã chụp hoặc hình trực tiếp từ xa. */
    setAllow(what: 'photos' | 'live', on: boolean, pin: string): Promise<string | null>
    /** Báo khi có người bắt đầu / thôi xem hình trực tiếp. */
    onWatching(cb: (on: boolean) => void): () => void
    onDraw(cb: (id: number, job: RemoteDrawJob) => void): () => void
    drawDone(id: number, result: { ok: boolean; value: unknown }): Promise<void>
    onHome(cb: () => void): () => void
  }
  /** Trang quản lý trên máy chủ, chỉ mở được ở máy chính. Vùng hiển thị tính theo px của giao diện. */
  manager: {
    /** Trả về câu báo lỗi hoặc null. */
    show(rect: ManagerRect): Promise<string | null>
    move(rect: ManagerRect): Promise<void>
    hide(): Promise<void>
  }
  app: {
    version(): Promise<string>
    platform(): Promise<string>
    setKiosk(on: boolean): Promise<void>
    /** Phím tắt vừa được bấm khi kiosk đang bật: hỏi PIN rồi mới tắt. */
    onKioskOff(cb: () => void): () => void
    quit(): Promise<void>
  }
}

export const IPC = {
  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  settingsCheckPin: 'settings:check-pin',
  eventsList: 'events:list',
  eventsSave: 'events:save',
  eventsRemove: 'events:remove',
  eventsCurrent: 'events:current',
  eventsSetCurrent: 'events:set-current',
  eventsResetPrint: 'events:reset-print',
  templatesList: 'templates:list',
  templatesSave: 'templates:save',
  templatesRemove: 'templates:remove',
  templatesPickOverlay: 'templates:pick-overlay',
  templatesReadOverlay: 'templates:read-overlay',
  cameraStatus: 'camera:status',
  cameraConnect: 'camera:connect',
  cameraDisconnect: 'camera:disconnect',
  cameraStartLive: 'camera:start-live',
  cameraStopLive: 'camera:stop-live',
  cameraCapture: 'camera:capture',
  cameraProps: 'camera:props',
  cameraSetProp: 'camera:set-prop',
  cameraSonyDriver: 'camera:sony-driver',
  cameraFrame: 'camera:frame',
  cameraAuto: 'camera:auto',
  sessionSave: 'session:save',
  sessionAddGif: 'session:add-gif',
  sessionGif: 'session:gif',
  shareAirdrop: 'share:airdrop',
  templatesPickBackgrounds: 'templates:pick-backgrounds',
  templatesPickWelcome: 'templates:pick-welcome',
  sessionExportCsv: 'session:export-csv',
  sessionList: 'session:list',
  sessionRemove: 'session:remove',
  sessionOpenFolder: 'session:open-folder',
  sessionImage: 'session:image',
  printerList: 'printer:list',
  printerPrint: 'printer:print',
  printerTest: 'printer:test',
  printerDriverSetup: 'printer:driver-setup',
  printerPreset: 'printer:preset',
  printerUsb: 'printer:usb',
  printerDriverPage: 'printer:driver-page',
  printerSystemSettings: 'printer:system-settings',
  printerPageSizes: 'printer:page-sizes',
  printerModel: 'printer:model',
  shareInfo: 'share:info',
  shareRestart: 'share:restart',
  shareUrlFor: 'share:url-for',
  shareDriveLink: 'share:drive-link',
  shareWebLink: 'share:web-link',
  shareReserveWeb: 'share:reserve-web',
  shareWebStatus: 'share:web-status',
  shareAlbumLink: 'share:album-link',
  shareAlbumPassword: 'share:album-password',
  shareAlbumRenew: 'share:album-renew',
  uploadStart: 'upload:start',
  uploadStop: 'upload:stop',
  uploadPhoto: 'upload:photo',
  uploadChange: 'upload:change',
  phoneStatus: 'phone:status',
  phoneLogin: 'phone:login',
  phoneLogout: 'phone:logout',
  phoneEvents: 'phone:events',
  phoneChoose: 'phone:choose',
  phoneShots: 'phone:shots',
  phoneImage: 'phone:image',
  aiStatus: 'ai:status',
  aiDraw: 'ai:draw',
  aiAsk: 'ai:ask',
  aiCancel: 'ai:cancel',
  aiWish: 'ai:wish',
  albumStatus: 'album:status',
  albumPickFolder: 'album:pick-folder',
  albumSyncNow: 'album:sync-now',
  licenseStatus: 'license:status',
  licenseStartTrial: 'license:start-trial',
  licenseActivate: 'license:activate',
  licenseCanIssue: 'license:can-issue',
  licenseIssue: 'license:issue',
  licenseRequestCode: 'license:request-code',
  licenseVerifyCode: 'license:verify-code',
  licenseRefresh: 'license:refresh',
  licenseLogout: 'license:logout',
  updateStatus: 'update:status',
  updateCheck: 'update:check',
  updateInstall: 'update:install',
  settingsChanged: 'settings:changed',
  remoteInfo: 'remote:info',
  remoteSetEnabled: 'remote:set-enabled',
  remoteSetAllow: 'remote:set-allow',
  remoteWatching: 'remote:watching',
  remoteDraw: 'remote:draw',
  remoteDrawDone: 'remote:draw-done',
  remoteHome: 'remote:home',
  managerShow: 'manager:show',
  managerMove: 'manager:move',
  managerHide: 'manager:hide',
  appVersion: 'app:version',
  appPlatform: 'app:platform',
  appSetKiosk: 'app:set-kiosk',
  appKioskOff: 'app:kiosk-off',
  appQuit: 'app:quit'
} as const
