interface KeyInput {
  key: string
  control: boolean
  meta: boolean
  alt: boolean
  shift: boolean
}

/** F11. Trên Mac, hệ thống thường giữ F11 để hiện màn hình nền nên nhận thêm Control + Command + F. */
export function isKioskKey(i: KeyInput, platform: string): boolean {
  if (i.key === 'F11') return !i.control && !i.meta && !i.alt && !i.shift
  return platform === 'darwin' && i.key.toLowerCase() === 'f' && i.control && i.meta && !i.alt && !i.shift
}
