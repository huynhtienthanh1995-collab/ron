/** Trang tải driver chính hãng của các dòng máy in hay dùng cho photobooth. */
export interface PrinterDriverInfo {
  id: string
  brand: string
  models: string
  /** Chữ thường để nhận ra máy in USB đang cắm (so với tên hãng/đời máy trong địa chỉ USB). */
  match: string[]
  url: string
  note?: string
}

export const PRINTER_DRIVERS: PrinterDriverInfo[] = [
  {
    id: 'dnp',
    brand: 'DNP',
    models: 'DS-RX1HS, DS620A, DS820A, QW410, RX1…',
    match: ['dai nippon', 'dnp', 'ds-rx1', 'ds620', 'ds820', 'qw410'],
    url: 'https://www.dnpphoto.com/downloads',
    note: 'Rút cáp USB máy in trước khi cài, cài xong mới cắm lại. Gỡ driver cũ trước khi cài bản mới.'
  },
  {
    id: 'mitsubishi',
    brand: 'Mitsubishi',
    models: 'CP-D90DW, CP-D80DW, CP-D70DW, CP-M1',
    match: ['mitsubishi', 'cp-d90', 'cp-d80', 'cp-d70', 'cp-m1'],
    url: 'https://www.mitsubishielectric.com/printer/dowmload-01/index.html'
  },
  {
    id: 'hiti',
    brand: 'HiTi',
    models: 'P525L, P520L, P910L, P750L',
    match: ['hiti', 'p525', 'p520', 'p910', 'p750'],
    url: 'https://www.hiti.com/support/download.aspx?hiti=1&lang=EN'
  },
  {
    id: 'canon',
    brand: 'Canon SELPHY',
    models: 'CP1500, CP1300',
    match: ['selphy', 'cp1500', 'cp1300'],
    url: 'https://vn.canon/vi/support',
    note: 'Trên Mac thường không cần cài driver: cắm USB rồi thêm máy in trong Cài đặt máy in.'
  },
  {
    id: 'brother',
    brand: 'Brother',
    models: 'máy in A4 để in báo: DCP-T, MFC-T, HL-T…',
    match: ['brother'],
    // Driver khác nhau theo đời máy nên mở trang tìm theo tên máy (Brother Việt Nam).
    url: 'https://support.brother.com/g/b/productsearch.aspx?c=vn&lang=en&content=dl',
    note: 'Gõ tên máy in trên nhãn máy (vd. DCP-T520W), chọn hệ điều hành, tải "Full Driver & Software Package" hoặc "Printer Driver". Cài xong chọn máy ở ô Máy in khổ A4.'
  }
]

export function findDriver(text: string): PrinterDriverInfo | undefined {
  const t = decodeURIComponent(text).toLowerCase()
  return PRINTER_DRIVERS.find((d) => d.match.some((m) => t.includes(m)))
}

/** Máy in USB đang cắm vào máy. */
export interface UsbPrinter {
  name: string
  uri: string
  /** Đã có máy in (driver) trong hệ thống dùng cổng USB này. */
  installed: boolean
  driverId?: string
}
