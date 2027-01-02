/** Cài đặt in chọn ngay trong app cho máy in A4 (in báo). */
export type PrintQuality = 'fast' | 'normal' | 'high'
export type PrintMedia = 'plain' | 'inkjet' | 'glossy'
export interface PrintSetup {
  quality: PrintQuality
  media: PrintMedia
  /** true = in tràn viền, false = chừa lề trắng. */
  borderless: boolean
}
export type PresetKey = 'borderless' | 'duplex' | 'media' | 'quality'
/** ok = driver đã nhận; refused = driver có nhưng không nhận; none = driver không khai báo mục này. */
export type PresetState = 'ok' | 'refused' | 'none'
export type PresetResult = Partial<Record<PresetKey, PresetState>>

/** Mặc định cho in báo: giấy thường, chừa lề. */
export const DEFAULT_SETUP: PrintSetup = { quality: 'normal', media: 'plain', borderless: false }

export const QUALITY_LABEL: Record<PrintQuality, string> = { fast: 'Nhanh', normal: 'Thường', high: 'Đẹp' }
export const MEDIA_LABEL: Record<PrintMedia, string> = { plain: 'Giấy thường', inkjet: 'Giấy in phun (mờ)', glossy: 'Giấy ảnh bóng' }

/** Loại giấy và chất lượng mà driver cho in tràn viền. */
export interface PresetAlt {
  media: PrintMedia
  quality: PrintQuality
}

export interface PresetReply {
  applied: PresetResult
  /** Windows: cài đặt thật đọc lại từ driver. */
  now?: Partial<PrintSetup>
  alts?: PresetAlt[]
  driver?: string
}

/** Cài đặt hiện trên giao diện: theo driver đọc lại được; không thì chỉ giữ các mục driver đã nhận. */
export function appliedSetup(want: Partial<PrintSetup>, r: PresetReply): Partial<PrintSetup> {
  if (r.now) return r.now
  const a = r.applied
  return {
    ...(a.quality === 'ok' ? { quality: want.quality } : {}),
    ...(a.media === 'ok' ? { media: want.media } : {}),
    ...(a.borderless === 'ok' ? { borderless: want.borderless } : want.borderless ? { borderless: false } : {})
  }
}

export const altLabel = (x: PresetAlt): string => `${MEDIA_LABEL[x.media]}, chất lượng ${QUALITY_LABEL[x.quality]}`

/** Lý do không in tràn viền được và cách làm tiếp. */
function borderlessNote(want: Partial<PrintSetup>, r: PresetReply, mac: boolean): string {
  if (mac) return 'Driver trên Mac không có khổ A4 tràn viền, nên vẫn chừa lề trắng.'
  const cur = want.media && want.quality ? ` với ${altLabel({ media: want.media, quality: want.quality })}` : ''
  if (r.alts?.length) return `Máy in không cho in tràn viền${cur}, nên vẫn chừa lề trắng. Chọn một cách trong các nút ở trên, đúng với giấy đang để trong khay.`
  const generic = /ipp|class driver|microsoft/i.test(r.driver ?? '') ? ` Máy đang dùng driver chung "${r.driver}": nên cài driver của hãng ở cuối trang này.` : ''
  return `App không tự bật được tràn viền với driver này, nên vẫn chừa lề trắng. Bấm Cài đặt driver…, chọn khổ A4, bật Borderless rồi bấm OK. Ô Borderless bị mờ thì đổi loại giấy hoặc chất lượng trong bảng đó.${generic}`
}

/** Câu báo cho người dùng: mục nào đã đặt được, mục nào phải tự chỉnh trong bảng cài đặt driver. */
export function presetNote(want: Partial<PrintSetup>, reply: PresetReply, mac = false): string {
  const r = reply.applied
  const name: Partial<Record<PresetKey, string>> = {
    ...(want.quality ? { quality: `chất lượng ${QUALITY_LABEL[want.quality]}` } : {}),
    ...(want.media ? { media: MEDIA_LABEL[want.media].toLowerCase() } : {}),
    ...(want.borderless === undefined ? {} : { borderless: want.borderless ? 'in tràn viền' : 'chừa lề trắng' }),
    duplex: 'in một mặt'
  }
  const keys = (['quality', 'media', 'borderless', 'duplex'] as PresetKey[]).filter((k) => name[k])
  const done = keys.filter((k) => r[k] === 'ok').map((k) => name[k])
  // Máy không có in hai mặt tự động thì driver không khai báo mục này: không cần người dùng làm gì.
  const noDuplex = r.duplex === 'none'
  const noEdge = want.borderless === true && r.borderless !== 'ok'
  const todo = keys.filter((k) => r[k] !== 'ok' && !(k === 'duplex' && noDuplex) && !(k === 'borderless' && noEdge)).map((k) => name[k])
  return [
    noEdge ? borderlessNote(want, reply, mac) : '',
    done.length ? `Đã đặt: ${done.join(', ')}.` : 'Driver không nhận mục nào.',
    noDuplex ? 'Driver không có mục in hai mặt.' : '',
    todo.length ? `Chưa xác nhận được: ${todo.join(', ')}. ${mac ? 'Driver trên Mac không có lựa chọn này, máy in sẽ dùng mặc định.' : 'Bấm Cài đặt driver… để kiểm tra các mục này.'}` : ''
  ].filter(Boolean).join(' ')
}
