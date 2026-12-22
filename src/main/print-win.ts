import { spawn } from 'node:child_process'
import path from 'node:path'

/**
 * In ảnh trên Windows bằng PowerShell + System.Drawing (có sẵn trong Windows 10/11).
 * Chọn được khổ giấy theo tên trong driver, và giữ nguyên các tuỳ chọn riêng của driver
 * (vd. "2inch cut" của DNP đặt trong Printing Preferences), điều mà lệnh in của Electron không làm được.
 *
 * Cắt đôi dải 2x6: driver máy in ảnh khai báo tuỳ chọn riêng này trong Print Schema (PrintCapabilities), nên app
 * tự tìm tuỳ chọn có tên kiểu "2inch cut", bật cho khung dải và tắt cho khung thường trong từng lệnh in.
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
  /** Khung dải 2x6: true = bật cắt đôi, false = tắt. Bỏ trống thì giữ theo driver. */
  strip?: boolean
}

/**
 * Kết quả chỉnh cắt đôi: 'on'/'off' = đã đặt và driver nhận; 'none' = driver không có tuỳ chọn này;
 * 'error' = driver có nhưng không đặt được.
 */
export type CutState = 'on' | 'off' | 'none' | 'error'

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
# --- Tuỳ chọn cắt đôi trong Print Schema ---
$psf = 'http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework'
function QName($node, $q) {
  $i = $q.IndexOf(':')
  if ($i -lt 0) { return @('', $q) }
  return @($node.GetNamespaceOfPrefix($q.Substring(0, $i)), $q.Substring($i + 1))
}
function Label($node) {
  foreach ($p in $node.ChildNodes) {
    if ($p.LocalName -eq 'Property' -and $p.GetAttribute('name') -match 'DisplayName$') { return $p.InnerText.Trim() }
  }
  return ''
}
# Tìm tuỳ chọn cắt đôi: trả về tên (không gian tên + tên) của tính năng, lựa chọn bật và lựa chọn tắt.
function FindCut($caps, $feature, $on, $off) {
  foreach ($f in $caps.DocumentElement.ChildNodes) {
    if ($f.LocalName -ne 'Feature') { continue }
    $fq = QName $f $f.GetAttribute('name')
    if ((Label $f) -notmatch $feature -and $fq[1] -notmatch $feature) { continue }
    $yes = $null; $no = $null
    foreach ($o in $f.ChildNodes) {
      if ($o.LocalName -ne 'Option') { continue }
      $oq = QName $o $o.GetAttribute('name')
      $t = Label $o
      if (-not $t) { $t = $oq[1] }
      if ($t -match $off) { $no = $oq } elseif ($t -match $on) { $yes = $oq }
    }
    if ($yes -and $no) { return @{ f = $fq; on = $yes; off = $no } }
  }
  return $null
}
function ReadXml($stream) {
  $stream.Position = 0
  $x = New-Object System.Xml.XmlDocument
  $x.Load($stream)
  return $x
}
function TicketFeature($x, $fq) {
  foreach ($f in $x.DocumentElement.ChildNodes) {
    if ($f.LocalName -ne 'Feature') { continue }
    $q = QName $f $f.GetAttribute('name')
    if ($q[0] -eq $fq[0] -and $q[1] -eq $fq[1]) { return $f }
  }
  return $null
}
function SetCut($ps, $page, $strip, $a) {
  Add-Type -AssemblyName System.Printing, ReachFramework
  $feature = if ($a.cutFeature) { $a.cutFeature } else { '2\s*[-_]?\s*inch.*cut|cut.*2\s*[-_]?\s*inch|2x6.*cut|strip.*cut' }
  $on = if ($a.cutOn) { $a.cutOn } else { 'enable|^on$|^yes$|2\s*[-_]?\s*inch' }
  $off = if ($a.cutOff) { $a.cutOff } else { 'disable|^off$|^no$|none|without' }
  $m = [System.Runtime.InteropServices.Marshal]
  $k32 = Add-Type -PassThru -Namespace RonBooth -Name K32 -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GlobalLock(IntPtr h); [DllImport("kernel32.dll")] public static extern bool GlobalUnlock(IntPtr h); [DllImport("kernel32.dll")] public static extern IntPtr GlobalFree(IntPtr h); [DllImport("kernel32.dll")] public static extern IntPtr GlobalAlloc(uint f, UIntPtr n);'
  $conv = New-Object System.Printing.Interop.PrintTicketConverter $ps.PrinterName, ([System.Printing.Interop.PrintTicketConverter]::MaxPrintSchemaVersion)
  $queue = $null
  try {
    $h = $ps.GetHdevmode($page)
    $ptr = $k32::GlobalLock($h)
    # DEVMODEW: dmSize ở byte 68, dmDriverExtra ở byte 70.
    $n = [int]$m::ReadInt16($ptr, 68) + [int]$m::ReadInt16($ptr, 70)
    $dev = New-Object byte[] $n
    $m::Copy($ptr, $dev, 0, $n)
    [void]$k32::GlobalUnlock($h); [void]$k32::GlobalFree($h)
    $ticket = $conv.ConvertDevModeToPrintTicket($dev)
    $server = New-Object System.Printing.LocalPrintServer
    $queue = $server.GetPrintQueue($ps.PrinterName)
    $caps = ReadXml $queue.GetPrintCapabilitiesAsXml($ticket)
    $cut = FindCut $caps $feature $on $off
    if (-not $cut) {
      # Ghi lại các tuỳ chọn driver có, để biết driver gọi việc cắt đôi là gì.
      $script:cutInfo = (@($caps.DocumentElement.ChildNodes | Where-Object { $_.LocalName -eq 'Feature' } | ForEach-Object {
        $_.GetAttribute('name') + ' "' + (Label $_) + '": ' + (@($_.ChildNodes | Where-Object { $_.LocalName -eq 'Option' } | ForEach-Object { $_.GetAttribute('name') + ' "' + (Label $_) + '"' }) -join ', ')
      }) -join [Environment]::NewLine)
      return 'none'
    }
    $want = if ($strip) { $cut.on } else { $cut.off }

    $x = ReadXml $ticket.GetXmlStream()
    $old = TicketFeature $x $cut.f
    if ($old) { [void]$x.DocumentElement.RemoveChild($old) }
    # Driver chỉ nhận tên có tiền tố khai báo ở thẻ gốc, và thẻ con dùng đúng tiền tố của Print Schema.
    $root = $x.DocumentElement
    $name = {
      param($q, $new)
      $p = $root.GetPrefixOfNamespace($q[0])
      if (-not $p) { $p = $new; $root.SetAttribute('xmlns:' + $p, $q[0]) }
      return $p + ':' + $q[1]
    }
    $f = $x.CreateElement($root.Prefix, 'Feature', $psf)
    $f.SetAttribute('name', (& $name $cut.f 'rbf'))
    $o = $x.CreateElement($root.Prefix, 'Option', $psf)
    $o.SetAttribute('name', (& $name $want 'rbo'))
    [void]$f.AppendChild($o); [void]$root.AppendChild($f)
    $ms = New-Object System.IO.MemoryStream
    $x.Save($ms); $ms.Position = 0
    try {
      $new = $conv.ConvertPrintTicketToDevMode((New-Object System.Printing.PrintTicket $ms), [System.Printing.Interop.BaseDevModeType]::UserDefault)
    } catch { throw ($_.Exception.Message + ' | ' + $f.OuterXml) }

    # Đọc ngược lại để chắc driver đã nhận.
    $back = TicketFeature (ReadXml $conv.ConvertDevModeToPrintTicket($new).GetXmlStream()) $cut.f
    $got = $null
    if ($back) { foreach ($c in $back.ChildNodes) { if ($c.LocalName -eq 'Option') { $got = QName $c $c.GetAttribute('name') } } }
    if (-not $got -or $got[1] -ne $want[1]) { return 'error' }
    $h2 = $k32::GlobalAlloc(2, [UIntPtr]::new([uint32]$new.Length))
    $ptr = $k32::GlobalLock($h2)
    $m::Copy($new, 0, $ptr, $new.Length)
    [void]$k32::GlobalUnlock($h2)
    $ps.SetHdevmode($h2); $page.SetHdevmode($h2)
    [void]$k32::GlobalFree($h2)
    if ($strip) { return 'on' } else { return 'off' }
  } finally {
    if ($queue) { $queue.Dispose() }
    $conv.Dispose()
  }
}

