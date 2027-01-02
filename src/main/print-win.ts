import { spawn } from 'node:child_process'
import path from 'node:path'
import { MaybePrinted, type QueueState } from './print-pool'
import type { PresetKey, PresetAlt, PresetReply, PresetResult, PresetState, PrintMedia, PrintQuality, PrintSetup } from '@shared/print-preset'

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
  /** Máy in không có khổ đúng cỡ thì báo lỗi, không in ra khổ đang đặt (vd. báo A4 gửi nhầm sang máy in ảnh 4x6). */
  mustFit?: boolean
  /** Khung dải 2x6: true = bật cắt đôi, false = tắt. Bỏ trống thì giữ theo driver. */
  strip?: boolean
  /** Cài đặt driver đã lưu (DEVMODE, base64) từ bảng cài đặt của hãng; có thì dùng nguyên, không tự chỉnh cắt. */
  devmode?: string
}

/**
 * Kết quả chỉnh cắt đôi: 'on'/'off' = đã đặt và driver nhận; 'none' = driver không có tuỳ chọn này;
 * 'error' = driver có nhưng không đặt được; 'driver' = in theo cài đặt driver đã lưu.
 */
export type CutState = 'on' | 'off' | 'none' | 'error' | 'driver'

export const NO_A4 = 'Máy in này không có khổ A4. Vào Admin > Máy in, chọn máy in A4 ở ô Máy in khổ A4.'

