import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

/** Lệnh PowerShell chạy pnputil bằng quyền quản trị (Windows hiện hộp xin phép) và trả về mã thoát của nó. */
export function installCommand(pnputil: string, inf: string): string {
  const q = (s: string): string => `'${s.replace(/'/g, "''")}'`
  return [
    "$ErrorActionPreference = 'Stop'",
    `try { $p = Start-Process -FilePath ${q(pnputil)} -ArgumentList ${q(`/add-driver "${inf}" /install`)} -Verb RunAs -WindowStyle Hidden -Wait -PassThru }`,
    // 1223: người dùng bấm No ở hộp xin phép.
    'catch { exit 1223 }',
    'exit $p.ExitCode'
  ].join('\n')
}

/** Thông báo cho mã thoát của pnputil; ném lỗi khi không cài được. */
export function installResult(code: number): string {
  if (code === 3010 || code === 1641) return 'Đã cài driver Sony. Khởi động lại máy tính rồi bấm Kết nối.'
  // 259: driver đã có sẵn, hoặc chưa cắm máy ảnh nào cần cài.
  if (code === 0 || code === 259) return 'Đã cài driver Sony. Rút cáp máy ảnh, cắm lại rồi bấm Kết nối.'
  if (code === 1223) throw new Error('Chưa cài driver: cần bấm Yes khi Windows hỏi quyền.')
  throw new Error(`Không cài được driver Sony (mã ${code}).`)
}

/** Windows: cài driver USB của Sony đi kèm app. SDK Sony chỉ thấy máy ảnh khi máy dùng driver này. */
export function installSonyDriver(helperRoot: string): Promise<string> {
  if (process.platform !== 'win32') return Promise.reject(new Error('Chỉ cần cài driver Sony trên Windows.'))
  const inf = path.join(helperRoot, 'sony', 'driver', 'srcameradriver.inf')
  if (!existsSync(inf)) return Promise.reject(new Error('Bản RonBooth này chưa kèm driver Sony.'))
  const sys = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
  const encoded = Buffer.from(installCommand(path.join(sys, 'pnputil.exe'), inf), 'utf16le').toString('base64')
  return new Promise((resolve, reject) =>
    execFile(
      path.join(sys, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 180000 },
      (err) => {
        try {
          const code = err ? (typeof err.code === 'number' ? err.code : -1) : 0
          resolve(installResult(code))
        } catch (e) {
          reject(e)
        }
      }
    )
  )
}
