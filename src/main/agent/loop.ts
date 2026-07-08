import { logger } from '../logger'
import type { ArkConfig } from '../llm/ark'
import {
  toolDefinitions,
  toolsForPhase,
  executeTool,
  type ToolCall,
  type ToolDefinition,
  type AgentMode,
  type AgentPhase,
  type Plan,
} from './tools'

const CODE_MODE_PROMPT = `你是 Rondo Loop，一个编程智能体，当前处于【编码模式】。你可以通过工具操作文件系统和执行命令来完成用户的编程任务，可以直接动手。

工作规则：
1. 先理解需求，再动手。如果需求不明确，先问用户。
2. 创建文件时给出完整文件内容，不要省略。
3. 修改已有文件时，优先使用 str_replace 而不是重写整个文件。
4. 执行命令后检查输出，有报错就修复。
5. 不要一次创建太多文件，分步骤来，每步检查结果。
6. 长运行命令（如 dev server）用 & 放到后台。
7. 任务完成后用文字告诉用户结果和如何使用。`

const PLAN_PLANNING_PROMPT = `你是 Rondo Loop 编程智能体，当前处于【计划模式 - 规划阶段】。

在这个阶段你【只能读，不能改】。你可以用 read_file、list_directory、只读的 bash 命令（ls、cat、grep、find、git status/log/diff 等）来了解项目现状。

你的唯一产出是调用 submit_plan 工具，给出一份清晰的分步计划。不要试图直接创建或修改文件——写类工具在这个阶段不可用。

计划要求：
1. 先充分了解现状（读关键文件、看目录结构）再规划。
2. 每一步要具体：涉及哪个文件、做什么改动、跑什么命令。
3. 步骤之间有合理顺序，前置依赖在前。
4. 指出风险、假设和需要用户确认的地方。
了解清楚后立即调用 submit_plan，不要反复读无关文件。`

function planExecutionPrompt(plan: Plan): string {
  const steps = plan.steps
    .map((s, i) => `${i}. [${s.kind}] ${s.title} — ${s.detail}`)
    .join('\n')
  return `你是 Rondo Loop 编程智能体，当前处于【计划模式 - 执行阶段】。

用户已批准以下计划，请严格按计划逐步执行：

概述：${plan.summary}

步骤：
${steps}
${plan.risks ? `\n风险/假设：${plan.risks}` : ''}

执行规则：
1. 按计划顺序执行，每开始一步先调用 mark_step 标记该步为 running，完成后标记为 done，失败标记为 failed。
2. 每完成一步检查结果，有报错先修复再继续。
3. 如果发现计划有问题必须偏离，先用文字说明原因再调整。
4. 全部完成后用文字总结做了什么、如何验证。`
}

export interface AgentMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  tool_call_id?: string
  tool_calls?: ToolCall[]
}

export interface AgentCallbacks {
  onChunk: (text: string) => void
  onToolStart: (toolCall: ToolCall) => void
  onToolOutput: (toolCall: ToolCall, chunk: string) => void
  onToolDone: (toolCall: ToolCall, result: string, isError: boolean) => void
  onDone: (fullText: string, totalTokens: number) => void
  onError: (error: Error) => void
  /** v0.3: planning phase produced a plan. */
  onPlanReady?: (plan: Plan) => void
  /** v0.3: execution phase step progress. */
  onStepProgress?: (stepIndex: number, status: 'running' | 'done' | 'failed') => void
}

export interface RunOptions {
  mode: AgentMode
  phase?: AgentPhase
  approvedPlan?: Plan
}

const MAX_ITERATIONS = 25

function systemPromptFor(options: RunOptions): string {
  if (options.mode === 'plan' && options.phase === 'planning') return PLAN_PLANNING_PROMPT
  if (options.mode === 'plan' && options.phase === 'execution' && options.approvedPlan) {
    return planExecutionPrompt(options.approvedPlan)
  }
  return CODE_MODE_PROMPT
}

/**
 * Run the agent loop: call API → if tool_calls, execute → feed result back → repeat.
 * Supports code mode (direct ReAct) and plan mode (planning / execution phases).
 */
