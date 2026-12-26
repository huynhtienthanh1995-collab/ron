// Khách gửi ảnh từ điện thoại lên booth qua mạng 4G: điện thoại gửi lên đây, booth đang chờ sẵn thì lấy về ngay.
// Bộ nhớ chỉ giữ ảnh tới khi booth báo đã nhận; một bản được ghi vào thư mục khach-gui (guest-files.mjs). Đây là chỗ duy nhất người lạ gửi file
// lên máy chủ được, nên mỗi link chỉ dùng cho một lần mở màn hình của một booth và có giới hạn số ảnh, dung lượng, số lần gửi.
export const PHOTO_MAX = 10e6
/** Booth ngừng hỏi quá lâu (đã rời màn hình, mất mạng) thì link hết hiệu lực. */
const TTL = 90000
/** Giữ một lần hỏi của booth tối đa chừng này, ngắn hơn giới hạn 60 giây của reverse proxy trên NAS. */
const HOLD = 20000
const SLOTS_MAX = 25
/** Số lần gửi tối đa cho một link, kể cả lần hỏng. */
const TRIES_MAX = 100
const MEMORY_MAX = 150e6
const BUSY_PER_BOX = 3
const BUSY_MAX = 10
/** Điện thoại đã thu nhỏ ảnh còn 2400 px; ảnh khổng lồ chỉ có thể do người cố tình gửi để làm treo booth. */
const SIDE_MAX = 5000
const ID_RE = /^[A-Za-z0-9_-]{22}$/

/** Kích thước ghi trong phần đầu của ảnh JPEG, null nếu không phải JPEG hợp lệ. */
export function jpegSize(b) {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null
  let i = 2
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null
    const m = b[i + 1]
    if (m === 0xff) {
      i++
      continue
    }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) }
    if (m === 0xda || m === 0xd9) return null
    i += 2 + b.readUInt16BE(i + 2)
  }
  return null
}

const EXPIRED = [410, { error: 'Mã này đã hết hạn. Hãy quét lại mã trên màn hình quầy chụp.' }]

