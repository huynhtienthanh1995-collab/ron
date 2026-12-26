import type { SessionRecord } from '@shared/types'
import type { EventCounter } from './event-counter'
import type { Store } from './store'

export interface Removed {
  /** Các lượt đã vào Thùng rác. */
  done: SessionRecord[]
  /** Số lượt còn nguyên vì lỗi, và lỗi đầu tiên. */
  failed: number
  error?: string
}

/**
 * Xoá lượt chụp trên booth: ảnh vào Thùng rác của máy (lỡ tay còn lấy lại được), bản trên trang web bị xoá theo.
 * Lượt không còn trên máy thì bỏ qua. Một lượt lỗi không chặn các lượt sau.
 */
export async function removeSessions(
  deps: { store: Store; counter: Pick<EventCounter, 'forget'>; trash(dir: string): Promise<void>; webRemoved(rec: SessionRecord): void },
  eventId: string,
  ids: string[]
): Promise<Removed> {
  const out: Removed = { done: [], failed: 0 }
  for (const id of new Set(ids)) {
    const rec = deps.store.getSession(eventId, id)
    if (!rec) continue
    try {
      await deps.trash(deps.store.sessionDir(eventId, id))
    } catch (e) {
      out.failed++
      out.error ??= (e as Error).message
      continue
    }
    out.done.push(rec)
    deps.webRemoved(rec)
  }
  deps.counter.forget(eventId)
  return out
}

/** Câu báo cho người xoá từ xa: đã xoá bao nhiêu, bản nào mất theo, bản nào vẫn còn. */
export function removedMessage(r: Removed, albumCopies: boolean): string {
  if (!r.done.length) throw new Error(r.failed ? `Chưa xoá được: ${r.error}` : 'Booth không còn các ảnh này.')
  return [
    `Đã xoá ${r.done.length} lượt chụp, ảnh nằm trong Thùng rác của máy booth.`,
    r.done.some((x) => x.webId) && 'Ảnh trên web cũng bị xoá.',
    albumCopies && 'Bản đã chép sang album Drive/NAS vẫn còn.',
    r.failed && `Còn ${r.failed} lượt chưa xoá được: ${r.error}`
  ]
    .filter(Boolean)
    .join(' ')
}
