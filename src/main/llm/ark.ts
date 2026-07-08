import { logger } from '../logger'
import { getSetting } from '../database/queries'

export type ApiFormat = 'anthropic' | 'openai'

export interface ArkConfig {
  apiKey: string
  baseUrl: string
  modelId: string
  maxTokens: number
  apiFormat: ApiFormat
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface StreamCallbacks {
  onChunk: (text: string) => void
  onDone: (fullText: string, isPartial?: boolean) => void
  onError: (error: Error) => void
}

export class ArkApiError extends Error {
  constructor(
    message: string,
    public code: 'config' | 'auth' | 'network' | 'timeout' | 'context_length' | 'unknown'
  ) {
    super(message)
    this.name = 'ArkApiError'
  }
}

export function getArkConfig(): ArkConfig | null {
  const apiKey = getSetting('api_key')
  const baseUrl = getSetting('base_url') || 'https://api.anthropic.com'
  const modelId = getSetting('model_id')
  const maxTokens = parseInt(getSetting('max_tokens') || '4096', 10)
  const apiFormat = (getSetting('api_format') as ApiFormat) || 'anthropic'

  if (!apiKey || !modelId) {
    return null
  }

  return { apiKey, baseUrl, modelId, maxTokens, apiFormat }
}

// ---------- Headers ----------

function buildHeaders(config: ArkConfig): Record<string, string> {
  const base: Record<string, string> = { 'Content-Type': 'application/json' }
  if (config.apiFormat === 'openai') {
    base['Authorization'] = `Bearer ${config.apiKey}`
  } else {
    base['x-api-key'] = config.apiKey
    base['anthropic-version'] = '2023-06-01'
  }
  return base
}

function buildEndpoint(config: ArkConfig, path: string): string {
  const base = config.baseUrl.replace(/\/+$/, '')
  if (config.apiFormat === 'openai') {
    // For OpenAI format, path is like 'chat/completions'
    return `${base}/${path}`
  } else {
    // For Anthropic format, path is like 'messages'
    return `${base}/${path}`
  }
}

// ---------- Message conversion ----------

/** Convert ChatMessage[] to OpenAI format (system stays inline). */
function toOpenAIMessages(messages: ChatMessage[]) {
  return messages.map(m => ({ role: m.role, content: m.content }))
}

/** Convert ChatMessage[] to Anthropic format (system hoisted to top-level). */
function toAnthropicMessages(messages: ChatMessage[]) {
  let system = ''
  const out: Array<{ role: 'user' | 'assistant'; content: string }> = []
  for (const m of messages) {
    if (m.role === 'system') {
      system = system ? `${system}\n\n${m.content}` : m.content
    } else {
      out.push({ role: m.role, content: m.content })
    }
  }
  return { system, messages: out }
}

// ---------- Test Connection ----------

export async function testConnection(config: ArkConfig): Promise<{ success: boolean; message: string }> {
  try {
    const url = config.apiFormat === 'openai'
      ? buildEndpoint(config, 'chat/completions')
      : buildEndpoint(config, 'messages')

    const body = config.apiFormat === 'openai'
      ? {
          model: config.modelId,
          messages: [{ role: 'user', content: 'Hi' }],
          max_tokens: 16,
        }
      : {
          model: config.modelId,
          messages: [{ role: 'user', content: 'Hi' }],
          max_tokens: 16,
        }

    const response = await fetch(url, {
      method: 'POST',
      headers: buildHeaders(config),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    })

    const rawBody = await response.text()

    if (response.ok) {
      try {
        const parsed = JSON.parse(rawBody)
        // OpenAI format: { choices: [...] }
        if (config.apiFormat === 'openai') {
          if (parsed.choices && Array.isArray(parsed.choices)) {
            return { success: true, message: '连接成功' }
          }
          return {
            success: false,
            message: '返回内容不是有效的 OpenAI API 响应，请检查 Base URL 是否正确（通常需以 /v1 结尾）',
          }
        }
        // Anthropic format: { content: [...], type: 'message' }
        if (parsed && (parsed.content || parsed.type === 'message' || parsed.id)) {
          return { success: true, message: '连接成功' }
        }
        return {
          success: false,
          message: '返回内容不是有效的 API 响应，请检查 Base URL 是否正确（通常需以 /v1 结尾）',
        }
      } catch {
        return {
          success: false,
          message: '返回内容不是 JSON（可能是网页），请检查 Base URL 是否正确（通常需以 /v1 结尾）',
        }
      }
    }

    if (response.status === 401 || response.status === 403) {
      return { success: false, message: '鉴权失败，请检查 API Key' }
    }
    if (response.status === 404) {
      return { success: false, message: '接口地址错误，请检查 Base URL（通常需以 /v1 结尾）' }
    }
    try {
      const parsed = JSON.parse(rawBody)
      const apiMsg = parsed?.error?.message || parsed?.message
      if (apiMsg) return { success: false, message: `API 返回 ${response.status}: ${apiMsg}` }
    } catch {
      // fall through to raw text
    }
    return { success: false, message: `API 返回 ${response.status}: ${rawBody.slice(0, 200)}` }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg.includes('timeout') || msg.includes('abort')) {
      return { success: false, message: '请求超时，请检查网络连接' }
    }
    return { success: false, message: `网络错误: ${msg}` }
  }
}

