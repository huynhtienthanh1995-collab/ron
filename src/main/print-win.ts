import { spawn } from 'node:child_process'
import path from 'node:path'

/**
 * In ảnh trên Windows bằng PowerShell + System.Drawing (có sẵn trong Windows 10/11).
 * Chọn được khổ giấy theo tên trong driver, và giữ nguyên các tuỳ chọn riêng của driver
 * (vd. "2inch cut" của DNP đặt trong Printing Preferences), điều mà lệnh in của Electron không làm được.
 */

export interface WinPaper {
  name: string
  /** Cạnh giấy tính bằng 1/100 inch. */
  w: number
  h: number
  isDefault: boolean
}

export interface WinPrintJob {
  file: string
  printer?: string
  /** Tên khổ giấy trong driver; trống hoặc không có trong driver thì tự chọn theo inches. */
  paper?: string
  inches: [number, number]
  copies: number
}

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
function Reply($o) { [Console]::Out.WriteLine('RB:' + (ConvertTo-Json -InputObject $o -Compress -Depth 4)) }
try {
  Add-Type -AssemblyName System.Drawing
  $a = $env:RONBOOTH_PRINT | ConvertFrom-Json
  $doc = New-Object System.Drawing.Printing.PrintDocument
  $ps = $doc.PrinterSettings
  if ($a.printer) { $ps.PrinterName = $a.printer }
  if (-not $ps.IsValid) { throw 'NO_PRINTER' }
  $page = $doc.DefaultPageSettings
  $cur = $page.PaperSize
  $all = @($ps.PaperSizes)

  if ($a.mode -eq 'sizes') {
    $list = @($all | ForEach-Object { @{ name = $_.PaperName; w = $_.Width; h = $_.Height; isDefault = ($_.PaperName -eq $cur.PaperName) } })
    Reply @{ ok = $true; sizes = $list }
    exit 0
  }

  # Khổ giấy: theo tên đã chọn; không có thì giữ khổ đang đặt trong driver nếu đúng cỡ, sau đó mới tìm khổ gần nhất.
  $short = [Math]::Min($a.inches[0], $a.inches[1]) * 100
  $long = [Math]::Max($a.inches[0], $a.inches[1]) * 100
  function Off($p) { [Math]::Max([Math]::Abs([Math]::Min($p.Width, $p.Height) - $short), [Math]::Abs([Math]::Max($p.Width, $p.Height) - $long)) }
  $pick = $null
  if ($a.paper) { $pick = $all | Where-Object { $_.PaperName -eq $a.paper } | Select-Object -First 1 }
  if (-not $pick -and (Off $cur) -le 30) { $pick = $cur }
  if (-not $pick) { $pick = $all | Where-Object { (Off $_) -le 30 } | Sort-Object { Off $_ } | Select-Object -First 1 }
  if ($pick) { $page.PaperSize = $pick }

  $img = [System.Drawing.Image]::FromFile($a.file)
  # Xoay trang theo chiều ảnh, dù driver khai báo khổ giấy nằm hay đứng.
  $page.Landscape = $false
  $b = $page.Bounds
  if (($img.Width -gt $img.Height) -ne ($b.Width -gt $b.Height)) { $page.Landscape = $true }
  $page.Margins = New-Object System.Drawing.Printing.Margins 0, 0, 0, 0
  $doc.OriginAtMargins = $false
  $doc.DocumentName = 'RonBooth'
  $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController
  if ($a.printToFile) { $ps.PrintToFile = $true; $ps.PrintFileName = $a.printToFile }

  $script:pageError = $null
  $doc.add_PrintPage({
    param($sender, $e)
    try {
      $g = $e.Graphics
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $r = $e.PageBounds
      # Phủ kín tờ giấy, phần thừa (nếu tỉ lệ lệch) bị cắt đều hai bên.
      $k = [Math]::Max($r.Width / $img.Width, $r.Height / $img.Height)
      $w = $img.Width * $k
      $h = $img.Height * $k
      $x = ($r.Width - $w) / 2 - $e.PageSettings.HardMarginX
      $y = ($r.Height - $h) / 2 - $e.PageSettings.HardMarginY
      $g.DrawImage($img, (New-Object System.Drawing.RectangleF $x, $y, $w, $h))
    } catch { $script:pageError = $_.Exception.Message }
    $e.HasMorePages = $false
  })
  $n = [Math]::Max(1, [int]$a.copies)
  if ($n -le $ps.MaximumCopies) { $ps.Copies = $n; $times = 1 } else { $ps.Copies = 1; $times = $n }
  for ($i = 0; $i -lt $times; $i++) { $doc.Print() }
  $img.Dispose()
  if ($script:pageError) { throw $script:pageError }
  Reply @{ ok = $true; paper = $page.PaperSize.PaperName; landscape = $page.Landscape }
} catch {
  $m = $_.Exception.Message
  if ($_.Exception.InnerException) { $m = $_.Exception.InnerException.Message }
  Reply @{ ok = $false; error = $m }
  exit 1
}
`

interface Reply {
  ok: boolean
  error?: string
  sizes?: WinPaper[]
  paper?: string
  landscape?: boolean
}

/** Lấy phản hồi (dòng bắt đầu bằng "RB:") trong kết quả của PowerShell. */
export function parseReply(out: string): Reply | null {
  const line = out.split(/\r?\n/).reverse().find((l) => l.startsWith('RB:'))
  if (!line) return null
  try {
    return JSON.parse(line.slice(3)) as Reply
  } catch {
    return null
  }
}

function runScript(args: Record<string, unknown>, timeoutMs: number): Promise<Reply> {
  const exe = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64')
  return new Promise((resolve, reject) => {
    const p = spawn(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, RONBOOTH_PRINT: JSON.stringify(args) }
    })
    const chunks: Buffer[] = []
    let err = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      p.kill()
    }, timeoutMs)
    p.stdout.on('data', (d: Buffer) => chunks.push(d))
    p.stderr.on('data', (d) => (err += String(d)))
    p.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    p.on('close', () => {
      clearTimeout(timer)
      const r = parseReply(Buffer.concat(chunks).toString('utf8'))
      if (timedOut) reject(new Error('Máy in không phản hồi. Kiểm tra máy in đã bật và cắm cáp.'))
      else if (!r) reject(new Error(err.trim().slice(0, 300) || 'Không gọi được lệnh in của Windows'))
      else if (!r.ok) reject(new Error(r.error === 'NO_PRINTER' ? 'Không thấy máy in. Kiểm tra máy in đã cài driver và chọn lại trong Admin.' : r.error || 'In thất bại'))
      else resolve(r)
    })
  })
}

/** In một ảnh, không hiện hộp thoại. Trả về khổ giấy đã dùng. */
export async function printWindows(job: WinPrintJob & { printToFile?: string }): Promise<{ paper?: string; landscape?: boolean }> {
  const r = await runScript({ mode: 'print', ...job }, 60000)
  return { paper: r.paper, landscape: r.landscape }
}

/** Nhãn dễ đọc cho khổ giấy của driver Windows. */
export function describeWinPaper(p: WinPaper): string {
  const inch = (n: number): string => String(Math.round(n / 10) / 10)
  return `${p.name} (${inch(p.w)}x${inch(p.h)} inch)`
}

export async function listWinPapers(printer?: string): Promise<{ value: string; label: string; isDefault: boolean }[]> {
  const r = await runScript({ mode: 'sizes', printer }, 20000)
  return (r.sizes ?? []).filter((p) => p.name).map((p) => ({ value: p.name, label: describeWinPaper(p), isDefault: p.isDefault }))
}