/** Hàm PowerShell đọc Print Schema, dùng chung cho lệnh in và đặt nhanh chất lượng. */
const SCHEMA = String.raw`# --- Tuỳ chọn cắt đôi trong Print Schema ---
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
`

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
${SCHEMA}# Bản tóm tắt các tuỳ chọn trong một PrintTicket, để ghi nhật ký.
function Brief($x) {
  return (@($x.DocumentElement.ChildNodes | Where-Object { $_.LocalName -eq 'Feature' } | ForEach-Object {
    $_.GetAttribute('name') + '=' + (@($_.ChildNodes | Where-Object { $_.LocalName -eq 'Option' } | ForEach-Object { $_.GetAttribute('name') }) -join '+')
  }) -join '; ')
}
# Nhận và trả về DEVMODE dạng byte; $script:cutState là kết quả.
function SetCut($dev, $printer, $strip, $a) {
  Add-Type -AssemblyName System.Printing, ReachFramework
  $feature = if ($a.cutFeature) { $a.cutFeature } else { '2\s*[-_]?\s*inch.*cut|cut.*2\s*[-_]?\s*inch|2x6.*cut|strip.*cut' }
  $on = if ($a.cutOn) { $a.cutOn } else { 'enable|^on$|^yes$|2\s*[-_]?\s*inch' }
  $off = if ($a.cutOff) { $a.cutOff } else { 'disable|^off$|^no$|none|without' }
  $conv = New-Object System.Printing.Interop.PrintTicketConverter $printer, ([System.Printing.Interop.PrintTicketConverter]::MaxPrintSchemaVersion)
  $queue = $null
  try {
    $ticket = $conv.ConvertDevModeToPrintTicket($dev)
    $server = New-Object System.Printing.LocalPrintServer
    $queue = $server.GetPrintQueue($printer)
    $caps = ReadXml $queue.GetPrintCapabilitiesAsXml($ticket)
    $cut = FindCut $caps $feature $on $off
    if (-not $cut) {
      # Ghi lại các tuỳ chọn driver có, để biết driver gọi việc cắt đôi là gì.
      $script:cutInfo = (@($caps.DocumentElement.ChildNodes | Where-Object { $_.LocalName -eq 'Feature' } | ForEach-Object {
        $_.GetAttribute('name') + ' "' + (Label $_) + '": ' + (@($_.ChildNodes | Where-Object { $_.LocalName -eq 'Option' } | ForEach-Object { $_.GetAttribute('name') + ' "' + (Label $_) + '"' }) -join ', ')
      }) -join [Environment]::NewLine)
      $script:cutState = 'none'
      return $dev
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
    if (-not $got -or $got[1] -ne $want[1]) { throw ('Driver không nhận | ' + $f.OuterXml) }
    $script:cutState = if ($strip) { 'on' } else { 'off' }
    $script:cutInfo = $cut.f[1] + ' -> ' + $want[1] + [Environment]::NewLine + 'trước: ' + (Brief (ReadXml $ticket.GetXmlStream())) + [Environment]::NewLine + 'sau: ' + (Brief (ReadXml $conv.ConvertDevModeToPrintTicket($new).GetXmlStream()))
    return $new
  } finally {
    if ($queue) { $queue.Dispose() }
    $conv.Dispose()
  }
}

# Đặt số bản trong DEVMODE (dmFields ở byte 72, DM_COPIES = 0x100; dmCopies ở byte 86) rồi để driver đồng bộ phần riêng.
function FixCopies($dev, $name, $n) {
  $dev = [byte[]]$dev.Clone()
  $dev[73] = $dev[73] -bor 1
  [BitConverter]::GetBytes([int16]$n).CopyTo($dev, 86)
  $w = [RonBooth.Gdi]; $m = [System.Runtime.InteropServices.Marshal]; $z = [IntPtr]::Zero; $h = $z
  if (-not $w::OpenPrinter($name, [ref]$h, $z)) { return $dev }
  try {
    $len = [Math]::Max($w::DocumentProperties($z, $h, $name, $z, $z, 0), $dev.Length)
    # Bộ nhớ này tự trả lại khi lệnh in chạy xong và thoát.
    $in = $m::AllocHGlobal($len); $out = $m::AllocHGlobal($len)
    $m::Copy($dev, 0, $in, $dev.Length)
    # DM_OUT_BUFFER 2 + DM_IN_BUFFER 8, không mở bảng nào.
    if ($w::DocumentProperties($z, $h, $name, $out, $in, 10) -ne 1) { return $dev }
    $b = New-Object byte[] ($m::ReadInt16($out, 68) + $m::ReadInt16($out, 70))
    $m::Copy($out, $b, 0, $b.Length)
    if ([BitConverter]::ToInt16($b, 86) -eq $n) { return $b }
    return $dev
  } catch { return $dev } finally { [void]$w::ClosePrinter($h) }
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
  if ($a.devmode) {
    $raw = [Convert]::FromBase64String($a.devmode)
    $m = [System.Runtime.InteropServices.Marshal]
    # PrinterSettings nhận HGLOBAL cố định (GMEM_FIXED), chính là con trỏ của AllocHGlobal.
    $h = $m::AllocHGlobal($raw.Length)
    $m::Copy($raw, 0, $h, $raw.Length)
    $ps.SetHdevmode($h); $page.SetHdevmode($h)
    $m::FreeHGlobal($h)
  }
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
  # Dải cắt đôi: DNP hướng dẫn dùng khổ PR (4x6).
  if (-not $pick -and $a.strip -and -not $a.devmode) { $pick = $all | Where-Object { $_.PaperName -match '^PR\s*\(4x6\)$' } | Select-Object -First 1 }
  if (-not $pick -and (Off $cur) -le 30) { $pick = $cur }
  if (-not $pick) { $pick = $all | Where-Object { (Off $_) -le 30 } | Sort-Object { Off $_ } | Select-Object -First 1 }
  if (-not $pick -and $a.mustFit -and -not $a.devmode) { throw 'NO_SIZE' }
  if ($pick) { $page.PaperSize = $pick }

  $img = [System.Drawing.Image]::FromFile($a.file)
  # Xoay trang theo chiều ảnh, dù driver khai báo khổ giấy nằm hay đứng.
  $page.Landscape = $false
  $b = $page.Bounds
  if (($img.Width -gt $img.Height) -ne ($b.Width -gt $b.Height)) { $page.Landscape = $true }
  $n = [Math]::Max(1, [int]$a.copies)
  if ($n -le $ps.MaximumCopies) { $ps.Copies = $n; $times = 1 } else { $ps.Copies = 1; $times = $n }

  # Từ đây tự gọi GDI với đúng DEVMODE cuối cùng, để tuỳ chọn riêng của driver (cắt đôi) tới được máy in.
  # Viết tắt ~ và @ cho gọn: dòng lệnh của Windows có giới hạn độ dài.
  Add-Type -Namespace RonBooth -Name Gdi -MemberDefinition ('[StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public class DOCINFO { public int size; public string name; public string output; public string type; public int flags; } @, CharSet=CharSet.Unicode)] ~IntPtr CreateDC(string d, string n, IntPtr o, IntPtr m); @)] ~bool DeleteDC(IntPtr h); @)] ~int GetDeviceCaps(IntPtr h, int i); @, CharSet=CharSet.Unicode)] ~int StartDoc(IntPtr h, [In] DOCINFO d); @)] ~int StartPage(IntPtr h); @)] ~int EndPage(IntPtr h); @)] ~int EndDoc(IntPtr h); @)] ~int AbortDoc(IntPtr h); [DllImport("kernel32.dll")] ~IntPtr GlobalLock(IntPtr h); [DllImport("kernel32.dll")] ~bool GlobalUnlock(IntPtr h); [DllImport("kernel32.dll")] ~IntPtr GlobalFree(IntPtr h); [DllImport("winspool.drv", CharSet=CharSet.Unicode)] ~bool OpenPrinter(string n, out IntPtr h, IntPtr d); [DllImport("winspool.drv")] ~bool ClosePrinter(IntPtr h); [DllImport("winspool.drv", CharSet=CharSet.Unicode)] ~int DocumentProperties(IntPtr w, IntPtr h, string n, IntPtr o, IntPtr i, int m);'.Replace('~', 'public static extern ').Replace('@', '[DllImport("gdi32.dll"'))
  $m = [System.Runtime.InteropServices.Marshal]
  $h = $ps.GetHdevmode($page)
  $ptr = [RonBooth.Gdi]::GlobalLock($h)
  # DEVMODEW: dmSize ở byte 68, dmDriverExtra ở byte 70, dmOrientation ở byte 76.
  $size = [int]$m::ReadInt16($ptr, 68)
  $extra = [int]$m::ReadInt16($ptr, 70)
  $dev = New-Object byte[] ($size + $extra)
  $m::Copy($ptr, $dev, 0, $dev.Length)
  [void][RonBooth.Gdi]::GlobalUnlock($h); [void][RonBooth.Gdi]::GlobalFree($h)

  $script:cutState = $null; $script:cutInfo = $null
  if ($a.devmode) {
    # Giữ nguyên phần tuỳ chọn riêng của driver trong cài đặt đã lưu.
    $rs = [int][BitConverter]::ToInt16($raw, 68)
    if ([int][BitConverter]::ToInt16($raw, 70) -eq $extra) { [Array]::Copy($raw, $rs, $dev, $size, $extra) }
    $script:cutState = 'driver'
  } elseif ($null -ne $a.strip) {
    # Lỗi ở bước cắt đôi không được làm hỏng lệnh in.
    try { $dev = [byte[]](SetCut $dev $ps.PrinterName ([bool]$a.strip) $a) } catch { $script:cutState = 'error'; $script:cutInfo = $_.Exception.Message }
  }

  # Máy A4: có hãng (Brother) cất số bản cả trong phần riêng của driver, nên số bản cũ trong cài đặt đã lưu vẫn được in.
  # Ghi số bản của lệnh này vào phần chung rồi nhờ driver đồng bộ lại phần riêng.
  $savedCopies = $null
  if ($a.mustFit) {
    if ($raw) { $savedCopies = [int][BitConverter]::ToInt16($raw, 86) }
    $dev = [byte[]](FixCopies $dev $ps.PrinterName ([int]$ps.Copies))
  }

  $ptr = $m::AllocHGlobal($dev.Length)
  $m::Copy($dev, 0, $ptr, $dev.Length)
  $dc = [RonBooth.Gdi]::CreateDC('WINSPOOL', $ps.PrinterName, [IntPtr]::Zero, $ptr)
  if ($dc -eq [IntPtr]::Zero) { throw 'Không mở được máy in' }
  try {
    $di = New-Object RonBooth.Gdi+DOCINFO
    $di.size = $m::SizeOf($di); $di.name = 'RonBooth'
    if ($a.printToFile) { $di.output = $a.printToFile }
    # Cả tờ giấy (PHYSICALWIDTH/HEIGHT) và phần lề máy không in được (PHYSICALOFFSETX/Y), tính bằng điểm in.
    $pw = [RonBooth.Gdi]::GetDeviceCaps($dc, 110); $ph = [RonBooth.Gdi]::GetDeviceCaps($dc, 111)
    $ox = [RonBooth.Gdi]::GetDeviceCaps($dc, 112); $oy = [RonBooth.Gdi]::GetDeviceCaps($dc, 113)
    # Phủ kín tờ giấy, phần thừa (nếu tỉ lệ lệch) bị cắt đều hai bên.
    $k = [Math]::Max($pw / $img.Width, $ph / $img.Height)
    $w = $img.Width * $k; $hh = $img.Height * $k
    for ($i = 0; $i -lt $times; $i++) {
      if ([RonBooth.Gdi]::StartDoc($dc, $di) -le 0) { throw 'Windows không nhận lệnh in' }
      # Từ đây máy có thể đã in: app dựa vào dòng này để không gửi lại sang máy khác.
      [Console]::Out.WriteLine('RBSENT'); $script:sent = $true
      try {
        if ([RonBooth.Gdi]::StartPage($dc) -le 0) { throw 'Máy in không nhận trang in' }
        $g = [System.Drawing.Graphics]::FromHdc($dc)
        $g.PageUnit = [System.Drawing.GraphicsUnit]::Pixel
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $g.DrawImage($img, (New-Object System.Drawing.RectangleF (($pw - $w) / 2 - $ox), (($ph - $hh) / 2 - $oy), $w, $hh))
        $g.Dispose()
        if ([RonBooth.Gdi]::EndPage($dc) -le 0) { throw 'Gửi ảnh tới máy in bị lỗi' }
      } catch { [void][RonBooth.Gdi]::AbortDoc($dc); $script:sent = $i -gt 0; throw }
      if ([RonBooth.Gdi]::EndDoc($dc) -le 0) { throw 'Gửi ảnh tới máy in bị lỗi' }
    }
  } finally { [void][RonBooth.Gdi]::DeleteDC($dc); $m::FreeHGlobal($ptr) }
  $img.Dispose()
  Reply @{ ok = $true; paper = $page.PaperSize.PaperName; landscape = ([BitConverter]::ToInt16($dev, 76) -eq 2); cut = $script:cutState; cutError = $script:cutInfo; savedCopies = $savedCopies; copies = [int][BitConverter]::ToInt16($dev, 86) }
} catch {
  $m = $_.Exception.Message
  if ($_.Exception.InnerException) { $m = $_.Exception.InnerException.Message }
  Reply @{ ok = $false; error = $m; sent = [bool]$script:sent }
  exit 1
}
`

/** Mở bảng cài đặt của chính driver (Printing Preferences) và trả về cài đặt người dùng chọn, không đổi mặc định của Windows. */
const SETUP_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
function Reply($o) { [Console]::Out.WriteLine('RB:' + (ConvertTo-Json $o -Compress)) }
try {
  Add-Type -AssemblyName System.Drawing, System.Windows.Forms
  $a = $env:RONBOOTH_PRINT | ConvertFrom-Json
  $ps = New-Object System.Drawing.Printing.PrinterSettings
  if ($a.printer) { $ps.PrinterName = $a.printer }
  if (-not $ps.IsValid) { throw 'NO_PRINTER' }
  $name = $ps.PrinterName
  $w = Add-Type -PassThru -Namespace RonBooth -Name Spool -MemberDefinition '[DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool OpenPrinter(string n, out IntPtr h, IntPtr d); [DllImport("winspool.drv")] public static extern bool ClosePrinter(IntPtr h); [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] public static extern int DocumentProperties(IntPtr w, IntPtr h, string n, IntPtr o, IntPtr i, int m); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);'
  $m = [System.Runtime.InteropServices.Marshal]
  $h = [IntPtr]::Zero
  if (-not $w::OpenPrinter($name, [ref]$h, [IntPtr]::Zero)) { throw 'NO_PRINTER' }
  try {
    $size = $w::DocumentProperties([IntPtr]::Zero, $h, $name, [IntPtr]::Zero, [IntPtr]::Zero, 0)
    if ($size -le 0) { throw 'Driver không trả về cài đặt' }
    $out = $m::AllocHGlobal($size)
    $in = [IntPtr]::Zero
    if ($a.devmode) {
      $raw = [Convert]::FromBase64String($a.devmode)
      $in = $m::AllocHGlobal([Math]::Max($size, $raw.Length))
      $m::Copy($raw, 0, $in, $raw.Length)
    }
    # DM_OUT_BUFFER 2, DM_IN_PROMPT 4, DM_IN_BUFFER 8
    $mode = 2
    if ($in -ne [IntPtr]::Zero) { $mode = $mode -bor 8 }
    $owner = [IntPtr]::Zero
    if (-not $a.quiet) {
      $mode = $mode -bor 4
      if ($a.owner) { $owner = [IntPtr][int64]$a.owner }
      # Tiến trình chạy ẩn nên Windows ẩn luôn bảng cài đặt: canh khi bảng mở thì cho hiện lên.
      $script:win = $w
      $t = New-Object System.Windows.Forms.Timer
      $t.Interval = 200
      $t.add_Tick({
        $d = [IntPtr]::Zero
        while (($d = $script:win::FindWindowEx([IntPtr]::Zero, $d, '#32770', [NullString]::Value)) -ne [IntPtr]::Zero) {
          $p = [uint32]0
          [void]$script:win::GetWindowThreadProcessId($d, [ref]$p)
          if ($p -eq $PID -and -not $script:win::IsWindowVisible($d)) {
            [void]$script:win::ShowWindow($d, 5); [void]$script:win::SetForegroundWindow($d)
          }
        }
      })
      $t.Start()
    }
    $r = $w::DocumentProperties($owner, $h, $name, $out, $in, $mode)
    if ($r -lt 0) { throw 'Không mở được bảng cài đặt của driver' }
    if (-not $a.quiet -and $r -ne 1) { Reply @{ ok = $true; printer = $name }; exit 0 }
    $n = [int]$m::ReadInt16($out, 68) + [int]$m::ReadInt16($out, 70)
    $b = New-Object byte[] $n
    $m::Copy($out, $b, 0, $n)
    Reply @{ ok = $true; printer = $name; devmode = [Convert]::ToBase64String($b) }
  } finally { [void]$w::ClosePrinter($h) }
} catch {
  $msg = $_.Exception.Message
  Reply @{ ok = $false; error = $msg }
  exit 1
}
`

/**
 * Cài đặt in báo A4: chất lượng, loại giấy, tràn viền hoặc chừa lề, luôn in một mặt.
 * Làm qua PrintTicket để driver tự ghi vào phần cài đặt riêng của hãng, rồi đọc ngược lại xem driver có nhận không.
 */
const PRESET_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
${SCHEMA}
# Tìm lựa chọn theo tên chuẩn của Windows trước, không có thì theo nhãn của hãng.
function FindOption($caps, $want) {
  foreach ($f in $caps.DocumentElement.ChildNodes) {
    if ($f.LocalName -ne 'Feature') { continue }
    $fq = QName $f $f.GetAttribute('name')
    if ($fq[1] -notmatch $want.feature) { continue }
    $opts = @($f.ChildNodes | Where-Object { $_.LocalName -eq 'Option' -and $_.GetAttribute('name') })
    foreach ($n in @($want.option)) { foreach ($o in $opts) { $q = QName $o $o.GetAttribute('name'); if ($q[1] -eq $n) { return @{ f = $fq; o = $q } } } }
    foreach ($o in $opts) { if ((Label $o) -match $want.label) { return @{ f = $fq; o = (QName $o $o.GetAttribute('name')) } } }
  }
  return $null
}
function PutOption($x, $hit) {
  $old = TicketFeature $x $hit.f
  if ($old) { [void]$x.DocumentElement.RemoveChild($old) }
  $root = $x.DocumentElement
  $names = @()
  foreach ($q in @($hit.f, $hit.o)) {
    $p = $root.GetPrefixOfNamespace($q[0])
    if (-not $p) { $p = 'rb' + $root.Attributes.Count; $root.SetAttribute('xmlns:' + $p, $q[0]) }
    $names += ($p + ':' + $q[1])
  }
  $f = $x.CreateElement($root.Prefix, 'Feature', $psf); $f.SetAttribute('name', $names[0])
  $o = $x.CreateElement($root.Prefix, 'Option', $psf); $o.SetAttribute('name', $names[1])
  [void]$f.AppendChild($o); [void]$root.AppendChild($f)
}
function HasOption($x, $hit) {
  $f = TicketFeature $x $hit.f
  if (-not $f) { return $false }
  foreach ($o in $f.ChildNodes) {
    if ($o.LocalName -ne 'Option') { continue }
    $q = QName $o $o.GetAttribute('name')
    if ($q[0] -eq $hit.o[0] -and $q[1] -eq $hit.o[1]) { return $true }
  }
  return $false
}
function Reply($o) { [Console]::Out.WriteLine('RB:' + (ConvertTo-Json -InputObject $o -Compress -Depth 4)) }
# Trạng thái là @{ dev = DEVMODE } (máy in thật) hoặc @{ x = PrintTicket } (kiểm thử).
function XmlOf($st) { if ($st.x) { return $st.x }; return ReadXml $conv.ConvertDevModeToPrintTicket($st.dev).GetXmlStream() }
# Đặt một lựa chọn; trả về trạng thái mới, hoặc không trả gì nếu driver không nhận.
function TryPut($st, $hit) {
  try {
    if ($st.x) {
      $x = $st.x.Clone(); PutOption $x $hit
      foreach ($f in @($a.forbid)) { if ($f -and -not @($f | Where-Object { $x.OuterXml -notmatch (':' + $_ + '"') })) { return $null } }
      return @{ x = $x }
    }
    $x = XmlOf $st; PutOption $x $hit
    $ms = New-Object System.IO.MemoryStream
    $x.Save($ms); $ms.Position = 0
    $new = @{ dev = [byte[]]$conv.ConvertPrintTicketToDevMode((New-Object System.Printing.PrintTicket $ms), [System.Printing.Interop.BaseDevModeType]::UserDefault) }
    if (HasOption (XmlOf $new) $hit) { return $new }
  } catch {}
  return $null
}
# Vùng in của driver phủ kín tờ giấy = đang tràn viền, kể cả khi driver không khai báo mục này với Windows.
function Edge($st) {
  if ($st.x) { return $false }
  $p = $m::AllocHGlobal($st.dev.Length); $m::Copy($st.dev, 0, $p, $st.dev.Length)
  $dc = [RonBooth.Mem]::CreateIC('WINSPOOL', $name, [IntPtr]::Zero, $p)
  try {
    if ($dc -eq [IntPtr]::Zero) { return $false }
    $c = @{}; foreach ($i in 8, 10, 110, 111, 112, 113) { $c[$i] = [RonBooth.Mem]::GetDeviceCaps($dc, $i) }
    return ($c[112] -le 2 -and $c[113] -le 2 -and $c[8] -ge $c[110] - 4 -and $c[10] -ge $c[111] - 4)
  } finally { if ($dc -ne [IntPtr]::Zero) { [void][RonBooth.Mem]::DeleteDC($dc) }; $m::FreeHGlobal($p) }
}
function Run($st, $caps) {
  $res = @{}; $first = $st
  # Đặt lần lượt từng mục: mục này bị từ chối thì các mục khác vẫn giữ.
  foreach ($w in $a.want) {
    $hit = FindOption $caps $w
    if (-not $hit) { $res[$w.key] = 'none'; continue }
    $new = TryPut $st $hit
    if ($new) { $st = $new; $res[$w.key] = 'ok' } else { $res[$w.key] = 'refused' }
  }
  # Mục đặt sau có thể làm driver đổi mục đặt trước, nên kiểm tra lại tất cả lần cuối.
  $end = XmlOf $st
  foreach ($w in $a.want) { if ($res[$w.key] -eq 'ok' -and -not (HasOption $end (FindOption $caps $w))) { $res[$w.key] = 'refused' } }
  $edge = Edge $st
  if ($a.borderless -and $edge) { $res['borderless'] = 'ok' }
  # Cài đặt thật đang có, đọc lại từ driver.
  $now = @{}
  foreach ($w in $a.all) {
    if ($now.ContainsKey($w.key)) { continue }
    $hit = FindOption $caps $w
    if ($hit -and (HasOption $end $hit)) { $now[$w.key] = $w.value }
  }
  if ($now['borderless'] -ne 'on') { $now['borderless'] = $(if ($edge) { 'on' } else { 'off' }) }
  # Không tràn viền được: thử xem loại giấy và chất lượng nào thì driver cho.
  $alts = @()
  if ($a.borderless -and $res['borderless'] -ne 'ok') {
    $b = FindOption $caps ($a.want | Where-Object { $_.key -eq 'borderless' })
    if ($b) {
      foreach ($mw in @($a.all | Where-Object { $_.key -eq 'media' })) {
        $mh = FindOption $caps $mw
        if (-not $mh) { continue }
        foreach ($qw in @($a.all | Where-Object { $_.key -eq 'quality' })) {
          $qh = FindOption $caps $qw
          if (-not $qh) { continue }
          $t = $first
          foreach ($hit in $mh, $qh, $b) { if ($t) { $t = TryPut $t $hit } }
          if (-not $t) { continue }
          $e = XmlOf $t
          if ((HasOption $e $mh) -and (HasOption $e $qh) -and (HasOption $e $b)) { $alts += @{ media = $mw.value; quality = $qw.value }; break }
        }
      }
    }
  }
  return @{ st = $st; res = $res; now = $now; alts = $alts }
}
try {
  $a = $env:RONBOOTH_PRINT | ConvertFrom-Json
  if ($a.mode -eq 'schema') {
    # Kiểm thử: chỉ thử phần đọc và ghi XML, "forbid" giả lập các tổ hợp driver từ chối.
    $caps = New-Object System.Xml.XmlDocument; $caps.LoadXml($a.caps)
    $x = New-Object System.Xml.XmlDocument; $x.LoadXml($a.ticket)
    $r = Run @{ x = $x } $caps
    Reply @{ ok = $true; applied = $r.res; now = $r.now; alts = @($r.alts); xml = $r.st.x.OuterXml }
    exit 0
  }
  Add-Type -AssemblyName System.Drawing, System.Printing, ReachFramework
  Add-Type -Namespace RonBooth -Name Mem -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GlobalLock(IntPtr h); [DllImport("kernel32.dll")] public static extern bool GlobalUnlock(IntPtr h); [DllImport("kernel32.dll")] public static extern IntPtr GlobalFree(IntPtr h); [DllImport("gdi32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr CreateIC(string d, string n, IntPtr o, IntPtr m); [DllImport("gdi32.dll")] public static extern bool DeleteDC(IntPtr h); [DllImport("gdi32.dll")] public static extern int GetDeviceCaps(IntPtr h, int i);'
  $m = [System.Runtime.InteropServices.Marshal]
  $ps = New-Object System.Drawing.Printing.PrinterSettings
  if ($a.printer) { $ps.PrinterName = $a.printer }
  if (-not $ps.IsValid) { throw 'NO_PRINTER' }
  $name = $ps.PrinterName
  $page = $ps.DefaultPageSettings
  $raw = $null
  if ($a.devmode) {
    $raw = [Convert]::FromBase64String($a.devmode)
    $h = $m::AllocHGlobal($raw.Length); $m::Copy($raw, 0, $h, $raw.Length)
    $ps.SetHdevmode($h); $page.SetHdevmode($h); $m::FreeHGlobal($h)
  }
  function IsA4($p) { [Math]::Abs([Math]::Min($p.Width, $p.Height) - 827) -le 5 -and [Math]::Abs([Math]::Max($p.Width, $p.Height) - 1169) -le 5 }
  $full = 'borderless|tràn viền'
  $cur = $page.PaperSize
  $want = $(if ($null -ne $a.borderless) { [bool]$a.borderless } else { $cur.PaperName -match $full })
  $pick = @($ps.PaperSizes) | Where-Object { IsA4 $_ } | Sort-Object { [int](($_.PaperName -match $full) -ne $want) } | Select-Object -First 1
  if (-not $pick) { throw 'NO_SIZE' }
  if ($raw -and (IsA4 $cur) -and ($cur.PaperName -match $full) -eq ($pick.PaperName -match $full)) { $dev = $raw } else {
    $page.PaperSize = $pick
    $h = $ps.GetHdevmode($page)
    $ptr = [RonBooth.Mem]::GlobalLock($h)
    $size = [int]$m::ReadInt16($ptr, 68); $extra = [int]$m::ReadInt16($ptr, 70)
    $dev = New-Object byte[] ($size + $extra)
    $m::Copy($ptr, $dev, 0, $dev.Length)
    [void][RonBooth.Mem]::GlobalUnlock($h); [void][RonBooth.Mem]::GlobalFree($h)
    if ($raw -and [int][BitConverter]::ToInt16($raw, 70) -eq $extra) { [Array]::Copy($raw, [int][BitConverter]::ToInt16($raw, 68), $dev, $size, $extra) }
  }
  $conv = New-Object System.Printing.Interop.PrintTicketConverter $name, ([System.Printing.Interop.PrintTicketConverter]::MaxPrintSchemaVersion)
  $queue = $null
  try {
    $queue = (New-Object System.Printing.LocalPrintServer).GetPrintQueue($name)
    $caps = ReadXml $queue.GetPrintCapabilitiesAsXml($conv.ConvertDevModeToPrintTicket($dev))
    $r = Run @{ dev = [byte[]]$dev } $caps
    # Có hãng làm tràn viền bằng khổ giấy riêng thay vì một mục bật tắt.
    if ($pick.PaperName -match $full) { $r.now['borderless'] = 'on'; if ($a.borderless) { $r.res['borderless'] = 'ok'; $r.alts = @() } }
    # Các mục driver khai báo, để ghi nhật ký.
    $info = @($caps.DocumentElement.ChildNodes | Where-Object { $_.LocalName -eq 'Feature' -and $_.GetAttribute('name') -match 'Borderless|MediaType|OutputQuality|Duplex' } | ForEach-Object { $_.GetAttribute('name') + ': ' + (@($_.ChildNodes | Where-Object { $_.LocalName -eq 'Option' } | ForEach-Object { $_.GetAttribute('name') + '(' + (Label $_) + ')' }) -join ', ') }) -join '; '
    Reply @{ ok = $true; printer = $name; paper = $pick.PaperName; devmode = [Convert]::ToBase64String($r.st.dev); applied = $r.res; now = $r.now; alts = @($r.alts); driver = [string]$queue.QueueDriver.Name; info = $info }
  } finally {
    if ($queue) { $queue.Dispose() }
    $conv.Dispose()
  }
} catch {
  $msg = $_.Exception.Message
  if ($_.Exception.InnerException) { $msg = $_.Exception.InnerException.Message }
  Reply @{ ok = $false; error = $msg }
  exit 1
}
`

/** Đọc hàng chờ và lỗi của các máy in, để chia tờ cho máy rảnh. */
const QUEUE_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
try {
  $a = $env:RONBOOTH_PRINT | ConvertFrom-Json
  Add-Type -AssemblyName System.Printing
  $server = New-Object System.Printing.LocalPrintServer
  $out = @{}
  foreach ($n in $a.names) {
    try {
      $q = $server.GetPrintQueue($n)
      $q.Refresh()
      $why = $null
      $ids = @()
      foreach ($j in @($q.GetPrintJobInfoCollection())) {
        if (-not $j -or $j.IsDeleted -or $j.IsPrinted -or $j.IsCompleted) { continue }
        $ids += [int]$j.JobIdentifier
        if ($j.IsPaperOut) { $why = 'hết giấy' } elseif ($j.IsOffline) { $why = 'máy tắt hoặc mất kết nối' } elseif (-not $why -and ($j.IsInError -or $j.IsBlocked -or $j.IsUserInterventionRequired)) { $why = 'lệnh in bị lỗi' }
      }
      if ($q.IsPaused) { $why = 'hàng in đang tạm dừng' }
      elseif ($q.IsOutOfPaper) { $why = 'hết giấy' }
      elseif ($q.IsPaperJammed) { $why = 'kẹt giấy' }
      elseif ($q.IsDoorOpened) { $why = 'nắp đang mở' }
      elseif ($q.IsOffline -or $q.IsWorkOfflineEnabled -or $q.IsNotAvailable) { $why = 'máy tắt hoặc mất kết nối' }
      elseif (-not $why -and ($q.HasPaperProblem -or $q.IsInError -or $q.NeedUserIntervention)) { $why = 'máy đang báo lỗi' }
      $s = @{ jobs = @($ids | Sort-Object | ForEach-Object { [string]$_ }) }
      if ($why) { $s.problem = $why }
      $out[$n] = $s
      $q.Dispose()
    } catch { $out[$n] = @{ jobs = @(); problem = 'không thấy máy in trong Windows' } }
  }
  [Console]::Out.WriteLine('RB:' + (ConvertTo-Json -InputObject @{ ok = $true; queues = $out } -Compress -Depth 5))
} catch {
  [Console]::Out.WriteLine('RB:' + (ConvertTo-Json -InputObject @{ ok = $false; error = $_.Exception.Message } -Compress))
  exit 1
}
`

export async function winQueues(names: string[]): Promise<Record<string, QueueState>> {
  return (await runScript({ names }, 10000, QUEUE_SCRIPT)).queues ?? {}
}

interface PresetWant {
  key: PresetKey
  /** Tên tính năng và lựa chọn chuẩn trong Print Schema; `label` là nhãn dự phòng khi hãng đặt tên riêng. */
  feature: string
  option: string[]
  label: string
}

/** Các mục cần đặt trong driver, theo thứ tự. */
export function presetWants(s: Partial<PrintSetup>): PresetWant[] {
  const q = s.quality && {
    fast: { option: ['Draft'], label: 'draft|fast|eco|nháp|nhanh' },
    normal: { option: ['Normal'], label: '^(normal|standard|thường|bình thường|tiêu chuẩn)' },
    high: { option: ['High'], label: '^(high|best|fine|cao|đẹp|tốt)' }
  }[s.quality]
  const m = s.media && {
    plain: { option: ['Plain'], label: '^(plain|giấy thường)' },
    inkjet: { option: [], label: 'inkjet|in phun|matte|giấy mờ' },
    glossy: { option: ['PhotographicGlossy', 'PhotographicHighGloss', 'Photographic'], label: 'gloss|bóng|photo' }
  }[s.media]
  const b = s.borderless
    ? { option: ['Borderless'], label: '^(on|borderless|bật|có|tràn viền)' }
    : { option: ['None'], label: '^(off|none|tắt|không)' }
  // Tràn viền đặt sau cùng: nhiều driver chỉ cho bật với một số loại giấy và chất lượng.
  return [
    { key: 'duplex', feature: '^(Job|Document)Duplex', option: ['OneSided'], label: '^(none|off|1|one|không|một)' },
    ...(m ? [{ key: 'media' as const, feature: '^PageMediaType$', ...m }] : []),
    ...(q ? [{ key: 'quality' as const, feature: '^PageOutputQuality$', ...q }] : []),
    ...(s.borderless === undefined ? [] : [{ key: 'borderless' as const, feature: '^PageBorderless$', ...b }])
  ]
}

/** Mọi lựa chọn app biết, để đọc lại cài đặt đang có và tìm tổ hợp cho phép tràn viền. Mức đang chọn được thử trước. */
function allChoices(s: Partial<PrintSetup>): (PresetWant & { value: string })[] {
  const order = <T,>(cur: T | undefined, list: T[]): T[] => [...list].sort((a, b) => Number(b === cur) - Number(a === cur))
  const one = (key: PresetKey, p: Partial<PrintSetup>, value: string): PresetWant & { value: string } => ({ ...presetWants(p).find((w) => w.key === key)!, value })
  return [
    ...order<PrintMedia>(s.media, ['plain', 'inkjet', 'glossy']).map((v) => one('media', { media: v }, v)),
    ...order<PrintQuality>(s.quality, ['normal', 'high', 'fast']).map((v) => one('quality', { quality: v }, v)),
    one('borderless', { borderless: true }, 'on')
  ]
}

interface Reply {
  ok: boolean
  error?: string
  sizes?: WinPaper[]
  paper?: string
  landscape?: boolean
  cut?: CutState | null
  cutError?: string | null
  found?: string[]
  printer?: string
  devmode?: string
  applied?: Partial<Record<PresetKey, PresetState>>
  xml?: string
  now?: { quality?: PrintQuality; media?: PrintMedia; borderless?: 'on' | 'off' }
  alts?: PresetAlt[]
  driver?: string
  info?: string
  queues?: Record<string, QueueState>
  /** Lỗi xảy ra sau khi Windows đã nhận lệnh: tờ có thể đã in. */
  sent?: boolean
  savedCopies?: number | null
  copies?: number
}

const nowOf = (r: Reply): Partial<PrintSetup> => {
  const { borderless, ...rest } = r.now ?? {}
  return { ...rest, ...(borderless ? { borderless: borderless === 'on' } : {}) }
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

/** Lệnh in hỏng giữa chừng có thể đã ra giấy chưa: theo phản hồi cuối, hoặc theo dấu RBSENT nếu bị ngắt trước khi kịp phản hồi. */
export function maybePrinted(out: string): boolean {
  const r = parseReply(out)
  return r ? !!r.sent : /^RBSENT\s*$/m.test(out)
}

/** Bỏ chú thích và thụt dòng: dòng lệnh của Windows chỉ dài tối đa 32767 ký tự. */
export function compact(script: string): string {
  return script
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .join('\n')
}

function runScript(args: Record<string, unknown>, timeoutMs: number, script = SCRIPT): Promise<Reply> {
  const exe = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const encoded = Buffer.from(compact(script), 'utf16le').toString('base64')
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
      const text = Buffer.concat(chunks).toString('utf8')
      const r = parseReply(text)
      if (!r?.ok && maybePrinted(text)) reject(new MaybePrinted('Máy in phản hồi chậm hoặc báo lỗi khi đang nhận ảnh. Xem tờ đã ra chưa trước khi in lại.'))
      else if (timedOut) reject(new Error('Máy in không phản hồi. Kiểm tra máy in đã bật và cắm cáp.'))
      else if (!r) reject(new Error(err.trim().slice(0, 300) || 'Không gọi được lệnh in của Windows'))
      else if (r.error === 'NO_SIZE') reject(new Error(NO_A4))
      else if (!r.ok) reject(new Error(r.error === 'NO_PRINTER' ? 'Không thấy máy in. Kiểm tra máy in đã cài driver và chọn lại trong Admin.' : r.error || 'In thất bại'))
      else resolve(r)
    })
  })
}

