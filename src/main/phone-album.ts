import path from 'node:path'
import type { PhoneAlbumStatus, PhoneEvent, PhoneShot, PhoneShots } from '@shared/types'
import { JsonFile } from './store'

interface Saved {
  server?: string
  name?: string
  /** Đã khoá bằng `lock`, chỉ máy này mở được. */
  token?: string
  event?: string
}
interface Deps {
  dataDir: string
  server(): string
  lock(text: string): string
  /** Báo lỗi khi file chép từ máy khác sang. */
  unlock(text: string): string
}
interface RawShot {
  id: string
  at: number
  pic: string
  name?: string
  view?: string
  files: string[]
}

const NO_NET = 'Không kết nối được máy chủ ảnh.'
/** Máy chủ trả tối đa chừng này ảnh mỗi lần (MANAGE_PAGE trong server/albums.mjs). */
const PAGE = 120

export class SignedOut extends Error {}

/**
 * Ảnh mà app điện thoại gửi lên sự kiện trên web (trang /anh), để người ngồi máy tính chọn và in.
 * Dùng cùng tài khoản với app điện thoại, chỉ đọc ảnh, không sửa hay xoá gì trên máy chủ.
 */
export class PhoneAlbum {
  private readonly file: JsonFile<Saved>
  private event = ''
  private known = new Map<string, RawShot>()

  constructor(private readonly deps: Deps) {
    this.file = new JsonFile(path.join(deps.dataDir, 'phone-album.json'), () => ({}))
  }

  status(): PhoneAlbumStatus {
    const s = this.file.read()
    return { signedIn: !!this.token(), name: s.name, event: s.event }
  }

  /** Trả về câu báo lỗi, hoặc null nếu xong. */
  async login(name: string, password: string): Promise<string | null> {
    try {
      const server = this.deps.server()
      const { token } = await this.call<{ token: string }>('login', { name, password, keep: true })
      const old = this.file.read()
      this.file.write({ server, name: name.trim(), token: this.deps.lock(token), event: old.server === server ? old.event : undefined })
      return null
    } catch (e) {
      return (e as Error).message
    }
  }

  async logout(): Promise<void> {
    await this.call('logout', {}).catch(() => undefined)
    this.forget()
  }

  /** Các sự kiện nhận ảnh từ điện thoại, mới nhất trước. Sự kiện của booth đã có ảnh trên máy đó nên không hiện. */
  async events(): Promise<PhoneEvent[]> {
    const { events } = await this.call<{ events: (PhoneEvent & { up?: boolean })[] }>('events')
    return events.filter((e) => e.up).map(({ id, title, count }) => ({ id, title, count }))
  }

  choose(event: string): void {
    this.file.write({ ...this.file.read(), event })
  }

  /** `want` ảnh mới nhất, mới trước (máy chủ xếp ảnh điện thoại cũ trước). Mỗi lần gọi chỉ hỏi danh sách mã, rồi tải chi tiết của ảnh chưa biết hoặc chưa gửi xong ảnh gốc. */
  async shots(event: string, want: number): Promise<PhoneShots> {
    if (event !== this.event) {
      this.event = event
      this.known = new Map()
    }
    const known = this.known
    const page = (skip: number): Promise<{ event: { title: string }; ids: string[]; items: RawShot[] }> => this.call('shots', { event, skip })
    const head = await page(1e9)
    let { ids } = head
    const checked = new Set<string>()
    for (let n = 0; n <= Math.ceil(want / PAGE) + 1; n++) {
      const end = Math.max(0, ids.length - want)
      let i = ids.length - 1
      while (i >= end && (checked.has(ids[i]) || known.get(ids[i])?.files.length)) i--
      if (i < end) break
      const r = await page(Math.max(0, i - PAGE + 1))
      ids = r.ids
      for (const x of r.items) {
        known.set(x.id, x)
        checked.add(x.id)
      }
    }
    const live = new Set(ids)
    for (const id of known.keys()) if (!live.has(id)) known.delete(id)
    const items = ids.slice(-want).reverse().flatMap((id): PhoneShot[] => {
      const x = known.get(id)
      return x ? [{ id, at: x.at, name: x.name ?? '', full: x.files.length > 0 }] : []
    })
    return { title: head.event.title, total: ids.length, items }
  }

  /** Ảnh nhỏ cho lưới, ảnh vừa để xem thử, hoặc ảnh gốc để in (chưa có thì lấy ảnh vừa, cạnh dài 2048). */
  async image(id: string, size: 'thumb' | 'view' | 'full'): Promise<Buffer> {
    const x = this.known.get(id)
    if (!x) throw new Error('Ảnh này không còn trong sự kiện.')
    if (size === 'thumb') return this.download(id, x.pic, 30000)
    const view = x.view ?? x.files[0]
    if (size === 'view' || !x.files.length) return this.download(id, view, 60000)
    return this.download(id, x.files[0], 180000)
  }

  private async download(id: string, name: string, timeout: number): Promise<Buffer> {
    let r: Response
    let body: Buffer
    try {
      r = await fetch(`${this.deps.server()}/a/${encodeURIComponent(id)}/${encodeURIComponent(name)}`, { redirect: 'error', signal: AbortSignal.timeout(timeout) })
      body = Buffer.from(await r.arrayBuffer())
    } catch {
      throw new Error(NO_NET)
    }
    if (!r.ok) throw new Error(r.status === 404 || r.status === 410 ? 'Ảnh này không còn trên web.' : `Lỗi máy chủ (${r.status}).`)
    return body
  }

  private token(): string | null {
    const s = this.file.read()
    // Đổi máy chủ thì không đưa phiên cũ cho máy chủ mới.
    if (!s.token || s.server !== this.deps.server()) return null
    try {
      return this.deps.unlock(s.token)
    } catch {
      return null
    }
  }

  private forget(): void {
    const { token: _, ...rest } = this.file.read()
    this.file.write(rest)
  }

  private async call<T>(name: string, body?: object): Promise<T> {
    const token = name === 'login' ? null : this.token()
    if (name !== 'login' && !token) throw new SignedOut('Hãy đăng nhập lại.')
    let r: Response
    let j: Record<string, unknown> | null
    try {
      r = await fetch(`${this.deps.server()}/api/photos/${name}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Photos ${token}` } : {}) },
        body: body && JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(20000)
      })
      j = (await r.json().catch(() => null)) as Record<string, unknown> | null
    } catch {
      throw new Error(NO_NET)
    }
    if (!j) throw new Error(NO_NET)
    if (r.status === 401 && token) {
      this.forget()
      throw new SignedOut(String(j.error ?? 'Hãy đăng nhập lại.'))
    }
    if (!r.ok) throw new Error(String(j.error ?? `Lỗi máy chủ (${r.status}).`))
    return j as T
  }
}