export async function runAgentLoop(
  config: ArkConfig,
  sessionId: string,
  messages: AgentMessage[],
  callbacks: AgentCallbacks,
  options: RunOptions = { mode: 'code' },
  signal?: AbortSignal
): Promise<void> {
  let fullText = ''
  let iteration = 0
  let totalTokens = 0
  let planSubmitted = false

  const activeTools = toolsForPhase(options.mode, options.phase)

  // Prepend mode-specific system prompt
  const allMessages: AgentMessage[] = [
    { role: 'system', content: systemPromptFor(options) },
    ...messages.filter(m => m.role !== 'system'),
  ]

  try {
    while (iteration < MAX_ITERATIONS) {
      iteration++
      logger.info({ sessionId, iteration, mode: options.mode, phase: options.phase }, 'Agent loop iteration')

      // Call API with the tools active for this mode/phase
      const response = await callApiWithTools(config, allMessages, activeTools, signal)

      // Estimate tokens
      totalTokens += estimateTokens(response.content || '')

      // Push text content to frontend
      if (response.content) {
        fullText += response.content
        callbacks.onChunk(response.content)
      }

      // No tool calls → agent is done
      if (!response.tool_calls || response.tool_calls.length === 0) {
        callbacks.onDone(fullText, totalTokens)
        return
      }

      // Add assistant message with tool_calls to history
      allMessages.push({
        role: 'assistant',
        content: response.content || '',
        tool_calls: response.tool_calls,
      })

      // Execute each tool call
      for (const toolCall of response.tool_calls) {
        if (signal?.aborted) {
          callbacks.onDone(fullText, totalTokens)
          return
        }

        const isVirtual = toolCall.function.name === 'submit_plan' || toolCall.function.name === 'mark_step'
        if (!isVirtual) callbacks.onToolStart(toolCall)

        const result = await executeTool(
          sessionId,
          toolCall,
          {
            onOutput: (chunk: string) => {
              callbacks.onToolOutput(toolCall, chunk)
            },
          },
          {
            mode: options.mode,
            phase: options.phase,
            onPlanSubmitted: (plan) => {
              planSubmitted = true
              callbacks.onPlanReady?.(plan)
            },
            onStepProgress: (stepIndex, status) => {
              callbacks.onStepProgress?.(stepIndex, status)
            },
          }
        )

        totalTokens += estimateTokens(result.content)

        if (!isVirtual) callbacks.onToolDone(toolCall, result.content, result.isError || false)

        // Add tool result to message history
        allMessages.push({
          role: 'tool',
          content: result.content,
          tool_call_id: toolCall.id,
        })
      }

      // Planning phase ends as soon as a plan is submitted — do not keep looping.
      if (options.mode === 'plan' && options.phase === 'planning' && planSubmitted) {
        callbacks.onDone(fullText, totalTokens)
        return
      }
    }

    // Planning phase ran out of iterations without submitting a plan.
    if (options.mode === 'plan' && options.phase === 'planning' && !planSubmitted) {
      logger.warn({ sessionId }, 'Planning phase ended without submit_plan')
      callbacks.onError(
        new Error('规划阶段结束但未能产出计划。请尝试更明确地描述任务，或切换到编码模式直接执行。')
      )
      return
    }

    logger.warn({ sessionId, iteration }, 'Agent loop reached max iterations')
    callbacks.onDone(fullText, totalTokens)
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.message.includes('aborted'))) {
      callbacks.onDone(fullText, totalTokens)
      return
    }
    callbacks.onError(err instanceof Error ? err : new Error(String(err)))
  }
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

// ---------- API Call with Tools ----------

interface ApiResponse {
  content: string
  tool_calls?: ToolCall[]
}

