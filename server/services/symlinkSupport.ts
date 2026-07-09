import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// 探测当前环境能否创建符号链接：Windows 默认需要开发者模式或管理员权限，
// 无权限时 fs.symlink 抛 EPERM。依赖符号链接的测试应据此 skip，
// 避免在无权限的 Windows 环境上误报失败（macOS/Linux 总是 true）。
export const canCreateSymlink = (() => {
  try {
    const dir = mkdtempSync(join(tmpdir(), 'skills-cp-symlink-probe-'))
    const target = join(dir, 'target')
    const link = join(dir, 'link')
    mkdirSync(target)
    symlinkSync(target, link)
    rmSync(dir, { recursive: true, force: true })
    return true
  } catch {
    return false
  }
})()