/** In một ảnh, không hiện hộp thoại. Trả về khổ giấy đã dùng. */
export async function printWindows(job: WinPrintJob & { printToFile?: string; cutFeature?: string; cutOn?: string; cutOff?: string }): Promise<{ paper?: string; landscape?: boolean; cut?: CutState; cutDetail?: string; copies?: string }> {
  // Ảnh A4 nặng hơn nhiều so với 4x6, driver máy in phun có thể cần hơn một phút.
  const r = await runScript({ mode: 'print', ...job }, job.mustFit ? 150000 : 60000)
  return { paper: r.paper, landscape: r.landscape, ...(r.cut ? { cut: r.cut } : {}), ...(r.cutError ? { cutDetail: r.cutError } : {}), ...(job.mustFit ? { copies: `đã lưu ${r.savedCopies ?? '-'}, gửi ${r.copies}` } : {}) }
}

/**
 * Mở bảng cài đặt của driver. Trả về tên máy in và cài đặt đã chọn; bấm Cancel thì không có devmode.
 * quiet: không mở bảng, chỉ lấy cài đặt đang có (dùng khi kiểm thử).
 */
export async function winDriverSetup(opts: { printer?: string; devmode?: string; owner?: string; quiet?: boolean }): Promise<{ printer: string; devmode?: string }> {
  const r = await runScript({ ...opts }, 15 * 60000, SETUP_SCRIPT)
  return { printer: r.printer ?? opts.printer ?? '', ...(r.devmode ? { devmode: r.devmode } : {}) }
}