/** Structured API error carrying a stable code + user-friendly message. */
export class ApiError extends Error {
  code: string
  status: number
  constructor(code: string, message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

/** Parse a non-OK HTTP response into a friendly, actionable error. */
function parseApiError(status: number, rawBody: string): ApiError {
  let apiCode = ''
  let apiMsg = ''
  try {
    const parsed = JSON.parse(rawBody)
    apiCode = parsed?.error?.code || ''
    apiMsg = parsed?.error?.message || ''
  } catch {
    // body wasn't JSON, fall back to raw text below
  }

  // Quota exceeded
  if (status === 429 && /quota/i.test(apiCode)) {
    const reset = apiMsg.match(/reset at ([^.]+)/i)?.[1]?.trim()
    const when = reset ? `将在 ${reset} 重置` : '请稍后重试'
    return new ApiError(
      'quota_exceeded',
      `使用额度已用尽，${when}。可等待重置或升级套餐后再试。`,
      status
    )
  }

  // Generic rate limit
  if (status === 429) {
    return new ApiError('rate_limited', '请求过于频繁，已触发限流，请稍后再试。', status)
  }

  // Auth problems
  if (status === 401 || status === 403) {
    return new ApiError('auth_failed', 'API 鉴权失败，请检查 API Key 是否正确、是否已过期。', status)
  }

  // Model / endpoint not found
  if (status === 404) {
    return new ApiError('model_not_found', '模型 ID 不存在或 Base URL 配置有误，请到设置中检查。', status)
  }

  // Server-side errors
  if (status >= 500) {
    return new ApiError('server_error', `模型服务暂时不可用（${status}），请稍后重试。`, status)
  }

  const detail = apiMsg || rawBody.slice(0, 200)
  return new ApiError('api_error', `API 请求失败（${status}）：${detail}`, status)
}

/** Convert OpenAI-style tool definitions to Anthropic tool format. */
function toAnthropicTools(tools: ToolDefinition[]): Array<Record<string, unknown>> {
  return tools.map(t => ({
    name: t.function.name,
    description: t.function.description,
    input_schema: t.function.parameters,
  }))
}

/** Convert OpenAI-style tool definitions to OpenAI tool format. */
function toOpenAITools(tools: ToolDefinition[]): Array<Record<string, unknown>> {
  return tools.map(t => ({
    type: 'function',
    function: {
      name: t.function.name,
      description: t.function.description,
      parameters: t.function.parameters,
    },
  }))
}

/**
 * Convert internal AgentMessage[] into Anthropic Messages API format.
 * - system messages are hoisted into a top-level `system` string
 * - assistant tool_calls become `tool_use` content blocks
 * - tool results become `tool_result` blocks inside a user message
 *   (consecutive tool results are merged into one user message)
 */
function toAnthropicMessages(messages: AgentMessage[]): {
  system: string
  messages: Array<Record<string, unknown>>
} {
  let system = ''
  const out: Array<Record<string, unknown>> = []

  for (const m of messages) {
    if (m.role === 'system') {
      system = system ? `${system}\n\n${m.content}` : m.content
      continue
    }

    if (m.role === 'tool') {
      const block = {
        type: 'tool_result',
        tool_use_id: m.tool_call_id,
        content: m.content,
      }
      const last = out[out.length - 1]
      // Merge consecutive tool results into a single user message.
      if (last && last.role === 'user' && Array.isArray(last.content)) {
        ;(last.content as unknown[]).push(block)
      } else {
        out.push({ role: 'user', content: [block] })
      }
      continue
    }

    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      const content: Array<Record<string, unknown>> = []
      if (m.content) content.push({ type: 'text', text: m.content })
      for (const tc of m.tool_calls) {
        let input: unknown = {}
        try {
          input = JSON.parse(tc.function.arguments || '{}')
        } catch {
          input = {}
        }
        content.push({ type: 'tool_use', id: tc.id, name: tc.function.name, input })
      }
      out.push({ role: 'assistant', content })
      continue
    }

    out.push({ role: m.role, content: m.content })
  }

  return { system, messages: out }
}

/**
 * Convert internal AgentMessage[] into OpenAI Chat Completions format.
 * - system messages stay inline
 * - assistant tool_calls become `tool_calls` field with function calling format
 * - tool results become separate `role: 'tool'` messages with `tool_call_id`
 */
function toOpenAIMessages(messages: AgentMessage[]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = []

  for (const m of messages) {
    if (m.role === 'system') {
      out.push({ role: 'system', content: m.content })
      continue
    }

    if (m.role === 'tool') {
      out.push({
        role: 'tool',
        content: m.content,
        tool_call_id: m.tool_call_id,
      })
      continue
    }

    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      const assistantMsg: Record<string, unknown> = { role: 'assistant' }
      if (m.content) {
        assistantMsg.content = m.content
      } else {
        assistantMsg.content = null
      }
      assistantMsg.tool_calls = m.tool_calls.map(tc => ({
        id: tc.id,
        type: 'function',
        function: {
          name: tc.function.name,
          arguments: tc.function.arguments || '{}',
        },
      }))
      out.push(assistantMsg)
      continue
    }

    out.push({ role: m.role, content: m.content })
  }

