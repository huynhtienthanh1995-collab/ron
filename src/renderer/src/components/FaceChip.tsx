import { useEffect, useRef } from 'react'
import { faceBox, type Face } from '@shared/makeup'
import { loadImage } from '../lib/compose'

/** Ảnh nhỏ một khuôn mặt để khách chọn ai được trang điểm. */
export default function FaceChip({ photo, face, label, onToggle }: { photo: string; face: Face; label: string; onToggle(): void }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  // Bật tắt chỉ đổi `off`, không cần vẽ lại.
  const { oval } = face
  useEffect(() => {
    let on = true
    void loadImage(photo).then((img) => {
      const c = ref.current
      if (!on || !c) return
      const b = faceBox({ ...face, oval })
      const side = Math.max(b.w * img.naturalWidth, b.h * img.naturalHeight) * 1.25
      const x = (b.x + b.w / 2) * img.naturalWidth - side / 2
      const y = (b.y + b.h / 2) * img.naturalHeight - side / 2
      c.getContext('2d')!.drawImage(img, x, y, side, side, 0, 0, c.width, c.height)
    })
    return () => void (on = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo, oval])
  return (
    <button className={`face-chip ${face.off ? '' : 'on'}`} aria-label={label} aria-pressed={!face.off} onClick={onToggle}>
      <canvas ref={ref} width={144} height={144} />
      <span>{face.off ? 'Không' : '✓'}</span>
    </button>
  )
}
