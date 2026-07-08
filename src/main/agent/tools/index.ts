import { write_file, read_file, str_replace, list_directory, delete_file, type ToolResult } from './file'
import { bash, type BashCallbacks } from './bash'

// ---------- Tool Types ----------

export interface ToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: {
      type: 'object'
      properties: Record<string, unknown>
      required: string[]
    }
  }
}

export interface ToolCall {
  id: string
  function: {
    name: string
    arguments: string
  }
}

export type ToolExecutor = (
  sessionId: string,
  args: Record<string, unknown>,
  callbacks?: BashCallbacks
) => Promise<ToolResult>

// v0.3: agent modes and phases
export type AgentMode = 'code' | 'plan'
export type AgentPhase = 'planning' | 'execution'

// v0.3: structured plan produced by submit_plan
export interface PlanStep {
  title: string
  detail: string
  kind: 'create' | 'edit' | 'delete' | 'command' | 'check'
}
export interface Plan {
  summary: string
  steps: PlanStep[]
  risks?: string
}

// ---------- Tool Registry ----------

const toolExecutors: Record<string, ToolExecutor> = {
  write_file: (sessionId, args) => write_file(sessionId, args as { path: string; content: string }),
  read_file: (sessionId, args) => read_file(sessionId, args as { path: string }),
  str_replace: (sessionId, args) => str_replace(sessionId, args as { path: string; old_str: string; new_str: string }),
  delete_file: (sessionId, args) => delete_file(sessionId, args as { path: string }),
  list_directory: (sessionId, args) => list_directory(sessionId, args as { path: string }),
  bash: (sessionId, args, callbacks) => bash(sessionId, args as { command: string; timeout?: number }, callbacks),
}

// Read-only bash executor for planning phase
const readOnlyBashExecutor: ToolExecutor = (sessionId, args, callbacks) =>
  bash(sessionId, args as { command: string; timeout?: number }, callbacks, { readOnly: true })

export const toolDefinitions: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create a new file or completely overwrite an existing file with the given content.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path from workspace root, e.g. "src/App.tsx"' },
          content: { type: 'string', description: 'The full content to write to the file' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read the complete content of a file. Returns the file content and metadata.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path from workspace root' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'str_replace',
      description: 'Replace a specific string in a file. The old_str must appear exactly once in the file.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path from workspace root' },
          old_str: { type: 'string', description: 'The exact string to replace. Must be unique in the file.' },
          new_str: { type: 'string', description: 'The replacement string' },
        },
        required: ['path', 'old_str', 'new_str'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_file',
      description: 'Delete a file or directory. If the path is a directory, it will be deleted recursively.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path from workspace root' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_directory',
      description: 'List all files and directories at the given path. Returns a tree structure. Use "." for root.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path from workspace root. Use "." for root.' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'bash',
      description: 'Execute a bash command. Returns exit code and output. For long-running commands like "npm run dev", append "&" to run in background.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'The bash command to execute' },
          timeout: { type: 'number', description: 'Timeout in seconds. Default 120.' },
        },
        required: ['command'],
      },
    },
  },
]

// ---------- v0.3: plan-mode tool definitions ----------

export const submitPlanTool: ToolDefinition = {
  type: 'function',
  function: {
    name: 'submit_plan',
    description:
      'Submit a step-by-step plan for the user to review before execution. In plan mode you MUST call this instead of modifying files. Only call it after you have read enough of the project to plan concretely.',
    parameters: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'One-paragraph summary of what you will do and why.' },
        steps: {
          type: 'array',
          description: 'Ordered list of concrete steps.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Short title of the step' },
              detail: { type: 'string', description: 'What this step does, which files/commands are involved' },
              kind: { type: 'string', enum: ['create', 'edit', 'delete', 'command', 'check'], description: 'Type of action' },
            },
            required: ['title', 'detail', 'kind'],
          },
        },
        risks: { type: 'string', description: 'Any risks, assumptions, or things the user should confirm.' },
      },
      required: ['summary', 'steps'],
    },
  },
}

export const markStepTool: ToolDefinition = {
  type: 'function',
  function: {
    name: 'mark_step',
    description:
      'Report progress on the approved plan. Call this whenever you start or finish a plan step so the user can track execution.',
    parameters: {
      type: 'object',
      properties: {
        stepIndex: { type: 'number', description: 'Zero-based index of the plan step.' },
        status: { type: 'string', enum: ['running', 'done', 'failed'], description: 'Current status of the step.' },
      },
      required: ['stepIndex', 'status'],
    },
  },
}

// Read-only subset of file/dir tools used during the planning phase
const READONLY_TOOL_NAMES = new Set(['read_file', 'list_directory', 'bash'])

/** Select the tool definitions available for a given mode/phase. */
export function toolsForPhase(mode: AgentMode, phase?: AgentPhase): ToolDefinition[] {
  if (mode === 'plan' && phase === 'planning') {
    // Read-only tools + submit_plan. Write tools are physically absent.
    return [...toolDefinitions.filter((t) => READONLY_TOOL_NAMES.has(t.function.name)), submitPlanTool]
  }
  if (mode === 'plan' && phase === 'execution') {
    return [...toolDefinitions, markStepTool]
  }
  // code mode
  return toolDefinitions
}

export interface ExecuteToolOptions {
  mode?: AgentMode
  phase?: AgentPhase
  /** Called when the model submits a plan (planning phase). */
  onPlanSubmitted?: (plan: Plan) => void
  /** Called when the model reports step progress (execution phase). */
  onStepProgress?: (stepIndex: number, status: 'running' | 'done' | 'failed') => void
}

export async function executeTool(
  sessionId: string,
  toolCall: ToolCall,
  callbacks?: BashCallbacks,
  options?: ExecuteToolOptions
): Promise<ToolResult> {
  const name = toolCall.function.name
  let args: Record<string, unknown>

  try {
    args = JSON.parse(toolCall.function.arguments)
  } catch {
    return { content: `Error: Invalid JSON arguments: ${toolCall.function.arguments}`, isError: true }
  }

  // v0.3: virtual tools handled inline
  if (name === 'submit_plan') {
    const plan: Plan = {
      summary: String(args.summary ?? ''),
      steps: Array.isArray(args.steps) ? (args.steps as PlanStep[]) : [],
      risks: args.risks ? String(args.risks) : undefined,
    }
    options?.onPlanSubmitted?.(plan)
    return { content: `Plan submitted with ${plan.steps.length} step(s). Waiting for user review.` }
  }
  if (name === 'mark_step') {
    const stepIndex = Number(args.stepIndex ?? 0)
    const status = (args.status as 'running' | 'done' | 'failed') ?? 'running'
    options?.onStepProgress?.(stepIndex, status)
    return { content: `Step ${stepIndex} marked as ${status}.` }
  }

  // Planning phase: enforce read-only for shared tools
  if (options?.mode === 'plan' && options?.phase === 'planning') {
    if (name === 'bash') {
      return readOnlyBashExecutor(sessionId, args, callbacks)
    }
    if (!READONLY_TOOL_NAMES.has(name)) {
      return {
        content: `Error: Tool "${name}" is not available during planning. Only read_file, list_directory, read-only bash, and submit_plan are allowed.`,
        isError: true,
      }
    }
  }

  const executor = toolExecutors[name]
  if (!executor) {
    return { content: `Error: Unknown tool "${name}"`, isError: true }
  }

  return executor(sessionId, args, callbacks)
}

export function getToolNames(): string[] {
  return toolDefinitions.map(t => t.function.name)
}
