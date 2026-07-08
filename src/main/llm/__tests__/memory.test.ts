import { describe, it, expect } from 'vitest'
import { tokenize, recallMemories, isDuplicateContent, type RecalledMemory } from '../memory'
import type { MemoryItemData } from '../../database/queries'

// Mock memory factory
function makeMemory(overrides: Partial<MemoryItemData> = {}): MemoryItemData {
  return {
    id: 'mem-1',
    type: 'preference',
    scope: 'global',
    state: 'active',
    content: '用户偏好使用 TypeScript 开发',
    reason: '用户多次提到 TypeScript',
    sourceMessageId: null,
    sourceSessionId: 'session-1',
    sourceContent: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    acceptedAt: Date.now(),
    lastRecalledAt: null,
    recallCount: 0,
    archivedAt: null,
    ...overrides,
  }
}

describe('tokenize', () => {
  it('tokenizes English words', () => {
    const tokens = tokenize('Hello World TypeScript')
    expect(tokens).toContain('hello')
    expect(tokens).toContain('world')
    expect(tokens).toContain('typescript')
  })

  it('tokenizes CJK into single chars + bigrams', () => {
    const tokens = tokenize('你好世界')
    // Single chars
    expect(tokens).toContain('你')
    expect(tokens).toContain('好')
    expect(tokens).toContain('世')
    expect(tokens).toContain('界')
    // Bigrams
    expect(tokens).toContain('你好')
    expect(tokens).toContain('好世')
    expect(tokens).toContain('世界')
  })

  it('filters stop words', () => {
    const tokens = tokenize('the is a TypeScript')
    expect(tokens).not.toContain('the')
    expect(tokens).not.toContain('is')
    expect(tokens).not.toContain('a')
    expect(tokens).toContain('typescript')
  })

  it('handles mixed CJK + English', () => {
    const tokens = tokenize('我喜欢TypeScript')
    expect(tokens).toContain('typescript')
    expect(tokens.some(t => t.includes('我'))).toBe(true)
    expect(tokens.some(t => t.includes('喜'))).toBe(true)
  })

  it('handles empty string', () => {
    expect(tokenize('')).toEqual([])
  })

  it('handles punctuation-only string', () => {
    expect(tokenize('！？。，')).toEqual([])
  })
})

describe('recallMemories', () => {
  it('returns empty for no active memories', () => {
    const result = recallMemories('Hello', [])
    expect(result).toEqual([])
  })

  it('recalls memory by English keyword match', () => {
    const memory = makeMemory({ content: 'User prefers TypeScript for development' })
    const result = recallMemories('What is TypeScript?', [memory])
    expect(result.length).toBeGreaterThan(0)
    expect(result[0].memory.id).toBe('mem-1')
  })

  it('recalls memory by CJK keyword match', () => {
    const memory = makeMemory({ content: '用户偏好使用TypeScript开发' })
    const result = recallMemories('帮我写一个TypeScript项目', [memory])
    expect(result.length).toBeGreaterThan(0)
  })

  it('does not recall irrelevant memory', () => {
    const memory = makeMemory({ content: '用户喜欢Python编程' })
    const result = recallMemories('What is the weather today?', [memory])
    expect(result).toEqual([])
  })

  it('filters session-scoped memories by session ID', () => {
    const memory = makeMemory({
      scope: 'session',
      sourceSessionId: 'session-A',
      content: '用户在会话A中的偏好',
    })

    // Same session — should recall
    const resultInSessionA = recallMemories('用户偏好', [memory], 'session-A')
    expect(resultInSessionA.length).toBeGreaterThan(0)

    // Different session — should not recall
    const resultInSessionB = recallMemories('用户偏好', [memory], 'session-B')
    expect(resultInSessionB).toEqual([])
  })

  it('global scope memories recall in any session', () => {
    const memory = makeMemory({
      scope: 'global',
      sourceSessionId: 'session-A',
      content: '用户偏好TypeScript',
    })

    const result = recallMemories('TypeScript', [memory], 'session-B')
    expect(result.length).toBeGreaterThan(0)
  })
})

describe('isDuplicateContent', () => {
  it('detects exact duplicate', () => {
    const existing = makeMemory({ content: '用户偏好TypeScript' })
    expect(isDuplicateContent('用户偏好TypeScript', [existing])).toBe(true)
  })

  it('detects substring duplicate', () => {
    const existing = makeMemory({ content: '用户偏好使用TypeScript开发' })
    expect(isDuplicateContent('用户偏好使用TypeScript开发', [existing])).toBe(true)
  })

  it('returns false for different content', () => {
    const existing = makeMemory({ content: '用户偏好TypeScript' })
    expect(isDuplicateContent('用户喜欢Python', [existing])).toBe(false)
  })

  it('returns false for empty active memories', () => {
    expect(isDuplicateContent('anything', [])).toBe(false)
  })
})