// ---------- Stream Chat ----------

export async function streamChat(
  config: ArkConfig,
  chatMessages: ChatMessage[],
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  let fullText = ''
  try {
    logger.info({ model: config.modelId, format: config.apiFormat, messageCount: chatMessages.length }, 'Starting stream chat')

    const url = config.apiFormat === 'openai'
      ? buildEndpoint(config, 'chat/completions')
      : buildEndpoint(config, 'messages')

    const headers = buildHeaders(config)

    const body = config.apiFormat === 'openai'
      ? {
          model: config.modelId,
          messages: toOpenAIMessages(chatMessages),
          stream: true,
          max_tokens: config.maxTokens,
        }
      : (() => {
          const { system, messages } = toAnthropicMessages(chatMessages)
          return {
            model: config.modelId,
            ...(system ? { system } : {}),
            messages,
            stream: true,
            max_tokens: config.maxTokens,
          }
        })()

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    })

    if (!response.ok) {
      const respBody = await response.text()
      if (response.status === 401 || response.status === 403) {
        throw new ArkApiError('鉴权失败，请检查 API Key', 'auth')
      }
      if (response.status === 400 && respBody.includes('context')) {
        throw new ArkApiError('上下文过长，请压缩会话', 'context_length')
      }
      let detail = respBody.slice(0, 300)
      try {
        const parsed = JSON.parse(respBody)
        detail = parsed?.error?.message || parsed?.message || detail
      } catch {
        // keep raw
      }
      throw new ArkApiError(`API 返回 ${response.status}: ${detail}`, 'unknown')
    }

    if (!response.body) {
      throw new ArkApiError('响应没有 body', 'unknown')
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''

      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed || !trimmed.startsWith('data:')) continue

        const data = trimmed.slice(5).trim()
        if (!data) continue

        // OpenAI format: ends with [DONE]
        if (config.apiFormat === 'openai') {
          if (data === '[DONE]') {
            callbacks.onDone(fullText)
            return
          }
          try {
            const parsed = JSON.parse(data)
            const delta = parsed.choices?.[0]?.delta
            if (delta?.content) {
              fullText += delta.content
              callbacks.onChunk(delta.content)
            }
            // Some OpenAI-compatible endpoints put errors in the stream
            if (parsed.error) {
              throw new ArkApiError(parsed.error.message || '流式响应返回错误', 'unknown')
            }
          } catch (e) {
            if (e instanceof ArkApiError) throw e
            // partial JSON, skip
          }
        } else {
          // Anthropic format
          try {
            const parsed = JSON.parse(data)
            if (parsed.type === 'content_block_delta' && parsed.delta?.type === 'text_delta') {
              const content = parsed.delta.text
              if (content) {
                fullText += content
                callbacks.onChunk(content)
              }
            } else if (parsed.type === 'message_stop') {
              callbacks.onDone(fullText)
              return
            } else if (parsed.type === 'error') {
              throw new ArkApiError(parsed.error?.message || '流式响应返回错误', 'unknown')
            }
          } catch (e) {
            if (e instanceof ArkApiError) throw e
            // partial JSON, skip
          }
        }
      }
    }

    callbacks.onDone(fullText)
  } catch (err) {
    if (err instanceof ArkApiError) {
      if (err.code === 'context_length') {
        callbacks.onError(err)
        return
      }
      if (fullText) {
        logger.info({ partialLength: fullText.length, error: err.code }, 'Stream interrupted, saving partial content')
        callbacks.onDone(fullText)
        return
      }
      callbacks.onError(err)
      return
    }

    const msg = err instanceof Error ? err.message : String(err)
    if (msg.includes('aborted') || msg.includes('AbortError')) {
      logger.info('Generation stopped by user')
      callbacks.onDone(fullText)
      return
    }

    if (fullText) {
      logger.info({ partialLength: fullText.length, error: msg }, 'Network error mid-stream, saving partial content')
      callbacks.onDone(fullText)
      return
    }

    if (msg.includes('timeout')) {
      callbacks.onError(new ArkApiError('请求超时', 'timeout'))
    } else if (msg.includes('fetch') || msg.includes('ECONNREFUSED') || msg.includes('ENOTFOUND')) {
      callbacks.onError(new ArkApiError(`网络错误: ${msg}`, 'network'))
    } else {
      callbacks.onError(new ArkApiError(msg, 'unknown'))
    }
  }
}

