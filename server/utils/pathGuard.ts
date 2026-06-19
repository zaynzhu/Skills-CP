import { isAbsolute, relative, resolve, sep } from 'node:path'

export function isPathInsideRoots(targetPath: string, allowedRoots: string[]): boolean {
  const normalizedTarget = resolve(targetPath)

  return allowedRoots.some((rootPath) => {
    const normalizedRoot = resolve(rootPath)
    const relativePath = relative(normalizedRoot, normalizedTarget)

    return relativePath === '' || (
      relativePath !== '..' &&
      !relativePath.startsWith(`..${sep}`) &&
      !isAbsolute(relativePath)
    )
  })
}
