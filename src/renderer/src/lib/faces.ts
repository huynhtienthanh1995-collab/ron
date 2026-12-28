import { FaceLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision'
import loaderUrl from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmUrl from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import { faceBox, mergeFaces, type Face, type Point } from '@shared/makeup'
import modelUrl from '../assets/face_landmarker.task?url'
import { loadImage } from './compose'

// Nhận khuôn mặt ngay trên máy: chương trình và mô hình nằm sẵn trong app, ảnh không gửi đi đâu.

// Số thứ tự điểm trên lưới mặt 478 điểm của MediaPipe.
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
const LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185]
const MOUTH = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191]
const CHEEKS = [50, 280]

let engine: Promise<FaceLandmarker> | null = null
function landmarker(): Promise<FaceLandmarker> {
  engine ??= FaceLandmarker.createFromOptions(
    { wasmLoaderPath: loaderUrl, wasmBinaryPath: wasmUrl },
    { baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 12 }
  ).catch((e) => {
    // Lần sau mở lại thì thử tải lại.
    engine = null
    throw e
  })
  return engine
}

const DETECT_MAX = 1600

/** Vùng dò: cả ảnh trước, rồi các phần chồng nhau để thấy mặt nhỏ khi khách đứng xa hoặc chụp đông người. */
const TILES = [[0, 0, 1, 1], ...grid([0, 0.25, 0.5], [0, 0.4], 0.5, 0.6)]
/** Chỉ dò kỹ hơn khi đã thấy mặt nhỏ, để ảnh thường không phải chờ lâu. */
const SMALL_FACE = 0.09
const FINE_TILES = grid([0, 0.175, 0.35, 0.525, 0.7], [0, 0.2, 0.4, 0.6], 0.3, 0.4)

function grid(xs: number[], ys: number[], w: number, h: number): number[][] {
  return xs.flatMap((x) => ys.map((y) => [x, y, w, h]))
}

/** Tìm các khuôn mặt trong ảnh. */
export async function findFaces(src: string): Promise<Face[]> {
  const [lm, img] = await Promise.all([landmarker(), loadImage(src)])
  const k = Math.min(1, DETECT_MAX / Math.max(img.naturalWidth, img.naturalHeight))
  const W = img.naturalWidth * k
  const H = img.naturalHeight * k
  const found: Face[] = []
  const scan = async ([x, y, w, h]: number[]): Promise<void> => {
    const c = document.createElement('canvas')
    c.width = Math.round(w * W)
    c.height = Math.round(h * H)
    c.getContext('2d')!.drawImage(img, -x * W, -y * H, W, H)
    for (const pts of lm.detect(c).faceLandmarks) {
      const face = toFace(pts, x, y, w, h)
      const b = faceBox(face)
      // Mặt bị mép vùng dò cắt ngang thì bỏ, vùng bên cạnh sẽ thấy trọn. Mép ngoài của ảnh thì vẫn nhận.
      if ((x > 0 && b.x < x) || (y > 0 && b.y < y) || (x + w < 1 && b.x + b.w > x + w) || (y + h < 1 && b.y + b.h > y + h)) continue
      found.push(face)
    }
    // Nhường luồng giao diện giữa các vùng.
    await new Promise((r) => setTimeout(r, 0))
  }
  for (const t of TILES) await scan(t)
  if (found.some((f) => faceBox(f).w < SMALL_FACE)) for (const t of FINE_TILES) await scan(t)
  return mergeFaces(found)
}

function toFace(pts: NormalizedLandmark[], x: number, y: number, w: number, h: number): Face {
  const at = (i: number): Point => [x + pts[i].x * w, y + pts[i].y * h]
  return { oval: OVAL.map(at), lips: LIPS.map(at), mouth: MOUTH.map(at), cheeks: [at(CHEEKS[0]), at(CHEEKS[1])] }
}
