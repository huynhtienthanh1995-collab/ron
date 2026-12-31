import type { LookId } from '@shared/types'

export interface Look {
  gain: [number, number, number]
  lift: [number, number, number]
  sat: number
  con: number
  gam: number
  grain: number
  vign: number
}
export const LOOK: Record<LookId, Look> = {
  natural: { gain: [1, 1, 1], lift: [0, 0, 0], sat: 1, con: 0, gam: 1, grain: 0, vign: 0 },
  vivid: { gain: [1.03, 1.02, 1.03], lift: [0, 0, 0], sat: 1.2, con: 0.28, gam: 0.95, grain: 0, vign: 0.12 },
  warm: { gain: [1.08, 1.01, 0.88], lift: [0.012, 0.004, 0], sat: 1.08, con: 0.2, gam: 0.95, grain: 0, vign: 0.15 },
  cool: { gain: [0.93, 1, 1.09], lift: [0, 0.004, 0.014], sat: 1.05, con: 0.25, gam: 0.96, grain: 0, vign: 0.15 },
  film: { gain: [0.96, 0.92, 0.84], lift: [0.05, 0.042, 0.045], sat: 0.82, con: 0.25, gam: 0.97, grain: 0.06, vign: 0.35 },
  mono: { gain: [1.02, 1.02, 1.02], lift: [0, 0, 0], sat: 0, con: 0.45, gam: 0.95, grain: 0.035, vign: 0.3 }
}

/** Pha màu theo tỉ lệ, để chỗ nối hai đoạn khác màu chuyển êm. */
export function mixLooks(parts: [Look, number][]): Look {
  if (parts.length === 1) return parts[0][0]
  const sum = (f: (l: Look) => number): number => parts.reduce((a, [l, w]) => a + f(l) * w, 0)
  const rgb = (k: 'gain' | 'lift'): Look['gain'] => [sum((l) => l[k][0]), sum((l) => l[k][1]), sum((l) => l[k][2])]
  return { gain: rgb('gain'), lift: rgb('lift'), sat: sum((l) => l.sat), con: sum((l) => l.con), gam: sum((l) => l.gam), grain: sum((l) => l.grain), vign: sum((l) => l.vign) }
}
