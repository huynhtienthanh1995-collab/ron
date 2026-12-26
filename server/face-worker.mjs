// Tiến trình phụ của faces.mjs: nhận mặt ở mức ưu tiên thấp nhất, tự tắt khi hết việc để trả bộ nhớ cho NAS.
// Selfie chỉ nằm trong bộ nhớ của tiến trình này trong lúc so, không ghi ra ổ đĩa và không ghi nhật ký.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createEngine } from './face-engine.mjs'

const SIZE = 128
/** Có người thứ hai to gần bằng người chính trong selfie thì không biết tìm ai. */
const SECOND = 0.6

os.setPriority(19)
const engine = await createEngine()

const jobs = {
  /** Mọi mặt trong các ảnh của một lượt, nối liền nhau, mỗi mặt 128 số. */
  async scan({ files }) {
    const list = []
    for (const f of files) list.push(...(await engine.faces(f)).map((x) => x.v))
    const out = new Float32Array(list.length * SIZE)
    list.forEach((v, i) => out.set(v, i * SIZE))
    return Buffer.from(out.buffer)
  },
  /** So selfie với các lượt đã quét, trả về độ giống cao nhất của từng lượt từ `min` trở lên. */
  async search({ image, shots, min }) {
    const found = await engine.faces(Buffer.from(image)).catch(() => null)
    if (!found) return { problem: 'unreadable' }
    const faces = found.sort((a, b) => b.w * b.h - a.w * a.h)
    if (!faces.length) return { problem: 'none' }
    if (faces[1] && faces[1].w * faces[1].h > SECOND * faces[0].w * faces[0].h) return { problem: 'many' }
    const me = faces[0].v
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
