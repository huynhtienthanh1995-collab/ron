// Giữ cho NAS mát: việc chạy nền (tải Google Drive, quét khuôn mặt) nghỉ khi CPU nóng hoặc khi chủ bấm tạm dừng.
// Đọc nhiệt độ CPU ở /sys; NAS không cho đọc thì chỉ còn nút tạm dừng và các quãng nghỉ giữa hai ảnh.
import fs from 'node:fs'
import path from 'node:path'

/** Từ HOT độ thì nghỉ, nguội xuống COOL mới làm tiếp. */
const HOT = 80
const COOL = 70
const EVERY = 5000
const CPU = /^(k10temp|k8temp|zenpower|coretemp|cpu_thermal|x86_pkg_temp|cpu)/i

const text = (f) => {
  try {
    return fs.readFileSync(f, 'utf8').trim()
  } catch {
    return ''
  }
}
const list = (d) => {
  try {
    return fs.readdirSync(d)
  } catch {
    return []
  }
}
/** Nhiệt độ CPU cao nhất đọc được, hoặc null. */
export function cpuTemp(sys = '/sys/class') {
  const found = []
  for (const h of list(path.join(sys, 'hwmon'))) {
    const d = path.join(sys, 'hwmon', h)
    if (CPU.test(text(path.join(d, 'name')))) for (const f of list(d)) if (/^temp\d+_input$/.test(f)) found.push(text(path.join(d, f)))
  }
  for (const z of list(path.join(sys, 'thermal'))) if (CPU.test(text(path.join(sys, 'thermal', z, 'type')))) found.push(text(path.join(sys, 'thermal', z, 'temp')))
  const ok = found.map((x) => Number(x) / 1000).filter((x) => x > 0 && x < 150)
  return ok.length ? Math.round(Math.max(...ok)) : null
}

/** held() và hold(on): nút tạm dừng của chủ, lưu ở db.json. */
export function createCalm({ held, hold, temp = cpuTemp }) {
  let last = { at: 0, c: null }
  let hot = false
  function look() {
    if (Date.now() - last.at >= EVERY) {
      last = { at: Date.now(), c: temp() }
      const was = hot
      hot = last.c !== null && last.c >= (hot ? COOL + 1 : HOT)
      if (hot !== was) console.log(`[nhiệt độ] CPU ${last.c}°C, ${hot ? 'tạm nghỉ việc chạy nền' : 'làm tiếp'}`)
    }
    return { held: held(), hot, temp: last.c }
  }
  return {
    look,
    hold,
    blocked() {
      const s = look()
      return s.held || s.hot
    }
  }
}
