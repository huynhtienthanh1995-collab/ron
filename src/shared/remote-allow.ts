import type { RemoteSettings, RemoteWhat } from './types'

// Ba công tắc hỗ trợ từ xa. Bật tại booth cần PIN. Máy chính được bật thay cho máy cùng tài khoản
// và tài khoản có dấu "Máy của công ty" (máy chủ kiểm tra), trừ mục mà người ở booth đã tự tắt: mục đó chỉ bật lại được tại booth.

export const REMOTE_WHAT: RemoteWhat[] = ['enabled', 'photos', 'live']
export const WHAT_NAME: Record<RemoteWhat, string> = { enabled: 'hỗ trợ từ xa', photos: 'xem ảnh từ xa', live: 'xem hình trực tiếp' }

export type RemoteState = Required<Omit<RemoteSettings, 'account'>> & Pick<RemoteSettings, 'account'>

const without = (l: RemoteWhat[], w: RemoteWhat): RemoteWhat[] => l.filter((x) => x !== w)

/**
 * Trạng thái đang có hiệu lực với tài khoản đang đăng nhập. Mục do máy chính bật chỉ có giá trị với đúng tài khoản đó:
 * máy bán lại hoặc đổi tài khoản thì tự tắt, chủ mới phải tự bật bằng PIN.
 */
export function remoteState(s: RemoteSettings | undefined, email: string | undefined): RemoteState {
  const r: RemoteState = {
    enabled: s?.enabled === true,
    photos: s?.photos === true,
    live: s?.live === true,
    byMain: s?.byMain ?? [],
    // Bản cũ không ghi mục này, nhưng "enabled: false" chỉ có khi đã có người bấm tắt.
    refused: s?.refused ?? (s && s.enabled !== true ? ['enabled'] : []),
    account: s?.account
  }
  if (!r.enabled) r.photos = r.live = false
  return email && r.byMain.length && r.account !== email ? dropMain(r) : r
}

/** Tắt mọi mục do máy chính bật (máy đổi tài khoản, hoặc tài khoản không còn là máy của công ty). */
export function dropMain(r: RemoteState): RemoteState {
  const next = { ...r, byMain: [], account: undefined }
  for (const w of r.byMain) next[w] = false
  return next.enabled ? next : { ...next, photos: false, live: false }
}

function apply(r: RemoteState, what: RemoteWhat, on: boolean): RemoteState {
  const next = { ...r, [what]: on, byMain: without(r.byMain, what) }
  return next.enabled ? next : { ...next, photos: false, live: false, byMain: [] }
}

/** Người ở booth bật / tắt (đã nhập đúng PIN). */
export function setAtBooth(r: RemoteState, what: RemoteWhat, on: boolean): RemoteState {
  return { ...apply(r, what, on), refused: on ? without(r.refused, what) : [...without(r.refused, what), what] }
}

/** Máy chính bật / tắt. Lỗi thì ném ra câu báo cho người ở máy chính. */
export function setByMain(r: RemoteState, what: RemoteWhat, on: boolean, email: string): RemoteState {
  if (on && r.refused.includes(what)) throw new Error(`Booth đã tự tắt mục ${WHAT_NAME[what]}, phải bật lại tại booth bằng PIN.`)
  if (what !== 'enabled' && !r.enabled) throw new Error('Booth đang tắt hỗ trợ từ xa.')
  if (r[what] === on) return r
  const next = apply(r, what, on)
  return on ? { ...next, byMain: [...next.byMain, what], account: email } : next
}
