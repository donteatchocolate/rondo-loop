import { describe, it, expect } from 'vitest'
import { assembleContext, assembleContextForRetry, type StoredMessage } from '../context'

// Mock StoredMessage factory
function makeMsg(id: string, role: 'user' | 'assistant', content: string): StoredMessage {
  return { id, role, content, createdAt: Date.now() + Math.random() }
}

describe('assembleContext', () => {
  it('always includes system prompt and current message', () => {
    const messages: StoredMessage[] = [makeMsg('1', 'user', 'Hello')]
    const result = assembleContext('session-1', messages, 'Hello', 'test-model', 128000, 4096)

    const systemItems = result.receipt.items.filter(i => i.type === 'system')
    const currentItems = result.receipt.items.filter(i => i.type === 'current_message')

    expect(systemItems).toHaveLength(1)
    expect(currentItems).toHaveLength(1)
    expect(systemItems[0].status).toBe('included')
    expect(currentItems[0].status).toBe('included')
  })

  it('includes conversation history within budget', () => {
    const messages: StoredMessage[] = [
      makeMsg('1', 'user', 'What is TypeScript?'),
      makeMsg('2', 'assistant', 'TypeScript is a programming language.'),
      makeMsg('3', 'user', 'Tell me more.'),
      makeMsg('4', 'assistant', 'It adds static typing to JavaScript.'),
    ]
    const result = assembleContext('session-1', messages, 'Tell me more.', 'test-model', 128000, 4096)

    const historyItems = result.receipt.items.filter(i => i.type === 'conversation_history')
    expect(historyItems.length).toBeGreaterThan(0)
    expect(historyItems.every(i => i.status === 'included')).toBe(true)
  })

  it('excludes old messages when budget is tight', () => {
    const messages: StoredMessage[] = []
    for (let i = 0; i < 50; i++) {
      messages.push(makeMsg(`u${i}`, 'user', `Message ${i} `.repeat(20)))
      messages.push(makeMsg(`a${i}`, 'assistant', `Response ${i} `.repeat(20)))
    }
    // Very small context window to force exclusions
    const result = assembleContext('session-1', messages, 'Latest message', 'test-model', 2000, 500)

    const excluded = result.receipt.items.filter(i => i.status === 'excluded')
    expect(excluded.length).toBeGreaterThan(0)
  })

  it('generates correct API messages', () => {
    const messages: StoredMessage[] = [
      makeMsg('1', 'user', 'Hi'),
      makeMsg('2', 'assistant', 'Hello!'),
    ]
    const result = assembleContext('session-1', messages, 'Hi', 'test-model', 128000, 4096)

    // First message should be system
    expect(result.apiMessages[0].role).toBe('system')
    // Last message should be the current user message
    expect(result.apiMessages[result.apiMessages.length - 1].role).toBe('user')
    expect(result.apiMessages[result.apiMessages.length - 1].content).toBe('Hi')
  })

  it('receipt totalTokens equals sum of included item tokens', () => {
    const messages: StoredMessage[] = [
      makeMsg('1', 'user', 'Hello'),
      makeMsg('2', 'assistant', 'Hi there'),
    ]
    const result = assembleContext('session-1', messages, 'Hello', 'test-model', 128000, 4096)

    const includedSum = result.receipt.items
      .filter(i => i.status === 'included')
      .reduce((s, i) => s + i.tokenEstimate, 0)

    expect(result.receipt.totalTokens).toBe(includedSum)
  })

  it('budget status is normal for small conversations', () => {
    const messages: StoredMessage[] = [makeMsg('1', 'user', 'Hi')]
    const result = assembleContext('session-1', messages, 'Hi', 'test-model', 128000, 4096)
    expect(result.receipt.budget.status).toBe('normal')
  })
})

describe('assembleContextForRetry', () => {
  it('marks only last user message as current_message', () => {
    const messages: StoredMessage[] = [
      makeMsg('1', 'user', 'First question'),
      makeMsg('2', 'assistant', 'First answer'),
      makeMsg('3', 'user', 'Second question'),
      makeMsg('4', 'assistant', 'Second answer'),
      makeMsg('5', 'user', 'Third question'),
    ]
    const result = assembleContextForRetry('session-1', messages, 'test-model', 128000, 4096)

    const currentItems = result.receipt.items.filter(i => i.type === 'current_message')
    expect(currentItems).toHaveLength(1)
  })

  it('includes all messages in retry', () => {
    const messages: StoredMessage[] = [
      makeMsg('1', 'user', 'Question'),
      makeMsg('2', 'assistant', 'Answer'),
    ]
    const result = assembleContextForRetry('session-1', messages, 'test-model', 128000, 4096)

    const included = result.receipt.items.filter(i => i.status === 'included')
    expect(included.length).toBeGreaterThanOrEqual(3) // system + 2 messages
  })

  it('handles empty messages array', () => {
    expect(() => assembleContextForRetry('session-1', [], 'test-model', 128000, 4096)).toThrow()
  })
})
