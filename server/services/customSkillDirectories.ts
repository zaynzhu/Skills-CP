import { randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { arePathsOverlapping, normalizePathForComparison } from '../utils/pathGuard'

const CONFIG_DIRECTORY_NAME = '.skills-cp'
const CONFIG_FILE_NAME = 'config.json'

interface SkillsCpConfig {
  customSkillDirectories?: unknown
}

export interface CustomSkillDirectory {
  path: string
  label: string
  available: boolean
}

export interface AddCustomSkillDirectoryInput {
  directoryPath: string
  homeDir?: string
  reservedPaths?: string[]
}

export interface RemoveCustomSkillDirectoryInput {
  directoryPath: string
  homeDir?: string
}

export interface CustomSkillDirectoryMutationResult {
  changed: boolean
  directory: CustomSkillDirectory
  configPath: string
}

export class CustomSkillDirectoryError extends Error {
  readonly statusCode: number

  constructor(message: string, statusCode: number) {
    super(message)
    this.name = 'CustomSkillDirectoryError'
    this.statusCode = statusCode
  }
}

let configWriteQueue: Promise<void> = Promise.resolve()

export async function listCustomSkillDirectories(
  homeDirectory = homedir()
): Promise<CustomSkillDirectory[]> {
  const directoryPaths = await readConfiguredPaths(homeDirectory)

  return await Promise.all(directoryPaths.map(createDirectoryInfo))
}

export function addCustomSkillDirectory(
  input: AddCustomSkillDirectoryInput
): Promise<CustomSkillDirectoryMutationResult> {
  return runConfigMutation(async () => {
    const homeDirectory = input.homeDir ?? homedir()
    const requestedPath = validateAbsolutePath(input.directoryPath)
    const normalizedPath = await resolveExistingDirectory(requestedPath)
    const configuredPaths = await readConfiguredPaths(homeDirectory)
    const normalizedConfiguredPaths = await Promise.all(
      configuredPaths.map(normalizePathForComparison)
    )
    const reservedPaths = await Promise.all(
      (input.reservedPaths ?? []).map(normalizePathForComparison)
    )
    const overlapsReservedPath = reservedPaths.some((reservedPath) => {
      return arePathsOverlapping(normalizedPath, reservedPath)
    })

    if (normalizedConfiguredPaths.includes(normalizedPath) || overlapsReservedPath) {
      throw new CustomSkillDirectoryError('该目录已经在扫描范围内', 409)
    }

    await writeConfiguredPaths(homeDirectory, [...configuredPaths, normalizedPath])

    return {
      changed: true,
      directory: await createDirectoryInfo(normalizedPath),
      configPath: getConfigPath(homeDirectory)
    }
  })
}

export function removeCustomSkillDirectory(
  input: RemoveCustomSkillDirectoryInput
): Promise<CustomSkillDirectoryMutationResult> {
  return runConfigMutation(async () => {
    const homeDirectory = input.homeDir ?? homedir()
    const requestedPath = validateAbsolutePath(input.directoryPath)
    const normalizedPath = await normalizePathForComparison(requestedPath)
    const configuredPaths = await readConfiguredPaths(homeDirectory)
    const configuredEntries = await Promise.all(configuredPaths.map(async (directoryPath) => ({
      directoryPath,
      normalizedPath: await normalizePathForComparison(directoryPath)
    })))
    const remainingPaths = configuredEntries
      .filter((entry) => entry.normalizedPath !== normalizedPath)
      .map((entry) => entry.directoryPath)
    const changed = remainingPaths.length !== configuredPaths.length

    if (changed) {
      await writeConfiguredPaths(homeDirectory, remainingPaths)
    }

    return {
      changed,
      directory: await createDirectoryInfo(normalizedPath),
      configPath: getConfigPath(homeDirectory)
    }
  })
}

function runConfigMutation<T>(task: () => Promise<T>): Promise<T> {
  const result = configWriteQueue.then(task, task)
  configWriteQueue = result.then(() => undefined, () => undefined)
  return result
}

function validateAbsolutePath(directoryPath: string): string {
  const trimmedPath = directoryPath.trim()

  if (!trimmedPath || !isAbsolute(trimmedPath)) {
    throw new CustomSkillDirectoryError('请输入绝对目录路径', 400)
  }

  return resolve(trimmedPath)
}

async function resolveExistingDirectory(directoryPath: string): Promise<string> {
  let normalizedPath: string

  try {
    normalizedPath = await realpath(directoryPath)
  } catch (error) {
    if (isFileNotFoundError(error)) {
      throw new CustomSkillDirectoryError('目录不存在', 404)
    }

    throw error
  }

  if (!(await stat(normalizedPath)).isDirectory()) {
    throw new CustomSkillDirectoryError('路径不是目录', 400)
  }

  return normalizedPath
}

async function createDirectoryInfo(directoryPath: string): Promise<CustomSkillDirectory> {
  return {
    path: directoryPath,
    label: basename(directoryPath) || directoryPath,
    available: await isDirectory(directoryPath)
  }
}

async function readConfiguredPaths(homeDirectory: string): Promise<string[]> {
  try {
    const content = await readFile(getConfigPath(homeDirectory), 'utf8')
    const config = JSON.parse(content) as SkillsCpConfig

    if (!Array.isArray(config.customSkillDirectories)) {
      return []
    }

    return config.customSkillDirectories.filter((directoryPath): directoryPath is string => {
      return typeof directoryPath === 'string' && isAbsolute(directoryPath)
    })
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return []
    }

    throw error
  }
}

async function writeConfiguredPaths(homeDirectory: string, directoryPaths: string[]): Promise<void> {
  const configDirectoryPath = join(homeDirectory, CONFIG_DIRECTORY_NAME)
  const configPath = getConfigPath(homeDirectory)
  const temporaryPath = join(configDirectoryPath, `.${CONFIG_FILE_NAME}.tmp-${randomUUID()}`)
  const content = `${JSON.stringify({ customSkillDirectories: directoryPaths }, null, 2)}\n`
  await mkdir(configDirectoryPath, { recursive: true })

  try {
    await writeFile(temporaryPath, content, {
      encoding: 'utf8',
      mode: 0o600
    })
    await rename(temporaryPath, configPath)
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined)
    throw error
  }
}

function getConfigPath(homeDirectory: string): string {
  return join(homeDirectory, CONFIG_DIRECTORY_NAME, CONFIG_FILE_NAME)
}

async function isDirectory(directoryPath: string): Promise<boolean> {
  try {
    return (await stat(directoryPath)).isDirectory()
  } catch {
    return false
  }
}

function isFileNotFoundError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}
