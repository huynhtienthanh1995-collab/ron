import { describe, expect, it } from 'vitest'
import { previewTurn } from '../src/main/camera/turn'
import { liveTurn } from '../src/shared/turn'

/** JPEG tối thiểu có thẻ xoay EXIF, kiểu little-endian như Canon. */
function photo(orientation?: number): Buffer {
  if (!orientation) return Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2])
  const tiff = Buffer.alloc(26)
  tiff.write('II*\0', 0, 'latin1')
  tiff.writeUInt32LE(8, 4)
  tiff.writeUInt16LE(1, 8)
  tiff.writeUInt16LE(0x0112, 10)
  tiff.writeUInt16LE(3, 12)
  tiff.writeUInt32LE(1, 14)
  tiff.writeUInt16LE(orientation, 18)
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 34]), Buffer.from('Exif\0\0', 'latin1'), tiff, Buffer.from([0xff, 0xda, 0, 2])])
}
const live = (width: number, height: number, orientation?: number) => ({ jpeg: photo(orientation), width, height })

describe('hình xem trước của máy ảnh gắn dọc', () => {
  it('lấy góc xoay từ thẻ EXIF của ảnh chụp', () => {
    expect([undefined, 1, 3, 6, 8].map((o) => previewTurn(photo(o), live(960, 640)))).toEqual([0, 0, 180, 90, 270])
    expect(previewTurn(photo(8), null)).toBe(270)
  })

  it('máy đã tự xoay live view thì không xoay thêm', () => {
    expect(previewTurn(photo(6), live(640, 960))).toBe(0)
    expect(previewTurn(photo(6), live(960, 640, 6))).toBe(0)
  })

  it('cộng với góc xoay chung, góc tự chọn thay hẳn góc tự nhận, webcam chỉ dùng góc xoay chung', () => {
    const c = { mirrorLiveView: true, rotate: 180, previewTurn: 270 } as const
    expect(liveTurn({ ...c, driver: 'canon' })).toBe(90)
    expect(liveTurn({ ...c, driver: 'webcam' })).toBe(180)
    expect(liveTurn({ ...c, driver: 'canon', liveRotate: 0 })).toBe(0)
    expect(liveTurn({ ...c, driver: 'webcam', liveRotate: 90 })).toBe(180)
    expect(liveTurn({ driver: 'sony', mirrorLiveView: true })).toBe(0)
  })
})
