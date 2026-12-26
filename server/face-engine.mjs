// Nhận mặt trong ảnh, chạy ngay trên NAS, không gửi ảnh ra ngoài. YuNet tìm mặt (giấy phép MIT),
// SFace đổi mỗi mặt thành 128 số (giấy phép Apache 2.0), cả hai lấy từ OpenCV Zoo.
// Chỉ nạp trong tiến trình phụ (face-worker.mjs), để máy chủ booth không phải gánh phần tính toán này.
import fs from 'node:fs'
import path from 'node:path'
import * as ort from 'onnxruntime-web'
import sharp from 'sharp'

// NAS có 2 nhân: chỉ dùng một luồng, phần còn lại dành cho booth.
ort.env.wasm.numThreads = 1
sharp.concurrency(1)
sharp.cache(false)

const model = (name) => ort.InferenceSession.create(fs.readFileSync(path.join(import.meta.dirname, name)), { executionProviders: ['wasm'] })
/** Cạnh dài khi tìm mặt: đủ thấy mặt cỡ 25 điểm ảnh ở ảnh chụp đông người thu về cỡ này. */
const SIDE = 1280
const SCORE_MIN = 0.7
const OVERLAP = 0.3
/** Mặt nhỏ hơn chừng này (điểm ảnh, trên ảnh gốc đưa vào) thì nhận không chắc, bỏ qua. */
const FACE_MIN = 28
const FACES_MAX = 60
/** Vị trí chuẩn của hai mắt, mũi, hai khoé miệng trong ô 112x112 mà SFace cần. */
const POSE = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]]

export async function createEngine() {
  const [finder, namer] = await Promise.all([model('face-detect.onnx'), model('face-embed.onnx')])

  async function find({ data, width, height }) {
    const k = Math.min(1, SIDE / Math.max(width, height))
    const [w, h] = [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))]
    const small = k === 1 ? data : await sharp(data, { raw: { width, height, channels: 3 } }).resize(w, h, { fit: 'fill' }).raw().toBuffer()
    // Mô hình cần kích thước chia hết cho 32: phần thừa để đen.
    const [W, H] = [Math.ceil(w / 32) * 32, Math.ceil(h / 32) * 32]
    const input = new Float32Array(3 * W * H)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const s = (y * w + x) * 3
        const d = y * W + x
        input[d] = small[s + 2]
        input[d + W * H] = small[s + 1]
        input[d + 2 * W * H] = small[s]
      }
    }
    const out = await finder.run({ [finder.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, H, W]) })
    const faces = []
    for (const stride of [8, 16, 32]) {
      const [cls, obj, box, points] = ['cls', 'obj', 'bbox', 'kps'].map((n) => out[`${n}_${stride}`].data)
      const cols = W / stride
      for (let i = 0; i < cls.length; i++) {
        const score = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])))
        if (score < SCORE_MIN) continue
        const [c, r] = [i % cols, Math.floor(i / cols)]
        const [bw, bh] = [Math.exp(box[i * 4 + 2]) * stride, Math.exp(box[i * 4 + 3]) * stride]
        const [x, y] = [(c + box[i * 4]) * stride - bw / 2, (r + box[i * 4 + 1]) * stride - bh / 2]
        const marks = []
        for (let p = 0; p < 5; p++) marks.push([((points[i * 10 + p * 2] + c) * stride) / k, ((points[i * 10 + p * 2 + 1] + r) * stride) / k])
        faces.push({ score, x: x / k, y: y / k, w: bw / k, h: bh / k, marks })
      }
    }
    faces.sort((a, b) => b.score - a.score)
    const kept = []
    for (const f of faces) if (kept.length < FACES_MAX && Math.min(f.w, f.h) >= FACE_MIN && !kept.some((g) => overlap(f, g) > OVERLAP)) kept.push(f)
    return kept
  }

  /** Xoay, thu mặt về ô 112x112 rồi đổi thành 128 số có độ dài 1. */
  async function name(img, face) {
    const { a, b, tx, ty } = align(face.marks)
    const n = 112
    const input = new Float32Array(3 * n * n)
    // Mặt lớn thì lấy trung bình nhiều điểm trong mỗi ô, để ảnh thu nhỏ không bị răng cưa.
    const grid = Math.min(4, Math.max(1, Math.round(Math.hypot(a, b))))
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const sum = [0, 0, 0]
        for (let j = 0; j < grid; j++) {
          for (let i = 0; i < grid; i++) {
            const [u, v] = [x + (i + 0.5) / grid - 0.5, y + (j + 0.5) / grid - 0.5]
            sample(img, a * u - b * v + tx, b * u + a * v + ty, sum)
          }
        }
        for (let c = 0; c < 3; c++) input[c * n * n + y * n + x] = sum[c] / (grid * grid)
      }
    }
    const out = await namer.run({ [namer.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, n, n]) })
    const v = Float32Array.from(out[namer.outputNames[0]].data)
    const len = Math.hypot(...v) || 1
    return v.map((x) => x / len)
  }

  return {
    /** Mọi mặt trong một ảnh (file hoặc bộ nhớ): vị trí, độ chắc và 128 số. */
    async faces(input) {
      const { data, info } = await sharp(input, { limitInputPixels: 60e6 }).rotate().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true })
      const img = { data, width: info.width, height: info.height }
      const found = await find(img)
      for (const f of found) f.v = await name(img, f)
      return found
    }
  }
}

function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (w <= 0 || h <= 0) return 0
  return (w * h) / (a.w * a.h + b.w * b.h - w * h)
}

/** Phép xoay, phóng, dời khớp nhất (bình phương nhỏ nhất) đưa ô chuẩn 112x112 về vị trí mặt trong ảnh. */
export function align(marks) {
  const mean = (list, i) => list.reduce((s, p) => s + p[i], 0) / list.length
  const [px, py, qx, qy] = [mean(POSE, 0), mean(POSE, 1), mean(marks, 0), mean(marks, 1)]
  let [dot, cross, norm] = [0, 0, 0]
  POSE.forEach(([x, y], i) => {
    const [u, v, s, t] = [x - px, y - py, marks[i][0] - qx, marks[i][1] - qy]
    dot += u * s + v * t
    cross += u * t - v * s
    norm += u * u + v * v
  })
  const [a, b] = [dot / norm, cross / norm]
  return { a, b, tx: qx - (a * px - b * py), ty: qy - (b * px + a * py) }
}

/** Cộng màu tại một điểm nằm giữa các điểm ảnh vào `sum`; ngoài ảnh coi là đen. */
function sample({ data, width, height }, x, y, sum) {
  const [x0, y0] = [Math.floor(x), Math.floor(y)]
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 2; i++) {
      const [px, py] = [x0 + i, y0 + j]
      if (px < 0 || py < 0 || px >= width || py >= height) continue
      const w = (i ? x - x0 : 1 - x + x0) * (j ? y - y0 : 1 - y + y0)
      const s = (py * width + px) * 3
      for (let c = 0; c < 3; c++) sum[c] += data[s + c] * w
    }
  }
}