/** opts: now(), files (nơi giữ lại ảnh), hold (đổi khi kiểm thử). */
export function createInboxes({ now, files, hold = HOLD }) {
  /** mã → { email, machine, title, accent, need, taken, next, photos, keys, tries, busy, opens, active, seen, wake } */
  const boxes = new Map()
  const mine = (b, who) => b.email === who.email && b.machine === who.machine

  function drop(id) {
    const b = boxes.get(id)
    boxes.delete(id)
    b?.wake?.()
  }
  function live(id) {
    const b = boxes.get(id)
    if (b && now() - b.seen > TTL) {
      drop(id)
      return null
    }
    return b ?? null
  }
  function sweep() {
    for (const id of [...boxes.keys()]) live(id)
  }
  const total = (k) => [...boxes.values()].reduce((s, b) => s + (k === 'busy' ? b.busy : b.photos.reduce((x, p) => x + p.data.length, 0)), 0)
  const left = (b) => b.need - b.taken
  const poke = (b) => {
    b.active = true
    b.wake?.()
  }

  return {
    sweep,

    /** Booth mở màn hình nhận ảnh. Mỗi booth chỉ có một link: link của lượt trước hết hiệu lực ngay. */
    open(who, b, look) {
      const id = String(b.id ?? '')
      const need = Math.round(Number(b.need))
      if (!ID_RE.test(id) || !(need >= 1 && need <= SLOTS_MAX)) return [400, { error: 'Yêu cầu không hợp lệ.' }]
      sweep()
      const old = boxes.get(id)
      if (old && !mine(old, who)) return [409, { error: 'Mã này thuộc booth khác.' }]
      for (const [k, x] of [...boxes]) if (k !== id && mine(x, who)) drop(k)
      if (old) old.seen = now()
      else boxes.set(id, { email: who.email, machine: who.machine, ...look, need, taken: 0, next: Math.max(1, Math.round(Number(b.from)) || 1), photos: [], keys: new Set(), tries: 0, busy: 0, opens: 0, active: false, seen: now(), wake: null })
      return [200, { ok: true }]
    },

    close(who, id) {
      const b = boxes.get(id)
      if (b && mine(b, who)) drop(id)
      return [200, { ok: true }]
    },

    /**
     * Booth chờ ảnh tiếp theo. `ack`: số của ảnh cuối đã nhận, để xoá khỏi bộ nhớ; `bad`: ảnh đó booth không mở được,
     * trả lại chỗ cho khách gửi ảnh khác. Trả về { photo } | { active } (khách vừa mở trang hoặc đang gửi) | {} | null (hết hiệu lực).
     */
    async next(who, id, ack, bad) {
      const b = live(id)
      if (!b || !mine(b, who)) return null
      b.seen = now()
      const done = b.photos.filter((p) => p.n <= ack)
      b.photos = b.photos.filter((p) => p.n > ack)
      if (bad && done.length) {
        b.taken--
        void done.at(-1).saved.then(files.drop)
      }
      if (!b.photos.length && !b.active) {
        b.wake?.()
        await new Promise((done) => {
          const wake = () => {
            clearTimeout(t)
            if (b.wake === wake) b.wake = null
            done()
          }
          const t = setTimeout(wake, hold)
          b.wake = wake
        })
        if (boxes.get(id) !== b) return null
        b.seen = now()
      }
      if (b.photos.length) return { photo: b.photos[0] }
      const { active } = b
      b.active = false
      return active ? { active } : {}
    },

    /** Khách mở trang. */
    view(id) {
      const b = live(id)
      if (!b) return null
      // Vài lần mở đầu tiên tính là khách đang dùng, để booth chưa quay về màn chào.
      if (b.opens++ < 3) poke(b)
      return { title: b.title, accent: b.accent, left: left(b) }
    },

    /** Khách gửi một ảnh. `readBody(max)` chỉ được gọi khi còn nhận. `key`: mã riêng của từng ảnh, gửi lại không bị tính hai lần. */
    async put(id, key, length, readBody) {
      const b = live(id)
      if (!b) return EXPIRED
      const ok = () => [200, { left: left(b) }]
      if (b.keys.has(key)) return ok()
      if (left(b) <= 0) return [409, { error: 'Đã đủ ảnh. Mời bạn xem trên màn hình quầy chụp.', left: 0 }]
      if (length > PHOTO_MAX) return [413, { error: 'Ảnh quá lớn.' }]
      if (++b.tries > TRIES_MAX) return [429, { error: 'Đã gửi quá nhiều lần. Hãy mở lại mã trên màn hình quầy chụp.' }]
      if (b.busy >= BUSY_PER_BOX || total('busy') >= BUSY_MAX || total('bytes') > MEMORY_MAX) return [503, { error: 'Máy chủ đang bận, hãy thử lại sau vài giây.' }]
      b.busy++
      poke(b)
      let body
      try {
        body = await readBody(PHOTO_MAX)
      } finally {
        b.busy--
      }
      if (!body) return [413, { error: 'Ảnh quá lớn.' }]
      // Màn hình có thể đã đóng, hoặc ảnh này đã tới bằng lần gửi khác, trong lúc đang tải lên.
      if (live(id) !== b) return EXPIRED
      if (b.keys.has(key)) return ok()
      if (left(b) <= 0) return [409, { error: 'Đã đủ ảnh. Mời bạn xem trên màn hình quầy chụp.', left: 0 }]
      const size = jpegSize(body)
      if (!size || !size.width || !size.height || Math.max(size.width, size.height) > SIDE_MAX) return [415, { error: 'Ảnh không hợp lệ.' }]
      if (key) b.keys.add(key)
      b.taken++
      // Giao cho booth ngay, không chờ ghi ổ đĩa.
      const saved = files.save(b.title, body, b.email)
      b.photos.push({ n: b.next++, data: body, saved })
      b.wake?.()
      await saved
      return ok()
    }
  }
}
