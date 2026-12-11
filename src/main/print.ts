import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { BrowserWindow } from 'electron'
import type { Orientation } from '@shared/types'

/** Kích thước giấy 4x6 inch tính bằng micromet (đơn vị Electron dùng cho pageSize). */
const PAGE_4X6 = { width: 101600, height: 152400 }

export interface PrintJob {
  imageFile: string
  orientation: Orientation
  copies: number
  printerName?: string
}

/** HTML in một ảnh tràn hết khổ giấy, không lề. */
export function printHtml(imageFileName: string, orientation: Orientation): string {
  const size = orientation === 'landscape' ? '6in 4in' : '4in 6in'
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: ${size}; margin: 0 }
html,body { margin:0; padding:0; width:100%; height:100%; background:#fff }
img { display:block; width:100vw; height:100vh; object-fit:cover }
</style></head><body><img src="${encodeURI(imageFileName)}"></body></html>`
}

/**
 * In ảnh thẳng ra máy in (không hiện hộp thoại).
 * Với dải 2x6, ảnh đã được ghép 2 dải cạnh nhau trên khổ 4x6; việc cắt đôi do driver DNP đảm nhận
 * (xem docs/may-in.md: tạo bản sao máy in có bật "2 inch cut" rồi gán cho khung dải).
 */
export async function printImage(job: PrintJob): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ronbooth-print-'))
  const img = path.join(dir, 'in.jpg')
  fs.copyFileSync(job.imageFile, img)
  const html = path.join(dir, 'in.html')
  fs.writeFileSync(html, printHtml('in.jpg', job.orientation))

  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
  try {
    await win.loadFile(html)
    await new Promise<void>((resolve, reject) => {
      win.webContents.print(
        {
          silent: true,
          printBackground: true,
          deviceName: job.printerName || undefined,
          copies: Math.max(1, job.copies),
          landscape: job.orientation === 'landscape',
          margins: { marginType: 'none' },
          pageSize: PAGE_4X6
        },
        (success, reason) => (success ? resolve() : reject(new Error(reason || 'In thất bại')))
      )
    })
  } finally {
    win.destroy()
    fs.rm(dir, { recursive: true, force: true }, () => undefined)
  }
}

export async function listPrinters(win: BrowserWindow): Promise<{ name: string; isDefault: boolean }[]> {
  const list = await win.webContents.getPrintersAsync()
  return list.map((p) => ({ name: p.name, isDefault: !!(p as { isDefault?: boolean }).isDefault }))
}