/**
 * Lấy cài đặt driver cho in báo A4. Không mở bảng, không đổi mặc định của Windows.
 * base: cài đặt đã lưu, để giữ các mục người dùng chỉnh trong bảng của driver. setup trống: chỉ đọc cài đặt đang có.
 */
export async function winPreset(printer: string | undefined, setup: Partial<PrintSetup>, base?: string): Promise<PresetReply & { printer: string; devmode: string; info: string }> {
  const want = Object.keys(setup).length ? presetWants(setup) : []
  const r = await runScript({ printer, devmode: base, borderless: setup.borderless, want, all: allChoices(setup) }, 90000, PRESET_SCRIPT)
  if (!r.devmode) throw new Error('Driver không trả về cài đặt')
  return { printer: r.printer ?? printer ?? '', devmode: r.devmode, applied: r.applied ?? {}, now: nowOf(r), alts: r.alts ?? [], driver: r.driver ?? '', info: r.info ?? '' }
}

/** Chỉ thử phần đọc và ghi Print Schema (dùng khi kiểm thử). forbid: các nhóm lựa chọn mà driver giả lập không cho đi cùng nhau. */
export async function presetXml(caps: string, ticket: string, setup: PrintSetup, forbid: string[][] = []): Promise<{ applied: PresetResult; now: Partial<PrintSetup>; alts: PresetAlt[]; xml: string }> {
  const r = await runScript({ mode: 'schema', caps, ticket, borderless: setup.borderless, want: presetWants(setup), all: allChoices(setup), forbid }, 30000, PRESET_SCRIPT)
  return { applied: r.applied ?? {}, now: nowOf(r), alts: r.alts ?? [], xml: r.xml ?? '' }
}

/** Độ dài lệnh PowerShell của phần đặt nhanh (Windows chỉ nhận tối đa 32767 ký tự). */
export const printCommandLength = (): number => Math.ceil((compact(SCRIPT).length * 2) / 3) * 4
export const presetCommandLength = (): number => Math.ceil((compact(PRESET_SCRIPT).length * 2) / 3) * 4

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
