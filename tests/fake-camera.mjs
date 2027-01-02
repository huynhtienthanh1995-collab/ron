// Máy ảnh giả lập ở mức USB: hiểu các gói PTP như Sony A7 IV và Lumix S5IIX. Tự chứa để nhúng được vào trang khi thử bằng trình duyệt.
export function fakeCamera(kind, opts = {}) {
  const sony = kind === 'sony'
  const PACKET = 512
  const listeners = { connect: new Set(), disconnect: new Set() }
  const cam = {
    queue: [], card: [], calls: [], errors: [], target: opts.target ?? (sony ? 16 : 0), hasCard: opts.hasCard ?? true, mode: opts.mode ?? true, noQueue: false,
    /** Bấm chụp trên máy: files là [{ name, format, data }]. */
    shoot(files) {
      const toPhone = sony ? cam.target !== 16 : cam.target !== 0
      if (toPhone && !cam.noQueue) cam.queue.push(...files)
      if (!sony && cam.hasCard) files.forEach((f) => cam.card.push({ ...f, handle: 0x51000001 + cam.card.length }))
      event(sony ? 0xc201 : 0xc108, sony ? 0xffffc001 : 0x51000001)
    },
    plug() { cam.device.opened = false; reset(); plugged = true; listeners.connect.forEach((f) => f({ device: cam.device })) },
    unplug() { plugged = false; cam.device.opened = false; reset(); listeners.disconnect.forEach((f) => f({ device: cam.device })) }
  }
  let plugged = true
  let out = []
  let waiting = []
  let events = []
  let eventWait = null
  let pending = null
  let phase = 0
  const bad = (s) => { cam.errors.push(s) }
  function reset() {
    out = []; pending = null; phase = 0
    waiting.splice(0).forEach((w) => w.no(new Error('disconnected')))
    if (eventWait) { eventWait.no(new Error('disconnected')); eventWait = null }
  }
  const result = (b) => ({ status: 'ok', data: new DataView(b.buffer, b.byteOffset, b.byteLength) })
  function event(code, param) {
    const b = new Uint8Array(16)
    const v = new DataView(b.buffer)
    v.setUint32(0, 16, true); v.setUint16(4, 4, true); v.setUint16(6, code, true); v.setUint32(12, param, true)
    if (eventWait) { const w = eventWait; eventWait = null; w.yes(result(b)) } else events.push(b)
  }
  const push = (b) => { out.push(b); pump() }
  function pump() { while (waiting.length && out.length) { const w = waiting.shift(); w.yes(take(w.n)) } }
  /** Như USB thật: một lần nhận dừng ở gói ngắn. */
  function take(n) {
    if (n % PACKET) bad('transferIn không tròn gói: ' + n)
    const b = out[0]
    if (b.length <= n) { out.shift(); if (b.length === n && b.more) out.unshift(b.more); return result(b) }
    out[0] = b.subarray(n)
    return result(b.slice(0, n))
  }
  function box(type, code, id, body) {
    const b = new Uint8Array(12 + body.length)
    const v = new DataView(b.buffer)
    v.setUint32(0, b.length, true); v.setUint16(4, type, true); v.setUint16(6, code, true); v.setUint32(8, id, true)
    b.set(body, 12)
    push(b)
    if (b.length % PACKET === 0) push(new Uint8Array(0))
  }
  const le = (...pairs) => { const a = []; for (const [n, v] of pairs) for (let i = 0; i < n; i++) a.push(Math.floor(v / 2 ** (8 * i)) & 255); return a }
  const str = (s) => [s.length + 1, ...[...s, '\0'].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]
  const arr = (l) => [...le([4, l.length]), ...l.flatMap((x) => le([2, x]))]
  const info = (f) => new Uint8Array([...le([4, 1], [2, f.format], [2, 0], [4, f.data.length]), ...new Array(40).fill(0), ...str(f.name), ...str('20261228T101500'), 0, 0])
  const OK = 0x2001
  function props() {
    const p = (code, type, size, value, form) => [...le([2, code], [2, type]), 1, 1, ...le([size, 0], [size, value]), ...form]
    const all = [
      [...le([2, 0xd2f0], [2, 0xffff]), 0, 1, ...str('x'), ...str('tên máy'), 0],
      p(0x5004, 2, 1, 3, [2, ...le([2, 3]), 1, 2, 3, ...le([2, 2]), 1, 2]),
      p(0xd20d, 6, 4, 0xffffffff, [1, ...le([4, 0], [4, 9], [4, 1])]),
      ...(opts.odd ? [p(0xd2ff, 0x33, 2, 1, [0])] : []),
      p(0xd222, 4, 2, cam.target, [2, ...le([2, 3], [2, 1], [2, 16], [2, 17], [2, 3], [2, 1], [2, 16], [2, 17])]),
      p(0xd215, 4, 2, cam.queue.length ? 0x8000 + cam.queue.length : 0, [0])
    ]
    return new Uint8Array([...le([4, all.length], [4, 0]), ...all.flat()])
  }
  function answer(code, p, data) {
    cam.calls.push(code)
    if (code === 0x1001) return [OK, new Uint8Array([...le([2, 100], [4, 6], [2, 100]), ...str('ext'), 0, 0, ...arr(cam.mode && sony ? [0x1001, 0x9201, 0x9209] : [0x1001]), ...arr([]), ...arr([]), ...arr([]), ...arr([]), ...str(sony ? 'Sony Corporation' : 'Panasonic'), ...str(sony ? 'ILCE-7M4' : 'DC-S5M2X'), 0, 0])]
    if (code === 0x1002) { phase = 1; return [OK] }
    if (!phase) { bad('chưa mở phiên'); return [0x2003] }
    if (code === 0x1003) { phase = 0; return [OK] }
    const shot = sony ? 0xffffc001 : 0x12345678
    if (code === 0x1008 || code === 0x1009) {
      const f = p[0] === shot ? cam.queue[0] : cam.card.find((x) => x.handle === p[0])
      if (!f) { if (sony) bad('đọc ảnh khi máy chưa có ảnh: máy thật sẽ treo'); return [0x2009] }
      if (code === 0x1008) return [OK, info(f)]
      if (p[0] === shot) cam.queue.shift()
      return [OK, f.data]
    }
    if (sony) {
      if (code === 0x9201) { if (p[0] !== phase) bad('sai thứ tự kết nối'); phase++; return [OK, new Uint8Array(8)] }
      if (code === 0x9202) return p[0] === 300 ? [OK, new Uint8Array([44, 1, ...arr([0xd215]), ...arr([])])] : [0x201d]
      if (code === 0x9209) { if (phase !== 4) bad('hỏi thông số khi chưa kết nối xong'); return [OK, props()] }
      if (code === 0x9205) { if (p[0] === 0xd222) cam.target = data[0]; return [OK] }
    } else {
      if (!cam.mode && code >= 0x9000) return [0x2005]
      if (code === 0x1004) return [OK, new Uint8Array(le([4, 2], [4, cam.hasCard && !opts.blind ? 0x10001 : 0x10000], [4, 0x20000]))]
      if (code === 0x1007) return [OK, new Uint8Array(le([4, cam.card.length], ...cam.card.map((f) => [4, f.handle])))]
      if (code === 0x9102 || code === 0x9103) return [OK]
      if (code === 0x940a) return [OK, new Uint8Array(le([4, 0x08000090], [4, 4], [4, 0], [4, 0x08000091], [4, 2], [2, cam.target]))]
      if (code === 0x940b) { cam.target = data[8]; return [OK] }
    }
    bad('lệnh lạ ' + code.toString(16))
    return [0x2005]
  }
  const reply = (c, data) => {
    const [code, body] = answer(c.code, c.params, data)
    if (body) box(2, c.code, c.id, body)
    box(3, code, c.id, new Uint8Array(0))
  }
  const wantsData = [0x9205, 0x940b]
  const ends = [
    { endpointNumber: 1, direction: 'in', type: 'bulk', packetSize: PACKET },
    { endpointNumber: 2, direction: 'out', type: 'bulk', packetSize: PACKET },
    { endpointNumber: 3, direction: 'in', type: 'interrupt', packetSize: 32 }
  ]
  cam.device = {
    vendorId: sony ? 0x054c : 0x04da, productId: sony ? 0x0da7 : 0x2382, productName: sony ? 'ILCE-7M4' : 'DC-S5M2X', opened: false,
    configuration: { interfaces: [{ interfaceNumber: 0, alternates: [{ alternateSetting: 0, interfaceClass: opts.storage ? 8 : 6, endpoints: ends }] }] },
    async open() { if (!plugged) throw new Error('no device'); this.opened = true },
    async close() { this.opened = false; reset() },
    async claimInterface() { if (opts.held) throw new Error('Unable to claim interface.') },
    async clearHalt() {},
    async controlTransferOut() { return { status: 'ok' } },
    async transferOut(_n, b) {
      if (!plugged || !this.opened) throw new Error('disconnected')
      if (!b.length) return { status: 'ok' }
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
      const c = { type: v.getUint16(4, true), code: v.getUint16(6, true), id: v.getUint32(8, true), params: [] }
      if (v.getUint32(0, true) !== b.length) bad('độ dài gói sai')
      if (c.type === 1) {
        for (let i = 12; i < b.length; i += 4) c.params.push(v.getUint32(i, true))
        if (wantsData.includes(c.code)) pending = c
        else reply(c)
      } else { const p = pending; pending = null; reply(p, b.slice(12)) }
      return { status: 'ok' }
    },
    transferIn(n, len) {
      if (!plugged || !this.opened) return Promise.reject(new Error('disconnected'))
      if (n === 3) return events.length ? Promise.resolve(result(events.shift())) : new Promise((yes, no) => (eventWait = { yes, no }))
      return new Promise((yes, no) => { waiting.push({ yes, no, n: len }); pump() })
    }
  }
  /** Gói cũ còn kẹt trong máy từ lần mở trước. */
  cam.stale = () => box(3, OK, 77, new Uint8Array(0))
  cam.usb = {
    addEventListener: (t, f) => listeners[t].add(f),
    removeEventListener: (t, f) => listeners[t].delete(f),
    getDevices: async () => (opts.known && plugged ? [cam.device] : []),
    requestDevice: async () => { if (!plugged) throw Object.assign(new Error('none'), { name: 'NotFoundError' }); return cam.device }
  }
  return cam
}
