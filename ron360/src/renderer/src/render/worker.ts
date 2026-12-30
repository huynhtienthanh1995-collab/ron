import '@fontsource/great-vibes'
import '@fontsource/be-vietnam-pro/600.css'
import '@fontsource/be-vietnam-pro/700.css'
import { render } from './engine'

/** Cửa sổ ẩn chỉ để dựng hình, nên giao diện không bị khựng khi đang dựng. */
export function startWorker(): void {
  window.ron.render.ready(async (job) => {
    const io = {
      frame: (i: number) => window.ron.render.frame(job.id, i),
      write: (n: number, d: Uint8Array) => window.ron.render.write(job.id, n, d)
    }
    try {
      await render(job, io)
      await window.ron.render.end(job.id)
    } catch (e) {
      await window.ron.render.end(job.id, e instanceof Error ? e.message : String(e))
    }
  })
}
