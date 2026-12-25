// Tạo file zip vừa đọc vừa gửi: không nén (ảnh đã nén sẵn), không ghi file tạm, mỗi lúc chỉ giữ một ảnh trong bộ nhớ.
// Biết trước kích thước nên trình duyệt hiện được tiến độ. Mỗi file zip phải dưới 4 GB và 65535 ảnh.
import fs from 'node:fs'
import zlib from 'node:zlib'

/** Cờ báo tên file dùng UTF-8. */
const UTF8 = 0x0800

function dosTime(t) {
  const d = new Date(t + 7 * 3600000)
  return [(d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1), (Math.max(0, d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate()]
}

/** files: [{ name, size, at }] */
export const zipSize = (files) => files.reduce((s, f) => s + 76 + 2 * Buffer.byteLength(f.name) + f.size, 22)

/** files: [{ name, file, size, at }]. File bị xoá hoặc đổi kích thước giữa chừng thì báo lỗi để ngắt, không gửi zip sai. */
export async function* zipStream(files) {
  const central = []
  let offset = 0
  for (const f of files) {
    const data = await fs.promises.readFile(f.file)
    if (data.length !== f.size) throw new Error('Ảnh vừa thay đổi')
    const name = Buffer.from(f.name)
    const [time, date] = dosTime(f.at)
    // Phần chung của đầu mục và mục lục: phiên bản, cờ, kiểu nén, giờ, ngày, CRC, kích thước, độ dài tên.
    const info = Buffer.alloc(26)
    info.writeUInt16LE(20, 0)
    info.writeUInt16LE(UTF8, 2)
    info.writeUInt16LE(time, 6)
    info.writeUInt16LE(date, 8)
    info.writeUInt32LE(zlib.crc32(data), 10)
    info.writeUInt32LE(data.length, 14)
    info.writeUInt32LE(data.length, 18)
    info.writeUInt16LE(name.length, 22)
    yield Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), info, name])
    yield data
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(offset, 10)
    central.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), info, tail, name]))
    offset += 30 + name.length + data.length
  }
  const list = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.write('PK\x05\x06', 0, 'latin1')
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(list.length, 12)
  end.writeUInt32LE(offset, 16)
  yield Buffer.concat([list, end])
}
