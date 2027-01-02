// Vá updater.mjs đang chạy trên NAS để đọc GitHub qua github.mjs. Chỉ sửa 5 chỗ, giữ nguyên mọi phần khác.
// Dùng: node va.mjs <updater.mjs cũ> <updater.mjs mới>. Không khớp đúng một lần thì dừng, không ghi gì.
import fs from 'node:fs'
const [src, dst] = process.argv.slice(2)
let s = fs.readFileSync(src, 'utf8')
function sua(from, to) {
  const n = s.split(from).length - 1
  if (n !== 1) throw new Error(`Tìm thấy ${n} lần (cần 1): ${from.slice(0, 80)}`)
  s = s.replace(from, () => to)
}
sua(`import { execFileSync } from 'node:child_process'\n`, `import { execFileSync } from 'node:child_process'\nimport { createGithub } from './github.mjs'\n`)
sua(`{ ...state, checkedAt: now() }`, `{ ...state, ...github.status(), checkedAt: now() }`)
sua(`async function fetchRelease() {`, `const github = createGithub({ repo: REPO, branch: BRANCH, home: HOME, log })\n\nasync function fetchRelease() {`)
sua(
  `  const r = await fetch(\`https://api.github.com/repos/\${REPO}/contents/nas/release.json?ref=\${BRANCH}\`, {
    headers: { accept: 'application/vnd.github.raw+json', 'user-agent': 'ronbooth-nas-updater' },
    signal: AbortSignal.timeout(30000)
  })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(\`GitHub trả \${r.status}\`)
  const text = await r.text()
`,
  `  const text = await github.release()
  if (text === null) return null
`
)
sua(
  `  const r = await fetch(\`https://codeload.github.com/\${REPO}/tar.gz/\${commit}\`, { signal: AbortSignal.timeout(120000) })
  if (!r.ok) throw new Error(\`Tải mã nguồn lỗi \${r.status}\`)
  const buf = Buffer.from(await r.arrayBuffer())
  if (buf.length > 200e6) throw new Error('Mã nguồn quá lớn')
  fs.writeFileSync(path.join(tmp, 'src.tgz'), buf)
`,
  `  await github.source(commit, tmp)
`
)
fs.writeFileSync(dst, s)
