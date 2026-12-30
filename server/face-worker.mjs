// Tiến trình phụ của faces.mjs: nhận mặt ở mức ưu tiên thấp nhất, tự tắt khi hết việc để trả bộ nhớ cho NAS.
// Selfie chỉ nằm trong bộ nhớ của tiến trình này trong lúc so, không ghi ra ổ đĩa và không ghi nhật ký.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { createEngine } from './face-engine.mjs'

const SIZE = 128
/** Có người thứ hai to gần bằng người chính trong selfie thì không biết tìm ai. */
const SECOND = 0.6

os.setPriority(19)
/** Nạp mô hình khi cần nhận mặt lần đầu: chỉ thu nhỏ ảnh thì không tốn bộ nhớ cho nó. */
let engine = null
const faces = async (x) => (await (engine ??= createEngine())).faces(x)

const jobs = {
  /** Mọi mặt trong các ảnh của một lượt, nối liền nhau, mỗi mặt 128 số. */
  async scan({ files }) {
    const list = []
    for (const f of files) list.push(...(await faces(f)).map((x) => x.v))
    const out = new Float32Array(list.length * SIZE)
    list.forEach((v, i) => out.set(v, i * SIZE))
    return Buffer.from(out.buffer)
  },
  /** Ảnh vừa để xem và ảnh nhỏ cho lưới, như trình duyệt vẫn làm khi tải lên tay. */
  async shrink({ file }) {
    const make = (from, side, quality) => sharp(from, { limitInputPixels: 200e6 }).rotate().resize(side, side, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality }).toBuffer()
    const view = await make(file, 2048, 85)
    return { 'xem.jpg': view, 'thumb.jpg': await make(view, 480, 80) }
  },
  /** So selfie với các lượt đã quét, trả về độ giống cao nhất của từng lượt từ `min` trở lên. */
  async search({ image, shots, min }) {
    const found = await faces(Buffer.from(image)).catch(() => null)
    if (!found) return { problem: 'unreadable' }
    const list = found.sort((a, b) => b.w * b.h - a.w * a.h)
    if (!list.length) return { problem: 'none' }
    if (list[1] && list[1].w * list[1].h > SECOND * list[0].w * list[0].h) return { problem: 'many' }
    const me = list[0].v
    const hits = []
    for (const [id, dir, name] of shots) {
      const b = await fs.promises.readFile(path.join(dir, name)).catch(() => null)
      if (!b) continue
      let best = 0
      for (let at = 0; at + SIZE * 4 <= b.length; at += SIZE * 4) {
        let s = 0
        for (let i = 0; i < SIZE; i++) s += me[i] * b.readFloatLE(at + i * 4)
        if (s > best) best = s
      }
      if (best >= min) hits.push([id, best])
    }
    return { hits }
  }
}

process.on('message', async ({ op, ...job }) => {
  try {
    process.send({ out: await jobs[op](job) })
  } catch (e) {
    process.send({ error: String(e?.message ?? e) })
  }
})
process.on('disconnect', () => process.exit())
process.send({ ready: true })
