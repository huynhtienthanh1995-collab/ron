import { useEffect, useState } from 'react'
import type { BoothEvent, Template } from '@shared/types'
import { composePrint } from '../lib/compose'

interface Props {
  template: Template
  event: BoothEvent | null
  photos?: (string | null)[]
  scale?: number
  className?: string
  /** Mã bộ lọc màu của ảnh. */
  filter?: string
}

/** Ảnh xem trước của khung (vẽ bằng chính hàm ghép ảnh khi in). */
export default function TemplateThumb({ template, event, photos, scale = 0.25, className, filter }: Props): React.JSX.Element {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const ph = photos ?? template.slots.map(() => null)
    composePrint(template, ph, event, { scale, quality: 0.8, filter })
      .then((u) => alive && setSrc(u))
      .catch(() => alive && setSrc(null))
    return () => {
      alive = false
    }
  }, [template, event, photos, scale, filter])
  return src ? <img className={className} src={src} alt={template.name} /> : <div className={`${className} thumb-wait`} />
}
