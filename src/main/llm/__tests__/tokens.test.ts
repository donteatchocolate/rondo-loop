import { describe, it, expect } from 'vitest'
import { estimateTokens, estimateMessageTokens } from '../tokens'

describe('estimateTokens', () => {
  it('returns 0 for empty string', () => {
    expect(estimateTokens('')).toBe(0)
  })

  it('estimates ASCII text at ~1 token per 4 chars', () => {
    const text = 'Hello World' // 11 chars
    const tokens = estimateTokens(text)
    expect(tokens).toBe(Math.ceil(11 / 4)) // 3
  })

  it('estimates CJK text at ~1 token per char', () => {
    const text = '你好世界' // 4 CJK chars
    const tokens = estimateTokens(text)
    expect(tokens).toBe(4)
  })

  it('handles mixed CJK + ASCII', () => {
    const text = '你好 World' // 2 CJK + 1 space + 5 ASCII
    const tokens = estimateTokens(text)
    // CJK: 2, ASCII: 6/4 = 1.5 → 2
    expect(tokens).toBe(4) // ceil(2 + 1.5) = 4
  })

  it('handles fullwidth punctuation', () => {
    const text = '你好！' // 3 chars, all CJK range
    const tokens = estimateTokens(text)
    expect(tokens).toBe(3)
  })
})

describe('estimateMessageTokens', () => {
  it('adds overhead for role label', () => {
    const content = 'Hello'
    const contentTokens = estimateTokens(content)
    const msgTokens = estimateMessageTokens('user', content)
    // role tokens + content tokens + 4 overhead
    expect(msgTokens).toBeGreaterThan(contentTokens)
  })

  it('estimates system message tokens', () => {
    const tokens = estimateMessageTokens('system', 'You are a helpful assistant.')
    expect(tokens).toBeGreaterThan(0)
  })
})
