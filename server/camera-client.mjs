// Đọc ảnh từ máy ảnh cắm Type-C vào điện thoại, chạy trong Chrome trên Android (WebUSB). Người chụp bấm máy như thường,
// máy ảnh báo có ảnh mới thì kéo ảnh về. Không chụp hộ, không xoá gì trên thẻ nhớ.
// Mã lệnh PTP của Sony và Panasonic theo thư viện mở libgphoto2 (camlibs/ptp2) và native/lumix-helper.

/**
 * Chạy trong trình duyệt, được nhúng nguyên văn vào trang nên không dùng gì ở ngoài hàm này.
 * o: usb (navigator.usb), onState(trạng thái, chữ), onPhoto(File) được chờ xong mới lấy ảnh tiếp, onSkip(tên file), wait(ms).
 */
export function cameraKit(o) {
  const SONY = 0x054c
  const LUMIX = 0x04da
  const OK = 0x2001
  const BUSY = 0x2019
  const JPEG = 0x3801
  const FOLDER = 0x3001
  const BLOCK = 512 * 1024
  /** Ảnh Sony vừa chụp nằm trong bộ nhớ máy ở số này. Hỏi khi máy chưa báo có ảnh thì máy treo. */
  const SONY_SHOT = 0xffffc001
  /** Hàng đợi ảnh của Lumix: lấy xong file đầu, kể cả RAW, thì file sau mới hiện ra. */
  const LUMIX_SHOT = 0x12345678
  const LUMIX_TARGET = 0x08000091

  const wait = o.wait || ((ms) => new Promise((r) => setTimeout(r, ms)))
  const lines = []
  const t0 = Date.now()
  const log = (s) => {
    lines.push(((Date.now() - t0) / 1000).toFixed(1) + ' ' + s)
    if (lines.length > 400) lines.splice(100, 1)
  }
  const hex = (n) => '0x' + n.toString(16)
  /** `stop`: thử lại cũng vậy, người dùng phải làm gì đó trên máy ảnh hoặc điện thoại. */
  const fail = (text, stop) => Object.assign(new Error(text), { stop })

  let device = null
  let running = null
  let stopping = false
  let link = null

  // ---- Đường truyền PTP qua USB ----
  function limit(promise, ms, what) {
    let timer
    return Promise.race([promise, new Promise((_, no) => (timer = setTimeout(() => no(fail('Máy ảnh không trả lời (' + what + ').')), ms)))]).finally(() => clearTimeout(timer))
  }
  async function open(d) {
    await d.open()
    if (!d.configuration) await d.selectConfiguration(1)
    let found = null
    for (const i of d.configuration.interfaces) {
      for (const a of i.alternates) {
        const end = (type, direction) => a.endpoints.find((e) => e.type === type && e.direction === direction)
        // 6 là lớp "máy ảnh"; ổ đĩa USB là lớp 8, trình duyệt không cho dùng.
        if (!found && a.interfaceClass === 6 && end('bulk', 'in') && end('bulk', 'out')) found = { i: i.interfaceNumber, alt: a.alternateSetting, into: end('bulk', 'in'), out: end('bulk', 'out'), ev: end('interrupt', 'in') }
      }
    }
    if (!found) throw fail('mode', true)
    try {
      await d.claimInterface(found.i)
      if (found.alt) await d.selectAlternateInterface(found.i, found.alt)
    } catch (e) {
      log('nhận cổng: ' + e.message)
      throw fail('Ứng dụng khác trên điện thoại đang giữ máy ảnh. Đóng app Files, Ảnh hoặc app của hãng máy ảnh, rút cáp cắm lại rồi bấm Kết nối.', true)
    }
    let id = 0
    let rest = null
    const size = found.into.packetSize || 512

    async function get(n) {
      for (let zero = 0; zero < 3; ) {
        const r = await limit(d.transferIn(found.into.endpointNumber, n), 20000, 'nhận')
        if (r.status === 'stall') {
          await d.clearHalt('in', found.into.endpointNumber)
          throw fail('Máy ảnh ngắt giữa chừng.')
        }
        if (r.data && r.data.byteLength) return new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength)
        zero++
      }
      throw fail('Máy ảnh trả về gói trống.')
    }
    /** Đọc một gói PTP trọn vẹn. drop: đọc hết rồi bỏ, dùng cho file RAW. */
    async function box(drop) {
      let b = rest || (await get(BLOCK))
      rest = null
      while (b.length < 12) {
        const more = await get(BLOCK)
        const all = new Uint8Array(b.length + more.length)
        all.set(b)
        all.set(more, b.length)
        b = all
      }
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
      const total = v.getUint32(0, true)
      const head = { type: v.getUint16(4, true), code: v.getUint16(6, true), id: v.getUint32(8, true) }
      if (total < 12) throw fail('Máy ảnh trả về gói sai.')
      if (b.length > total) {
        rest = b.slice(total)
        b = b.subarray(0, total)
      }
      const parts = drop ? [] : [b.slice(12)]
      let have = b.length
      let last = b.length
      while (total === 0xffffffff ? last % size === 0 : have < total) {
        const need = total === 0xffffffff ? BLOCK : Math.min(BLOCK, Math.ceil((total - have) / size) * size)
        let c = await get(need)
        if (total !== 0xffffffff && c.length > total - have) {
          rest = c.slice(total - have)
          c = c.subarray(0, total - have)
        }
        have += c.length
        last = c.length
        if (!drop) parts.push(c)
      }
      return { ...head, parts, size: have - 12 }
    }
    async function put(type, code, bytes) {
      const b = new Uint8Array(12 + bytes.length)
      const v = new DataView(b.buffer)
      v.setUint32(0, b.length, true)
      v.setUint16(4, type, true)
      v.setUint16(6, code, true)
      v.setUint32(8, id, true)
      b.set(bytes, 12)
      const r = await limit(d.transferOut(found.out.endpointNumber, b), 10000, 'gửi')
      if (r.status !== 'ok') {
        await d.clearHalt('out', found.out.endpointNumber)
        throw fail('Máy ảnh không nhận lệnh ' + hex(code) + '.')
      }
      const full = found.out.packetSize || 512
      if (b.length % full === 0) await d.transferOut(found.out.endpointNumber, new Uint8Array(0))
    }
    /** Một lệnh PTP: trả về mã trả lời và dữ liệu. x.data gửi đi, x.drop bỏ dữ liệu nhận về. */
    async function run(code, params, x) {
      const { data, drop } = x || {}
      const p = new Uint8Array((params || []).length * 4)
      ;(params || []).forEach((n, i) => new DataView(p.buffer).setUint32(i * 4, n >>> 0, true))
      // Lệnh mở phiên (0x1002) và hỏi tên máy trước đó phải mang số 0.
      await put(1, code, p)
      if (data) await put(2, code, data)
      let got = null
      for (;;) {
        const r = await box(drop)
        // Gói còn sót của lần kết nối trước: bỏ qua.
        if (r.id !== id) {
          log('bỏ gói cũ ' + hex(r.code))
          continue
        }
        if (r.type === 2) got = r
        else if (r.type === 3) {
          id = code === 0x1002 || id ? id + 1 : 0
          return { code: r.code, ok: r.code === OK, parts: got ? got.parts : [], size: got ? got.size : 0 }
        }
      }
    }
    return {
      run,
      /** Như run nhưng ghép dữ liệu thành DataView để đọc số. */
      async read(code, params) {
        const r = await run(code, params)
        const all = new Uint8Array(r.parts.reduce((s, x) => s + x.length, 0))
        let at = 0
        for (const x of r.parts) {
          all.set(x, at)
          at += x.length
        }
        return { code: r.code, ok: r.ok, view: new DataView(all.buffer) }
      },
      /** Sự kiện máy ảnh gửi: đọc cho hết hàng chờ của máy, và báo để dò ảnh ngay. */
      async events(seen) {
        if (!found.ev) return
        try {
          for (;;) {
            const r = await d.transferIn(found.ev.endpointNumber, found.ev.packetSize || 64)
            if (r.status === 'stall') await d.clearHalt('in', found.ev.endpointNumber)
            else if (r.data && r.data.byteLength >= 12) seen(r.data.getUint16(6, true), r.data.byteLength >= 16 ? r.data.getUint32(12, true) : 0)
            else await wait(100)
          }
        } catch (e) {
          /* rút cáp hoặc đã đóng */
        }
      },
      reset: () => limit(d.controlTransferOut({ requestType: 'class', recipient: 'interface', request: 0x66, value: 0, index: found.i }), 5000, 'đặt lại').catch(() => {}),
      fresh: () => {
        id = 0
        rest = null
      }
    }
  }

  // ---- Đọc các gói dữ liệu ----
  const text = (v, at) => {
    if (at >= v.byteLength) return { s: '', end: at + 1 }
    const n = v.getUint8(at)
    let s = ''
    for (let i = 0; i < n && at + 3 + i * 2 <= v.byteLength; i++) {
      const c = v.getUint16(at + 1 + i * 2, true)
      if (c) s += String.fromCharCode(c)
    }
    return { s, end: at + 1 + n * 2 }
  }
  const list16 = (v, at) => {
    const n = v.getUint32(at, true)
    return { all: Array.from({ length: Math.min(n, (v.byteLength - at - 4) >> 1) }, (_, i) => v.getUint16(at + 4 + i * 2, true)), end: at + 4 + n * 2 }
  }
  function deviceInfo(v) {
    let at = text(v, 8).end + 2
    const ops = list16(v, at)
    at = ops.end
    for (let i = 0; i < 4; i++) at = list16(v, at).end
    const maker = text(v, at)
    return { ops: ops.all, maker: maker.s, model: text(v, maker.end).s }
  }
  async function objectInfo(handle) {
    const r = await link.read(0x1008, [handle])
    if (!r.ok || r.view.byteLength < 12) return { code: r.code }
    return { code: r.code, format: r.view.getUint16(4, true), size: r.view.getUint32(8, true), name: r.view.byteLength > 52 ? text(r.view, 52).s : '' }
  }
  const taken = new Set()
  /** Lấy một file về. JPEG thì giao cho trang, loại khác thì đọc cho qua để tới file sau. */
  async function fetchShot(handle, f) {
    const name = f.name || 'anh-' + Date.now() + (f.format === JPEG ? '.jpg' : '')
    const jpeg = f.format === JPEG || /\.jpe?g$/i.test(name)
    const from = Date.now()
    const r = await link.run(0x1009, [handle], { drop: !jpeg })
    log('lấy ' + name + ' loại ' + hex(f.format) + ' ' + hex(r.code) + ', ' + r.size + '/' + f.size + ' byte, ' + (Date.now() - from) + ' ms')
    if (!r.ok) throw fail('Không lấy được ảnh ' + name + ' từ máy ảnh.')
    if (!jpeg) return o.onSkip(name)
    if (r.size < 4 || r.size < f.size) throw fail('Ảnh ' + name + ' về thiếu.')
    // Lumix có thể đưa cùng một ảnh qua cả thẻ lẫn hàng đợi.
    if (f.name && taken.has(name + r.size)) return
    await o.onPhoto(new File(r.parts, /\.jpe?g$/i.test(name) ? name : name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg', lastModified: Date.now() }))
    taken.add(name + r.size)
  }
  async function retryBusy(fn) {
    for (let i = 0; ; i++) {
      const r = await fn()
      if (r.code !== BUSY || i >= 20) return r
      await wait(150)
    }
  }

  // ---- Sony ----
  /** Tìm giá trị hiện tại của các mã trong bảng thông số. Đời máy mới ghi thêm một danh sách giá trị thứ hai. */
  function sonyProps(v, want) {
    const out = {}
    const width = { 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 7: 8, 8: 8, 9: 16, 10: 16 }
    let at = 8
    const skip = (type) => {
      if (type === 0xffff) at += 1 + v.getUint8(at) * 2
      else if (type & 0x4000) at += 4 + v.getUint32(at, true) * (width[type & 0xff] || NaN)
      else at += width[type] || NaN
      if (Number.isNaN(at)) throw new Error('loại lạ ' + hex(type))
    }
    try {
      while (at + 6 < v.byteLength) {
        const code = v.getUint16(at, true)
        const type = v.getUint16(at + 2, true)
        at += 6
        skip(type)
        if (want.includes(code)) out[code] = width[type] === 1 ? v.getUint8(at) : v.getUint16(at, true)
        skip(type)
        const form = v.getUint8(at++)
        if (form === 1) for (let i = 0; i < 3; i++) skip(type)
        if (form === 2) {
          for (let round = 0; round < 2 && at + 2 <= v.byteLength && (!round || v.getUint16(at, true) < 0x200); round++) {
            const n = v.getUint16(at, true)
            at += 2
            for (let i = 0; i < n; i++) skip(type)
          }
        }
      }
    } catch (e) {
      out.trouble = e.message
      // Bảng có kiểu dữ liệu chưa biết: tìm thẳng mã cần đọc (số nguyên 16 bit), để ảnh vẫn về.
      for (let i = 8; i + 10 <= v.byteLength; i++) {
        const code = v.getUint16(i, true)
        if (want.includes(code) && !(code in out) && v.getUint16(i + 2, true) === 4) out[code] = v.getUint16(i + 8, true)
      }
    }
    return out
  }
  async function sony(info) {
    if (!info.ops.includes(0x9201)) throw fail('mode', true)
    const step = async (code, params) => {
      const r = await retryBusy(() => link.read(code, params))
      log('sony ' + hex(code) + ' ' + params.join(',') + ' ' + hex(r.code) + ' ' + r.view.byteLength)
      return r
    }
    const need = async (code, params) => {
      const r = await step(code, params)
      if (!r.ok) throw fail('Máy Sony không cho kết nối (' + hex(r.code) + ').')
      return r
    }
    await need(0x9201, [1, 0, 0])
    await need(0x9201, [2, 0, 0])
    // 300 là bản giao tiếp của máy từ 2020 (A7 IV), 200 là của máy cũ hơn.
    let ready = false
    for (let i = 0; i < 6 && !ready; i++) {
      const r = await step(0x9202, i < 4 ? [300, 1] : [200])
      ready = r.ok && r.view.byteLength > 2
      if (!ready) await wait(200)
    }
    if (!ready) throw fail('Máy Sony không cho kết nối.')
    await need(0x9201, [3, 0, 0])
    const COUNT = 0xd215
    const DEST = 0xd222
    const props = async () => {
      const r = await retryBusy(() => link.read(0x9209, []))
      if (!r.ok) throw fail('Không đọc được trạng thái máy Sony (' + hex(r.code) + ').')
      return sonyProps(r.view, [COUNT, DEST])
    }
    let p = await props()
    log('nơi lưu ' + p[DEST] + ', ảnh chờ ' + p[COUNT] + (p.trouble ? ', bảng: ' + p.trouble : ''))
    // 16: chỉ lưu thẻ, ảnh không gửi ra. 17: cả thẻ và điện thoại. 1: chỉ điện thoại.
    if (p[DEST] === 16) {
      const r = await link.run(0x9205, [DEST], { data: new Uint8Array([17, 0]) })
      for (let i = 0; i < 10 && p[DEST] === 16; i++) {
        await wait(200)
        p = await props()
      }
      log('đổi nơi lưu ' + hex(r.code) + ', máy báo ' + p[DEST])
    }
    let last = -1
    return {
      hint: p[DEST] === 16 ? 'Máy đang chỉ lưu vào thẻ nên ảnh không gửi ra. Trên máy chọn Still Img. Save Dest. là Dest.+Camera.' : p[DEST] === 1 ? 'Máy đang không lưu ảnh vào thẻ nhớ. Nên chọn Still Img. Save Dest. là Dest.+Camera để có bản dự phòng.' : '',
      pause: 400,
      async poll() {
        const now = await props()
        if (now[COUNT] !== last) log('ảnh chờ ' + (now[COUNT] === undefined ? 'không rõ' : hex(now[COUNT])) + (now.trouble ? ', bảng: ' + now.trouble : ''))
        last = now[COUNT]
        if (!(now[COUNT] & 0x8000)) return false
        const f = await objectInfo(SONY_SHOT)
        if (f.code !== OK) {
          log('thông tin ảnh ' + hex(f.code))
          return false
        }
        await fetchShot(SONY_SHOT, f)
        return true
      },
      async close() {}
    }
  }

  // ---- Panasonic Lumix ----
  async function lumix() {
    const bytes = (value) => {
      const d = new DataView(new ArrayBuffer(10))
      d.setUint32(0, LUMIX_TARGET, true)
      d.setUint32(4, 2, true)
      d.setUint16(8, value, true)
      return new Uint8Array(d.buffer)
    }
    const target = async () => {
      const r = await retryBusy(() => link.read(0x940a, [0x08000090]))
      if (r.code === 0x2005) throw fail('mode', true)
      for (let at = 0; r.ok && at + 10 <= r.view.byteLength; at += 8 + r.view.getUint32(at + 4, true)) if (r.view.getUint32(at, true) === LUMIX_TARGET) return r.view.getUint16(at + 8, true)
      return -1
    }
    const handles = async () => {
      const r = await link.read(0x1007, [0xffffffff, 0, 0])
      if (!r.ok || r.view.byteLength < 4) return null
      return Array.from({ length: Math.min(r.view.getUint32(0, true), (r.view.byteLength - 4) >> 2) }, (_, i) => r.view.getUint32(4 + i * 4, true))
    }
    const session = (await link.run(0x9102, [0x00010001])).ok
    const old = await target()
    const st = await link.read(0x1004, [])
    let card = !st.ok
    for (let at = 4; at + 4 <= st.view.byteLength; at += 4) card = card || (st.view.getUint32(at, true) & 0xffff) !== 0
    // S1II và S5IIX thật báo không có thẻ dù trên thẻ có ảnh.
    const known = await handles()
    card = card || Boolean(known && known.length)
    let now = old
    // 0: chỉ thẻ, 1: chỉ điện thoại, 2: cả hai. Không bao giờ tự chọn 1, vì khi đó RAW và ảnh gốc không được ghi vào thẻ.
    if (now !== 2) {
      const r = await retryBusy(() => link.run(0x940b, [0], { data: bytes(2) }))
      now = await target()
      log('đổi nơi lưu 2 ' + hex(r.code) + ', máy báo ' + now)
    }
    const seen = new Set(known || [])
    log('lumix phiên ' + session + ', nơi lưu ' + old + ' > ' + now + ', thẻ ' + card + ', ảnh có sẵn ' + (known ? known.length : 'không rõ'))
    let queue = false
    let scanAt = 0
    let last = 0
    return {
      hint: now === 1 ? 'Máy ảnh đang đặt chỉ gửi ảnh ra ngoài, KHÔNG lưu vào thẻ nhớ. Hãy đổi nơi lưu trên máy ảnh trước khi chụp.' : card ? '' : 'Chưa thấy ảnh nào trên thẻ. Kiểm tra máy ảnh đã lắp thẻ nhớ.',
      pause: 1000,
      event() {
        // Hàng đợi chưa từng có ảnh thì tìm thêm trên thẻ, sau khi đã chờ hàng đợi một lúc.
        if (!queue && !scanAt) scanAt = Date.now() + 4000
      },
      async poll() {
        const f = await objectInfo(LUMIX_SHOT)
        if (f.code !== last) log('hàng đợi ' + hex(f.code))
        last = f.code
        if (f.code === OK) {
          queue = true
          await fetchShot(LUMIX_SHOT, f)
          return true
        }
        // Máy chỉ chịu lưu vào thẻ thì hàng đợi luôn trống: tự dò thẻ, không chờ máy báo.
        if (now === 0 && !scanAt) scanAt = Date.now() + 3000
        if (queue || !known || !scanAt || Date.now() < scanAt) return false
        scanAt = 0
        for (const h of (await handles()) || []) {
          if (seen.has(h)) continue
          const x = await objectInfo(h)
          if (x.code !== OK) continue
          if (x.format === JPEG) await fetchShot(h, x)
          else if (x.format !== FOLDER) o.onSkip(x.name || 'RAW')
          // Chỉ ghi nhớ khi đã lấy xong, để rớt giữa chừng thì lần dò sau lấy lại.
          seen.add(h)
        }
        return false
      },
      async close() {
        // Không trả về 1: bản cũ từng tự đặt 1 nên ảnh chụp sau đó sẽ không vào thẻ.
        if (old >= 0 && old !== 1 && old !== now) await link.run(0x940b, [0], { data: bytes(old) })
        if (session) await link.run(0x9103, [0x00010001])
      }
    }
  }

  // ---- Vòng chạy ----
  async function serve(d) {
    link = null
    link = await open(d)
    let info = null
    for (let i = 0; !info; i++) {
      try {
        const r = await link.read(0x1001, [])
        if (!r.ok) throw fail('Không đọc được tên máy ảnh.')
        info = deviceInfo(r.view)
      } catch (e) {
        if (i || !d.opened) throw e
        // Trang vừa tải lại khi máy ảnh còn dở việc: đặt lại đường truyền rồi thử một lần nữa.
        log('đặt lại đường truyền: ' + e.message)
        await link.reset()
        link.fresh()
      }
    }
    const brand = d.vendorId === SONY ? 'Sony ' : 'Lumix '
    log('máy ' + info.maker + ' ' + info.model + ' ' + hex(d.vendorId) + ':' + hex(d.productId))
    const s = await link.run(0x1002, [1])
    if (!s.ok && s.code !== 0x201e) throw fail('Máy ảnh không mở phiên (' + hex(s.code) + ').')
    const cam = await (d.vendorId === SONY ? sony(info) : lumix())
    let nudge = () => {}
    let eventful = false
    const names = new Set()
    void link.events((code, param) => {
      if (!names.has(code)) log('sự kiện ' + hex(code) + ' ' + hex(param))
      names.add(code)
      if (cam.event) cam.event()
      eventful = true
      nudge()
    })
    o.onState('ready', brand + info.model, cam.hint)
    try {
      while (!stopping && device === d) {
        eventful = false
        if (await cam.poll()) continue
        if (!eventful && !stopping) await Promise.race([wait(cam.pause), new Promise((r) => (nudge = r))])
        // Sự kiện dồn dập thì vẫn nghỉ một nhịp giữa hai lần hỏi.
        await wait(100)
      }
    } finally {
      if (d.opened && (stopping || device !== d)) {
        try {
          await cam.close()
          await link.run(0x1003, [])
        } catch (e) {
          log('đóng: ' + e.message)
        }
      }
    }
  }
  const MODE = {
    [SONY]: 'Máy Sony chưa ở chế độ điều khiển từ xa. Khi cắm cáp, chọn Remote Shooting (hoặc PC Remote) trên màn hình máy ảnh, rồi bấm Kết nối.',
    [LUMIX]: 'Máy Lumix chưa ở chế độ PC(Tether). Chọn USB là PC(Tether) trên máy ảnh, rút cáp cắm lại, rồi bấm Kết nối.'
  }
  async function keep() {
    for (let bad = 0; !stopping && device; ) {
      const d = device
      const from = Date.now()
      o.onState('connecting', d.productName || '')
      try {
        await serve(d)
      } catch (e) {
        log('lỗi: ' + e.message)
        if (stopping) break
        if (device !== d) {
          if (!device) o.onState('lost', '')
          await d.close().catch(() => {})
          continue
        }
        await d.close().catch(() => {})
        if (Date.now() - from > 30000) bad = 0
        if (e.stop || ++bad >= 5) {
          device = null
          o.onState('error', e.message === 'mode' ? MODE[d.vendorId] : e.message + ' Rút cáp cắm lại rồi bấm Kết nối.')
          break
        }
        await wait(1500)
        continue
      }
      await d.close().catch(() => {})
    }
    running = null
  }
  function go(d) {
    device = d
    if (!running) running = keep()
  }
  const ours = (d) => d.vendorId === SONY || d.vendorId === LUMIX
  const plugged = (e) => {
    if (stopping || !ours(e.device) || device) return
    log('cắm lại')
    go(e.device)
  }
  const pulled = (e) => {
    if (e.device !== device) return
    log('rút cáp')
    device = null
    o.onState('lost', '')
  }
  o.usb.addEventListener('connect', plugged)
  o.usb.addEventListener('disconnect', pulled)
  return {
    /** Máy đã được cho phép từ trước thì nối luôn, không hỏi lại. */
    async resume() {
      const d = (await o.usb.getDevices()).filter(ours)[0]
      if (d && !device) go(d)
      return Boolean(d)
    },
    /** Phải gọi ngay khi người dùng bấm nút, trình duyệt mới cho hiện bảng chọn máy ảnh. */
    async choose() {
      const d = await o.usb.requestDevice({ filters: [{ vendorId: SONY }, { vendorId: LUMIX }] })
      if (device === d) return
      device = null
      if (running) await running
      go(d)
    },
    async stop() {
      stopping = true
      o.usb.removeEventListener('connect', plugged)
      o.usb.removeEventListener('disconnect', pulled)
      if (running) await limit(running, 8000, 'dừng').catch(() => {})
      if (device) await device.close().catch(() => {})
      device = null
    },
    log: () => lines.join('\n')
  }
}
