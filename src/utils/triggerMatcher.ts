import type { Skill, TriggerMatch } from '../types/skill'

const KEYWORD_SPLIT_PATTERN = /[\s，。！？、；：,.!?;:()[\]（）【】《》"'“”‘’]+/u
const CJK_PATTERN = /[\u4e00-\u9fff]/u
const CJK_PHRASE_LENGTHS = [2, 3]

export function extractKeywords(message: string): string[] {
  const normalizedMessage = message.trim().toLowerCase()

  if (!normalizedMessage) {
    return []
  }

  return Array.from(
    new Set(
      normalizedMessage
        .split(KEYWORD_SPLIT_PATTERN)
        .map((keyword) => keyword.trim())
        .filter(Boolean)
        .flatMap((keyword) => [keyword, ...extractCjkPhrases(keyword)])
    )
  )
}

function extractCjkPhrases(keyword: string): string[] {
  if (!CJK_PATTERN.test(keyword)) {
    return []
  }

  return CJK_PHRASE_LENGTHS.flatMap((phraseLength) => {
    if (keyword.length <= phraseLength) {
      return []
    }

    return Array.from({ length: keyword.length - phraseLength + 1 }, (_, index) => {
      return keyword.slice(index, index + phraseLength)
    })
  })
}

export function findTriggeredSkills(message: string, skills: readonly Skill[]): TriggerMatch[] {
  const keywords = extractKeywords(message)

  if (keywords.length === 0) {
    return []
  }

  return skills
    .filter((skill) => skill.enabled)
    .map((skill) => {
      const searchableText = [
        skill.name,
        skill.description,
        skill.content
      ].join('\n').toLowerCase()
      const matchedKeywords = keywords.filter((keyword) => searchableText.includes(keyword))

      return {
        skill,
        score: matchedKeywords.length,
        matchedKeywords
      }
    })
    .filter((match) => match.score > 0)
    .sort((leftMatch, rightMatch) => {
      if (rightMatch.score !== leftMatch.score) {
        return rightMatch.score - leftMatch.score
      }

      return rightMatch.skill.tokenCount - leftMatch.skill.tokenCount
    })
}
