import crypto from 'node:crypto'
import { PUBLIC_KEY } from './license-pubkey'

export interface UpdateManifest {
  version: string
  platform: string
  file: string
  sha256: string
  size: number
  notes?: string
  date: number
}

/** So sánh phiên bản dạng 1.2.3: > 0 nếu a mới hơn b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0)
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}

/** Đọc manifest từ máy chủ; chỉ tin khi chữ ký đúng khoá RonBooth. */
export function readManifest(j: { manifest: string; signature: string }, publicKey = PUBLIC_KEY): UpdateManifest | null {
  try {
    const body = Buffer.from(j.manifest, 'base64url')
    if (!crypto.verify(null, body, publicKey, Buffer.from(j.signature, 'base64url'))) return null
    return JSON.parse(body.toString('utf8')) as UpdateManifest
  } catch {
    return null
  }
}
