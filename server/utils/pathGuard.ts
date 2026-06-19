import { realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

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
  const normalizedRoots = await Promise.all(allowedRoots.map(normalizePathForComparison))

  return isPathInsideRoots(normalizedTarget, normalizedRoots)
    ? normalizedTarget
    : null
}

export function arePathsOverlapping(leftPath: string, rightPath: string): boolean {
  return isPathInsideRoots(leftPath, [rightPath]) || isPathInsideRoots(rightPath, [leftPath])
}

export async function normalizePathForComparison(path: string): Promise<string> {
  let currentPath = resolve(path)
  const missingSegments: string[] = []

  while (true) {
    try {
      const existingPath = await realpath(currentPath)
      return join(existingPath, ...missingSegments.reverse())
    } catch (error) {
      if (!isFileNotFoundError(error)) {
        throw error
      }

      const parentPath = dirname(currentPath)

      if (parentPath === currentPath) {
        return resolve(path)
      }

      missingSegments.push(basename(currentPath))
      currentPath = parentPath
    }
  }
}

function isFileNotFoundError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}
