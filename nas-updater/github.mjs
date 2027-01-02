// Đọc kho GitHub riêng tư bằng khoá chỉ đọc (deploy key) do chính NAS tạo. Khoá bí mật không rời NAS.
// Kho còn công khai thì khi đường khoá lỗi vẫn đọc được theo đường cũ, nên cập nhật không bị gián đoạn.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

// Khoá máy chủ GitHub, lấy từ docs.github.com (SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU).
const HOST_KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl'

export function createGithub({ repo, branch, home, log, env = process.env }) {
  const kept = path.join(home, 'private', 'github-key')
  const pubFile = path.join(home, 'KHOA-CONG-KHAI-GITHUB.txt')
  const local = path.join(env.SSH_DIR ?? '/root/.ronbooth-ssh')
  const bare = path.join(home, 'state', 'kho.git')
  const url = env.GIT_URL ?? `ssh://git@ssh.github.com:443/${repo}.git`
  const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000, ...opts })

  // ssh không nhận khoá có quyền mở rộng, mà thư mục chia sẻ của Synology có thể không giữ quyền 600:
  // giữ bản gốc trên NAS, khi chạy thì chép vào trong container.
  function prepare() {
    fs.mkdirSync(path.dirname(kept), { recursive: true, mode: 0o700 })
    fs.mkdirSync(local, { recursive: true, mode: 0o700 })
    const key = path.join(local, 'key')
    if (!fs.existsSync(kept)) {
      fs.rmSync(key, { force: true })
      run('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'ronbooth-nas', '-f', key])
      fs.copyFileSync(key, kept)
      fs.chmodSync(kept, 0o600)
      log('Đã tạo khoá đọc GitHub trên NAS')
    }
    fs.rmSync(key, { force: true })
    fs.writeFileSync(key, fs.readFileSync(kept), { mode: 0o600 })
    fs.writeFileSync(path.join(local, 'known_hosts'), `github.com ${env.GIT_HOST_KEY ?? HOST_KEY}\n`)
    const pub = run('ssh-keygen', ['-y', '-f', key]).trim().split(' ').slice(0, 2).join(' ') + ' ronbooth-nas\n'
    if (!fs.existsSync(pubFile) || fs.readFileSync(pubFile, 'utf8') !== pub) fs.writeFileSync(pubFile, pub)
  }

  function git(args, opts) {
    const ssh = `ssh -i ${local}/key -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=20 -o HostKeyAlias=github.com -o StrictHostKeyChecking=yes -o UserKnownHostsFile=${local}/known_hosts`
    try {
      return run('git', ['-c', 'safe.directory=*', '--git-dir', bare, ...args], { ...opts, env: { ...env, GIT_SSH_COMMAND: ssh, GIT_TERMINAL_PROMPT: '0' } })
    } catch (e) {
      throw new Error(String(e.stderr || e.message).trim().split('\n').slice(0, 2).join(' ').replace(/[\r@]+\s*/g, ' ').slice(0, 300))
    }
  }

  function fetchRef(ref) {
    prepare()
    if (!fs.existsSync(path.join(bare, 'HEAD'))) run('git', ['init', '-q', '--bare', bare])
    git(['fetch', '-q', '--depth', '1', '--no-tags', url, ref])
    return git(['rev-parse', 'FETCH_HEAD']).trim()
  }

  let source = null
  let keyError
  function used(now, err) {
    if (source !== now) log(now === 'khoa' ? 'Đọc GitHub bằng khoá riêng của NAS: được' : `Chưa đọc được GitHub bằng khoá (${err}), tạm đọc theo đường công khai`)
    source = now
    keyError = err
  }

  return {
    // Ghi vào status.json: "khoa" là đã sẵn sàng cho kho riêng tư.
    status: () => ({ githubSource: source, githubKeyError: keyError }),

    async release() {
      let err
      try {
        fetchRef(`refs/heads/${branch}`)
        used('khoa')
        if (!git(['ls-tree', '--name-only', 'FETCH_HEAD', 'nas/release.json']).trim()) return null
        return git(['show', 'FETCH_HEAD:nas/release.json'])
      } catch (e) {
        err = e.message
      }
      const r = await fetch(`https://api.github.com/repos/${repo}/contents/nas/release.json?ref=${branch}`, {
        headers: { accept: 'application/vnd.github.raw+json', 'user-agent': 'ronbooth-nas-updater' },
        signal: AbortSignal.timeout(30000)
      })
      if (!r.ok) {
        source = null
        keyError = err
        throw new Error(`khoá: ${err}; đường công khai: GitHub trả ${r.status}`)
      }
      used('cong-khai', err)
      return r.text()
    },

    // Ghi mã nguồn của commit thành src.tgz trong tmp (bên trong có đúng một thư mục gốc).
    async source(commit, tmp) {
      const out = path.join(tmp, 'src.tgz')
      let err
      try {
        if (fetchRef(commit) !== commit) throw new Error('GitHub trả sai commit')
        git(['archive', '--format=tar.gz', `--prefix=ron-${commit}/`, '-o', out, commit])
        return
      } catch (e) {
        err = e.message
      }
      const r = await fetch(`https://codeload.github.com/${repo}/tar.gz/${commit}`, { signal: AbortSignal.timeout(120000) })
      if (!r.ok) throw new Error(`Tải mã nguồn lỗi: khoá: ${err}; đường công khai: ${r.status}`)
      const buf = Buffer.from(await r.arrayBuffer())
      if (buf.length > 200e6) throw new Error('Mã nguồn quá lớn')
      fs.writeFileSync(out, buf)
    }
  }
}