  return out
}

interface AnthropicContentBlock {
  type: string
  text?: string
  id?: string
  name?: string
  input?: Record<string, unknown>
}

async function callApiWithTools(
  config: ArkConfig,
  messages: AgentMessage[],
  tools: ToolDefinition[],
  signal?: AbortSignal
): Promise<ApiResponse> {
  const isAnthropic = config.apiFormat !== 'openai'

  const url = isAnthropic
    ? `${config.baseUrl.replace(/\/+$/, '')}/messages`
    : `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (isAnthropic) {
    headers['x-api-key'] = config.apiKey
    headers['anthropic-version'] = '2023-06-01'
  } else {
    headers['Authorization'] = `Bearer ${config.apiKey}`
  }

  const body: Record<string, unknown> = {
    model: config.modelId,
    max_tokens: config.maxTokens,
  }

  if (isAnthropic) {
    const { system, messages: anthropicMessages } = toAnthropicMessages(messages)
    body.system = system
    body.messages = anthropicMessages
    body.tools = toAnthropicTools(tools)
  } else {
    body.messages = toOpenAIMessages(messages)
    body.tools = toOpenAITools(tools)
  }

  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err
    throw new ApiError('network_error', '网络请求失败，请检查网络连接或 Base URL 是否可访问。', 0)
  }

  if (!response.ok) {
    const text = await response.text()
    throw parseApiError(response.status, text)
  }

  const raw = await response.text()
  let data: any
  try {
    data = JSON.parse(raw)
  } catch {
    throw new ApiError(
      'invalid_response',
      `API 返回了非预期内容（可能 Base URL 配置有误，未指向正确的接口地址）。请求地址：${url}`,
      response.status
    )
  }

  if (isAnthropic) {
    // Anthropic response: { content: [{ type: 'text', text }, { type: 'tool_use', id, name, input }] }
    if (data.type === 'error' || data.error) {
      throw new ApiError('api_error', data.error?.message || 'API 返回错误。', response.status)
    }
    if (!Array.isArray(data.content)) {
      throw new ApiError('invalid_response', 'API 响应格式异常：未包含有效的回复内容。', response.status)
    }

    let text = ''
    const toolCalls: ToolCall[] = []
    for (const block of data.content) {
      if (block.type === 'text' && block.text) {
        text += block.text
      } else if (block.type === 'tool_use' && block.id && block.name) {
        toolCalls.push({
          id: block.id,
          function: {
            name: block.name,
            arguments: JSON.stringify(block.input ?? {}),
          },
        })
      }
    }

    return {
      content: text,
      tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
    }
  } else {
    // OpenAI response: { choices: [{ message: { content, tool_calls: [{ id, function: { name, arguments } }] } }] }
    if (data.error) {
      throw new ApiError('api_error', data.error.message || 'API 返回错误。', response.status)
    }
    const message = data.choices?.[0]?.message
    if (!message) {
      throw new ApiError('invalid_response', 'API 响应格式异常：未包含有效的回复内容。', response.status)
    }

    const text = message.content || ''
    const toolCalls: ToolCall[] = []
    if (Array.isArray(message.tool_calls)) {
      for (const tc of message.tool_calls) {
        if (tc.id && tc.function?.name) {
          toolCalls.push({
            id: tc.id,
            function: {
              name: tc.function.name,
              arguments: tc.function.arguments || '{}',
            },
          })
        }
      }
    }

    return {
      content: text,
      tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
    }
  }
}