function Reply($o) { [Console]::Out.WriteLine('RB:' + (ConvertTo-Json -InputObject $o -Compress -Depth 4)) }
try {
  Add-Type -AssemblyName System.Drawing
  $a = $env:RONBOOTH_PRINT | ConvertFrom-Json
  if ($a.mode -eq 'findcut') {
    $x = New-Object System.Xml.XmlDocument
    $x.LoadXml($a.xml)
    $c = FindCut $x '2\s*[-_]?\s*inch.*cut' 'enable|^on$' 'disable|^off$'
    Reply @{ ok = $true; found = $(if ($c) { @($c.f[1], $c.on[1], $c.off[1]) } else { @() }) }
    exit 0
  }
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
  # Lỗi ở bước cắt đôi không được làm hỏng lệnh in.
  $cut = $null
  if ($null -ne $a.strip) {
    try { $cut = SetCut $ps $page ([bool]$a.strip) $a } catch { $cut = 'error'; $cutError = $_.Exception.Message }
    $page.Margins = New-Object System.Drawing.Printing.Margins 0, 0, 0, 0
  }
  for ($i = 0; $i -lt $times; $i++) { $doc.Print() }
  $img.Dispose()
  if ($script:pageError) { throw $script:pageError }
  Reply @{ ok = $true; paper = $page.PaperSize.PaperName; landscape = $page.Landscape; cut = $cut; cutError = $(if ($cutError) { $cutError } else { $script:cutInfo }) }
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
  cut?: CutState | null
  cutError?: string | null
  found?: string[]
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
export async function printWindows(job: WinPrintJob & { printToFile?: string; cutFeature?: string; cutOn?: string; cutOff?: string }): Promise<{ paper?: string; landscape?: boolean; cut?: CutState; cutDetail?: string }> {
  const r = await runScript({ mode: 'print', ...job }, 60000)
  return { paper: r.paper, landscape: r.landscape, ...(r.cut ? { cut: r.cut } : {}), ...(r.cutError ? { cutDetail: r.cutError } : {}) }
}

/** Tìm tuỳ chọn cắt đôi trong PrintCapabilities (dùng khi kiểm thử): [tính năng, bật, tắt]. */
export async function findCutOption(xml: string): Promise<string[]> {
  return (await runScript({ mode: 'findcut', xml }, 30000)).found ?? []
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
