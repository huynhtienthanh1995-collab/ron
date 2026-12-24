import crypto from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import type { UpdateStatus } from '@shared/types'
import { DEFAULT_SERVER } from './license'
import { compareVersions, readManifest, type UpdateManifest } from './update-manifest'

const run = promisify(execFile)

const platform = (): string => `${process.platform === 'darwin' ? 'mac' : 'win'}-${process.arch}`

/** Kiểm tra, tải và cài bản mới từ máy chủ RonBooth (NAS). */
export class Updater {
  private st: UpdateStatus = { current: app.getVersion(), state: 'idle' }
  private manifest: UpdateManifest | null = null

  status(): UpdateStatus {
    return this.st
  }

  /** Chỉ bản app đã cài (Mac, Windows) mới tự thay được chính nó. */
  private canInstall(): boolean {
    return app.isPackaged && (process.platform === 'darwin' || process.platform === 'win32')
  }

  async check(): Promise<UpdateStatus> {
    if (this.st.state === 'downloading' || this.st.state === 'installing') return this.st
    try {
      const r = await fetch(`${DEFAULT_SERVER}/api/update?platform=${platform()}`, { signal: AbortSignal.timeout(15000) })
      if (r.status === 404) return (this.st = { current: app.getVersion(), state: 'none', checkedAt: Date.now() })
      if (!r.ok) throw new Error(`Máy chủ trả lỗi ${r.status}`)
      const m = readManifest((await r.json()) as { manifest: string; signature: string })
      if (!m) throw new Error('Bản cập nhật không có chữ ký hợp lệ.')
      this.manifest = m
      const newer = compareVersions(m.version, app.getVersion()) > 0
      this.st = {
        current: app.getVersion(),
        state: newer ? 'available' : 'none',
        latest: m.version,
        notes: m.notes,
        size: m.size,
        canInstall: this.canInstall(),
        checkedAt: Date.now()
      }
    } catch (e) {
      this.st = { current: app.getVersion(), state: 'error', error: `Không kiểm tra được bản mới: ${(e as Error).message}` }
    }
    return this.st
  }

  /** Tải bản mới, kiểm tra mã, thay app đã cài rồi mở lại. `ready`: chờ tới lúc được phép thay app (vd. khách chụp xong). */
  async install(ready?: () => Promise<void>): Promise<UpdateStatus> {
    const m = this.manifest
    if (!m || this.st.state !== 'available' || !this.canInstall()) return this.st
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ronbooth-update-'))
    try {
      this.st = { ...this.st, state: 'downloading', progress: 0, error: undefined }
      const r = await fetch(`${DEFAULT_SERVER}/updates/${encodeURIComponent(m.file)}`)
      if (!r.ok || !r.body) throw new Error(`Tải về lỗi ${r.status}`)
      const zip = path.join(work, m.file)
      const out = fs.createWriteStream(zip)
      const hash = crypto.createHash('sha256')
      let got = 0
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        hash.update(chunk)
        got += chunk.length
        if (!out.write(chunk)) await new Promise<void>((res) => out.once('drain', () => res()))
        this.st = { ...this.st, progress: got / m.size }
      }
      await new Promise<void>((res, rej) => out.end((e?: Error | null) => (e ? rej(e) : res())))
      if (hash.digest('hex') !== m.sha256) throw new Error('File tải về bị lỗi, thử lại.')

      await ready?.()
      this.st = { ...this.st, state: 'installing', progress: 1 }
      const unpack = path.join(work, 'app')
      if (process.platform === 'win32') {
        await this.runWindowsSetup(zip, unpack)
        return this.st
      }
      await run('ditto', ['-x', '-k', zip, unpack])
      const newApp = path.join(unpack, 'RonBooth.app')
      if (!fs.existsSync(newApp)) throw new Error('Gói cập nhật thiếu RonBooth.app')
      // .../RonBooth.app/Contents/MacOS/RonBooth → .../RonBooth.app
      const current = path.resolve(app.getPath('exe'), '../../..')
      const script = path.join(work, 'swap.sh')
      fs.writeFileSync(
        script,
        `#!/bin/bash
while kill -0 ${process.pid} 2>/dev/null; do sleep 0.3; done
rm -rf "${current}.old"
mv "${current}" "${current}.old" && mv "${newApp}" "${current}" && rm -rf "${current}.old"
xattr -dr com.apple.quarantine "${current}" 2>/dev/null
open "${current}"
rm -rf "${work}"
`
      )
      spawn('/bin/bash', [script], { detached: true, stdio: 'ignore' }).unref()
      setTimeout(() => app.quit(), 300)
      return this.st
    } catch (e) {
      fs.rmSync(work, { recursive: true, force: true })
      this.st = { ...this.st, state: 'available', error: (e as Error).message, progress: undefined }
      return this.st
    }
  }

  /** Windows: giải nén bộ cài trong gói cập nhật rồi chạy im lặng; bộ cài tự thay app cũ và mở lại app. */
  private async runWindowsSetup(zip: string, unpack: string): Promise<void> {
    fs.mkdirSync(unpack, { recursive: true })
    await run(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', unpack], { windowsHide: true })
    const setup = fs.readdirSync(unpack).find((f) => /\.exe$/i.test(f))
    if (!setup) throw new Error('Gói cập nhật thiếu bộ cài .exe')
    const child = spawn(path.join(unpack, setup), ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' })
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', () => resolve())
      child.once('error', reject)
    })
    child.unref()
    setTimeout(() => app.quit(), 300)
  }

  /** Windows: bộ cài chạy từ thư mục tạm nên không tự xoá được; dọn khi mở app lần sau. */
  cleanOldDownloads(): void {
    if (process.platform !== 'win32') return
    for (const d of fs.readdirSync(os.tmpdir())) {
      if (d.startsWith('ronbooth-update-')) fs.rm(path.join(os.tmpdir(), d), { recursive: true, force: true }, () => undefined)
    }
  }
}
