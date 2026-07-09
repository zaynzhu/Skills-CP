import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { encoding_for_model } from 'tiktoken'
import type { SkillSourceType, SkillTokenCost } from '../../src/types/skill'

const MAX_REFERENCE_FILE_SIZE = 1024 * 1024
const TEXT_FILE_EXTENSIONS = new Set([
  '.cjs',
  '.css',
  '.csv',
  '.html',
  '.js',
  '.json',
  '.jsx',
  '.md',
  '.mjs',
  '.py',
  '.sh',
  '.toml',
  '.ts',
  '.tsx',
  '.txt',
  '.xml',
  '.yaml',
  '.yml'
])
const SENSITIVE_PATH_PATTERN = /(^|[/_.-])(?:api[-_]?key|cookie|credential|private[-_]?key|secret|token)s?([/_.-]|$)/i
const INLINE_PATH_PATTERN = /(?:^|[\s("'=])((?:\.\.?\/)?(?:[\w.-]+\/)*[\w.-]+\.(?:cjs|css|csv|html|js|json|jsx|md|mjs|py|sh|toml|ts|tsx|txt|xml|yaml|yml))/gi

interface AnalyzeSkillTokenCostInput {
  skillPath: string
  name: string
  description: string
  content: string
  sourceType: SkillSourceType
}

interface MarkdownNode {
  type: string
  url?: string
  value?: string
  children?: MarkdownNode[]
}

const encoder = encoding_for_model('gpt-5')

export function countTextTokens(text: string): number {
  // 用 encode_ordinary 而非 encode：encode 默认 disallowed_special='all'，
  // 遇到含特殊 token 字面量（如 <|...|>）的 SKILL.md 会抛
  // "The text contains a special token that is not allowed"，导致整次扫描失败。
  // encode_ordinary 把任意文本按普通 BPE 编码，符合估算 token 成本的语义。
  return encoder.encode_ordinary(text).length
}

export async function analyzeSkillTokenCost(
  input: AnalyzeSkillTokenCostInput
): Promise<SkillTokenCost> {
  const referenceCandidates = collectReferenceCandidates(input.content)
  const referenceRoot = dirname(resolve(input.skillPath))
  const skillFilePath = resolve(input.skillPath, 'SKILL.md')
  const resolvedReferences = new Map<string, string>()
  let skippedReferenceCount = 0

  for (const candidate of referenceCandidates) {
    const normalizedCandidate = normalizeReference(candidate)

    if (!normalizedCandidate) {
      continue
    }

    const referencePath = resolve(input.skillPath, normalizedCandidate)

    if (referencePath === skillFilePath) {
      continue
    }

    if (
      !isPathInside(referencePath, referenceRoot) ||
      isSensitivePath(normalizedCandidate) ||
      !TEXT_FILE_EXTENSIONS.has(extname(referencePath).toLowerCase())
    ) {
      skippedReferenceCount += 1
      continue
    }

    resolvedReferences.set(referencePath, toRelativePath(input.skillPath, referencePath))
  }

  const referenceFiles = []

  for (const [referencePath, relativePath] of [...resolvedReferences.entries()]
    .sort((left, right) => left[1].localeCompare(right[1]))) {
    try {
      const fileStats = await stat(referencePath)

      if (!fileStats.isFile() || fileStats.size > MAX_REFERENCE_FILE_SIZE) {
        skippedReferenceCount += 1
        continue
      }

      const content = await readFile(referencePath, 'utf8')
      referenceFiles.push({
        relativePath,
        tokenCount: countTextTokens(content)
      })
    } catch {
      skippedReferenceCount += 1
    }
  }

  const indexText = [
    `name: ${input.name}`,
    `description: ${input.description}`,
    `source: ${input.skillPath}`
  ].join('\n')
  const indexTokenCount = countTextTokens(indexText)
  const skillTokenCount = countTextTokens(input.content)
  const referenceTokenCount = referenceFiles.reduce((total, file) => {
    return total + file.tokenCount
  }, 0)

  return {
    tokenizer: 'o200k_base',
    tokenizerMode: input.sourceType.startsWith('codex') ? 'native' : 'proxy',
    indexTokenCount,
    skillTokenCount,
    referenceTokenCount,
    potentialTokenCount: skillTokenCount + referenceTokenCount,
    referencedFileCount: referenceFiles.length,
    skippedReferenceCount,
    referenceFiles
  }
}

function collectReferenceCandidates(content: string): Set<string> {
  const candidates = new Set<string>()
  const tree = fromMarkdown(content) as MarkdownNode

  walkMarkdownTree(tree, (node) => {
    if (node.type === 'link' && node.url && !isExternalReference(node.url)) {
      candidates.add(node.url)
    }

    if (node.type === 'inlineCode' && node.value) {
      for (const match of node.value.matchAll(INLINE_PATH_PATTERN)) {
        candidates.add(match[1])
      }
    }
  })

  return candidates
}

function walkMarkdownTree(node: MarkdownNode, visitor: (node: MarkdownNode) => void) {
  visitor(node)
  node.children?.forEach((child) => walkMarkdownTree(child, visitor))
}

function normalizeReference(value: string): string | null {
  const withoutFragment = value.split('#')[0]?.split('?')[0]?.trim()

  if (!withoutFragment) {
    return null
  }

  try {
    return decodeURIComponent(withoutFragment)
  } catch {
    return withoutFragment
  }
}

function isExternalReference(value: string): boolean {
  return /^(?:[a-z][a-z\d+.-]*:|#|\/)/i.test(value)
}

function isSensitivePath(path: string): boolean {
  return path.split('/').some((segment) => {
    return segment === '.env' || SENSITIVE_PATH_PATTERN.test(segment)
  })
}

function isPathInside(targetPath: string, rootPath: string): boolean {
  if (targetPath === rootPath) {
    return true
  }

  // 用 relative 判断跨平台归属，避免硬编码分隔符：
  // Windows 下 resolve 返回反斜杠，startsWith(`${root}/`) 会永远失败。
  // relative 在跨盘符时返回绝对路径，需额外用 isAbsolute 排除。
  const relativePath = relative(rootPath, targetPath)

  return relativePath !== '' &&
    relativePath !== '..' &&
    !relativePath.startsWith(`..${sep}`) &&
    !isAbsolute(relativePath)
}

function toRelativePath(skillPath: string, referencePath: string): string {
  return relative(skillPath, referencePath).replaceAll('\\', '/')
}
