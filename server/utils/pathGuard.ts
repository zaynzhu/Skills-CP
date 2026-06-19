import { realpath } from 'node:fs/promises'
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

export async function resolvePathInsideRoots(
  targetPath: string,
  allowedRoots: string[]
): Promise<string | null> {
  const normalizedTarget = await realpath(resolve(targetPath))
  const normalizedRoots = await Promise.all(allowedRoots.map(resolveRootPath))

  return isPathInsideRoots(normalizedTarget, normalizedRoots)
    ? normalizedTarget
    : null
}

async function resolveRootPath(rootPath: string): Promise<string> {
  const normalizedRoot = resolve(rootPath)

  try {
    return await realpath(normalizedRoot)
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return normalizedRoot
    }

    throw error
  }
}

function isFileNotFoundError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}