// ---------- Non-streaming Chat Completion ----------

export async function chatCompletion(
  config: ArkConfig,
  chatMessages: ChatMessage[],
  options?: { maxTokens?: number; temperature?: number; signal?: AbortSignal }
): Promise<string> {
  const url = config.apiFormat === 'openai'
    ? buildEndpoint(config, 'chat/completions')
    : buildEndpoint(config, 'messages')

  const headers = buildHeaders(config)

  const body = config.apiFormat === 'openai'
    ? {
        model: config.modelId,
        messages: toOpenAIMessages(chatMessages),
        max_tokens: options?.maxTokens ?? 1024,
        temperature: options?.temperature ?? 0.3,
        stream: false,
      }
    : (() => {
        const { system, messages } = toAnthropicMessages(chatMessages)
        return {
          model: config.modelId,
          ...(system ? { system } : {}),
          messages,
          max_tokens: options?.maxTokens ?? 1024,
          temperature: options?.temperature ?? 0.3,
          stream: false,
        }
      })()

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: options?.signal,
  })

  if (!response.ok) {
    const respBody = await response.text()
    let detail = respBody.slice(0, 300)
    try {
      const parsed = JSON.parse(respBody)
      detail = parsed?.error?.message || parsed?.message || detail
    } catch {
      // keep raw
    }
    throw new ArkApiError(`API 返回 ${response.status}: ${detail}`, 'unknown')
  }

  const data = await response.json()

  if (config.apiFormat === 'openai') {
    // OpenAI format: { choices: [{ message: { content } }] }
    return data.choices?.[0]?.message?.content || ''
  } else {
    // Anthropic format: { content: [{ type: 'text', text }] }
    if (Array.isArray(data.content)) {
      return data.content
        .filter((b: { type: string }) => b.type === 'text')
        .map((b: { text: string }) => b.text)
        .join('')
    }
    return ''
  }
}
