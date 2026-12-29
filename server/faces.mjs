// Tìm ảnh theo khuôn mặt trong album sự kiện. Mặc định tắt, tài khoản chính bật cho từng sự kiện ở trang /anh.
// Mỗi mặt trong ảnh được đổi thành 128 số, lưu cạnh ảnh (album: faces.bin) nên xoá ảnh là mất theo.
// Khuôn mặt là dữ liệu sinh trắc học, thuộc loại nhạy cảm (Luật 91/2025/QH15, Nghị định 356/2025/NĐ-CP):
// khách phải đồng ý trước khi gửi selfie, selfie không được lưu, dữ liệu tự xoá sau KEEP ngày.
import { fork } from 'node:child_process'
import path from 'node:path'

const DAY = 86400000
export const KEEP = 30 * DAY
/** Đo trên 1297 ảnh chân dung: từ 0,45 thì khoảng 1/14.000 cặp người lạ bị nhận nhầm, từ 0,4 là khoảng 1/1.400. */
const SURE = 0.45
const MAYBE = 0.4
export const SELFIE_MAX = 4e6
const WAITING_MAX = 8
const IDLE = 60000
const JOB_MAX = 120000
const TRIES = 3
/** Quét xong một lượt thì nghỉ gấp đôi thời gian vừa quét: cả NAS chỉ tốn khoảng một phần sáu CPU cho việc này. */
const REST = 2
const PROBLEM = {
  unreadable: 'Không đọc được ảnh này, hãy chọn ảnh khác.',
  none: 'Không thấy khuôn mặt nào. Hãy chụp lại, nhìn thẳng và đủ sáng.',
  many: 'Trong ảnh có nhiều người. Hãy chọn ảnh chỉ có một mình bạn.'
}

/** Chạy từng việc một trong tiến trình phụ; `first` để selfie của khách chen lên trước việc quét ảnh. */
export function createRunner(file = path.join(import.meta.dirname, 'face-worker.mjs')) {
  const queue = []
  let child = null
  let job = null
  let idle = null
  function stop() {
    child?.removeAllListeners()
    // Tiến trình đã tắt vẫn có thể báo lỗi muộn: có người nhận thì máy chủ không bị tắt theo.
    child?.on('error', () => {})
    child?.kill('SIGKILL')
    child = null
  }
  function finish(error, out) {
    const j = job
    job = null
    clearTimeout(j?.timer)
    if (error) j?.fail(error)
    else j?.done(out)
    next()
  }
  const broken = (e) => {
    stop()
    finish(Object.assign(new Error(`Phần nhận mặt bị dừng: ${e}`), { broken: true }))
  }
  function next() {
    if (job) return
    clearTimeout(idle)
    if (!queue.length) {
      idle = setTimeout(stop, IDLE)
      idle.unref()
      return
    }
    job = queue.shift()
    job.timer = setTimeout(() => broken('quá lâu'), JOB_MAX)
    if (child) return void child.send(job.what)
    child = fork(file, { serialization: 'advanced', execArgv: ['--max-old-space-size=256'] })
    child.on('error', (e) => broken(e.message))
    child.on('exit', (code, signal) => broken(signal ?? code))
    child.on('message', (m) => (m.ready ? child.send(job.what) : finish(m.error ? new Error(m.error) : null, m.out)))
  }
  return {
    run: (what, first = false) =>
      new Promise((done, fail) => {
        queue[first ? 'unshift' : 'push']({ what, done, fail })
        next()
      }),
    stop
  }
}

export function createFaces({ now, albums, calm, runner = createRunner() }) {
  let scanning = false
  let waiting = 0
  /** Tiến trình phụ không chạy được (thiếu file, thiếu bộ nhớ...): ghi lại để báo ở trang quản lý. */
  let trouble = ''
  const failed = new Map()

  /** Quét các ảnh chưa quét của mọi sự kiện đang bật, từng lượt một. Gọi lại nhiều lần cũng chỉ chạy một vòng. */
  async function scan() {
    if (scanning) return
    scanning = true
    try {
      for (const id of albums.faceEvents()) {
        if (albums.faceInfo(id).until <= now()) {
          albums.facesOff(id)
          continue
        }
        for (const shot of albums.faceTodo(id)) {
          // Trong lúc quét các lượt trước, sự kiện có thể đã tắt hoặc ảnh đã bị xoá.
          const files = albums.faceFiles(id, shot)
          if (!files) continue
          // Lần gọi sau (30 giây một lần) quét tiếp khi NAS đã nguội.
          if (calm.blocked()) return
          const from = Date.now()
          try {
            const out = await runner.run({ op: 'scan', files })
            albums.putFaces(id, shot, out)
            trouble = ''
          } catch (e) {
            console.error('[khuôn mặt]', e.message)
            const n = (failed.get(shot) ?? 0) + 1
            failed.set(shot, n)
            // Ảnh hỏng thì coi như không có mặt nào, để không quét lại mãi.
            if (n >= TRIES) {
              failed.delete(shot)
              albums.putFaces(id, shot, Buffer.alloc(0))
            }
            if (e.broken) {
              trouble = e.message
              return
            }
          }
          await new Promise((r) => setTimeout(r, REST * (Date.now() - from)))
        }
      }
    } finally {
      scanning = false
    }
  }
  const kick = () => void scan().catch((e) => console.error('[khuôn mặt]', e?.message ?? e))

  return {
    kick,
    busy: () => scanning,
    stop: () => runner.stop?.(),
    info: (id) => ({ ...albums.faceInfo(id), trouble }),
    turn(id, on, by) {
      if (on) {
        albums.facesOn(id, { at: now(), until: now() + KEEP, by })
        kick()
      } else albums.facesOff(id)
      return [200, { ok: true }]
    },
    ready: (id) => albums.faceInfo(id)?.on === true,
    /** Khách gửi selfie, nhận lại các lượt có mặt mình. */
    /** Một sự kiện, hoặc mọi sự kiện đang bật của một khách hàng. */
    searchAll: (events, image) => searchIn(events, image)
  }

  async function searchIn(events, image) {
    if (waiting >= WAITING_MAX) return [503, { error: 'Đang có nhiều người tìm. Hãy thử lại sau ít giây.' }]
    waiting++
    try {
      const r = await runner.run({ op: 'search', image, shots: events.flatMap((id) => albums.faceShots(id)), min: MAYBE }, true)
      if (r.problem) return [422, { error: PROBLEM[r.problem] }]
      // Bỏ các sự kiện vừa bị tắt trong lúc tìm.
      const on = events.map((id) => [id, albums.faceInfo(id)]).filter(([, info]) => info?.on)
      if (!on.length) return [404, { error: 'Album này không bật tìm theo khuôn mặt.' }]
      const score = new Map(r.hits)
      const items = on.flatMap(([id]) => albums.faceItems(id, score).map((x) => ({ ...x, sure: score.get(x.id) >= SURE, ...(events.length > 1 ? { event: albums.summary(id).title } : {}) }))).sort((a, b) => b.sure - a.sure || a.at - b.at)
      return [200, { items, left: on.reduce((n, [, info]) => n + info.total - info.done, 0) }]
    } catch (e) {
      console.error('[khuôn mặt]', e.message)
      return [503, { error: 'Chưa tìm được lúc này. Hãy thử lại sau ít phút.' }]
    } finally {
      waiting--
    }
  }
}
