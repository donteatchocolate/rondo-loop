import { spawn } from 'child_process'
import { resolve, join } from 'path'
import { statSync } from 'fs'
import { getSessionWorkspace } from '../../workspace'
import { trackProcess } from '../process-manager'
import { logger } from '../../logger'
import type { ToolResult } from './file'

// Dangerous command patterns — reject immediately
const DANGEROUS_PATTERNS: RegExp[] = [
  /rm\s+-rf\s+\/($|\s)/,
  /sudo\s/,
  /chmod\s+777/,
  /dd\s+if=/,
  /mkfs/,
  /:\(\)\{\s*:\|:&\s*\};:/,
  /\bshutdown\b/,
  /\breboot\b/,
  /curl.*\|\s*(sh|bash)/,
  /wget.*\|\s*(sh|bash)/,
  />\s*\/dev\/sd/,
  /kill\s+-9\s+-1/,
]

// Read-only command whitelist (plan mode / planning phase). Only these prefixes allowed.
const READONLY_WHITELIST = [
  'ls', 'cat', 'head', 'tail', 'grep', 'rg', 'find', 'pwd', 'wc', 'tree', 'echo',
  'git status', 'git log', 'git diff', 'git branch', 'git show', 'git remote',
  'node -v', 'node --version', 'npm ls', 'npm list', 'npm view', 'npm -v', 'which',
  'stat', 'file', 'du', 'df', 'env', 'printenv', 'date', 'whoami',
]

function isReadOnlyCommand(command: string): boolean {
  // Reject anything with write/redirect/pipe-to-shell or chained mutators.
  const trimmed = command.trim()
  // Split on chaining operators; every segment must be whitelisted.
  const segments = trimmed.split(/&&|\|\||;|\|/).map((s) => s.trim()).filter(Boolean)
  if (segments.length === 0) return false
  return segments.every((seg) => {
    if (/[>]/.test(seg)) return false // no output redirection
    return READONLY_WHITELIST.some((w) => seg === w || seg.startsWith(w + ' '))
  })
}

// Track cwd per session (so `cd` persists across bash calls)
const sessionCwd = new Map<string, string>()

const DEFAULT_TIMEOUT = 120 // seconds
const MAX_OUTPUT = 10000 // chars
const OUTPUT_HEAD = 5000
const OUTPUT_TAIL = 2000

export interface BashCallbacks {
  onOutput?: (chunk: string) => void
}

export async function bash(
  sessionId: string,
  args: { command: string; timeout?: number },
  callbacks?: BashCallbacks,
  options?: { readOnly?: boolean }
): Promise<ToolResult> {
  const command = args.command
  const timeout = args.timeout ?? DEFAULT_TIMEOUT

  // Safety check
  for (const pattern of DANGEROUS_PATTERNS) {
    if (pattern.test(command)) {
      return {
        content: `Error: Command blocked by safety policy.\nReason: "${command}" matches a dangerous pattern.`,
        isError: true,
      }
    }
  }

  // Read-only enforcement (plan mode / planning phase)
  if (options?.readOnly && !isReadOnlyCommand(command)) {
    return {
      content: `Error: In plan mode only read-only commands are allowed (ls, cat, grep, find, git status/log/diff, etc.). "${command}" is not permitted. Do not attempt to modify files during planning.`,
      isError: true,
    }
  }

  // Determine if background (ends with &)
  const isBackground = command.trim().endsWith('&')
  const actualCommand = isBackground ? command.trim().slice(0, -1).trim() : command

  const cwd = sessionCwd.get(sessionId) || getSessionWorkspace(sessionId)

  try {
    if (isBackground) {
      return runBackground(sessionId, actualCommand, cwd, callbacks)
    } else {
      const result = await runForeground(sessionId, actualCommand, cwd, timeout, callbacks)
      // Track cd commands to update cwd for future calls
      const cdMatch = actualCommand.match(/(?:^|&&\s*)cd\s+(\S+)/)
      if (cdMatch) {
        const newDir = resolve(cwd, cdMatch[1])
        try {
          if (statSync(newDir).isDirectory() && newDir.startsWith(getSessionWorkspace(sessionId))) {
            sessionCwd.set(sessionId, newDir)
          }
        } catch { /* invalid path, keep old cwd */ }
      }
      return result
    }
  } catch (err) {
    return {
      content: `Error: ${err instanceof Error ? err.message : String(err)}`,
      isError: true,
    }
  }
}

// ---------- Foreground execution ----------

function runForeground(
  sessionId: string,
  command: string,
  cwd: string,
  timeout: number,
  callbacks?: BashCallbacks
): Promise<ToolResult> {
  return new Promise((resolve) => {
    const proc = spawn(command, {
      cwd,
      shell: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    trackProcess(sessionId, proc)

    let stdout = ''
    let stderr = ''
    let timedOut = false

    const timer = setTimeout(() => {
      timedOut = true
      if (!proc.killed) {
        proc.kill('SIGTERM')
        setTimeout(() => {
          if (!proc.killed) proc.kill('SIGKILL')
        }, 2000)
      }
    }, timeout * 1000)

    proc.stdout?.on('data', (data: Buffer) => {
      const str = data.toString()
      stdout += str
      callbacks?.onOutput?.(str)
    })

    proc.stderr?.on('data', (data: Buffer) => {
      const str = data.toString()
      stderr += str
      callbacks?.onOutput?.(str)
    })

    proc.on('error', (err) => {
      clearTimeout(timer)
      resolve({
        content: `Command: ${command}\nError: ${err.message}`,
        isError: true,
      })
    })

    proc.on('close', (code) => {
      clearTimeout(timer)

      if (timedOut) {
        const truncated = truncateOutput(stdout + stderr)
        resolve({
          content: `Command: ${command}\nTimed out after ${timeout}s (process was running in foreground)\nPartial output:\n${truncated}\nNote: If this is a long-running process like a dev server, append '&' to run it in background.`,
          isError: true,
        })
        return
      }

      let output = ''
      if (stdout) output += stdout
      if (stderr) output += (output ? '\n' : '') + stderr
      output = truncateOutput(output)

      const exitMsg = code === 0 ? `Exit code: 0` : `Exit code: ${code}`

      resolve({
        content: `Command: ${command}\n${exitMsg}\n\n${output}`,
        isError: code !== 0,
      })
    })
  })
}

// ---------- Background execution ----------

function runBackground(
  sessionId: string,
  command: string,
  cwd: string,
  callbacks?: BashCallbacks
): ToolResult {
  const proc = spawn(command, {
    cwd,
    shell: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: false,
  })

  trackProcess(sessionId, proc)

  const pid = proc.pid

  // Collect output for later retrieval (but don't block)
  let outputBuffer = ''
  proc.stdout?.on('data', (data: Buffer) => {
    const str = data.toString()
    outputBuffer += str
    callbacks?.onOutput?.(str)
    // Keep buffer bounded
    if (outputBuffer.length > MAX_OUTPUT) {
      outputBuffer = outputBuffer.slice(-MAX_OUTPUT)
    }
  })

  proc.stderr?.on('data', (data: Buffer) => {
    const str = data.toString()
    outputBuffer += str
    callbacks?.onOutput?.(str)
    if (outputBuffer.length > MAX_OUTPUT) {
      outputBuffer = outputBuffer.slice(-MAX_OUTPUT)
    }
  })

  proc.on('exit', (code) => {
    logger.info({ sessionId, pid, code }, 'Background process exited')
  })

  return {
    content: `Background process started (pid: ${pid})\nCommand: ${command}`,
  }
}

// ---------- Output truncation ----------

function truncateOutput(output: string): string {
  if (output.length <= MAX_OUTPUT) return output

  const head = output.slice(0, OUTPUT_HEAD)
  const tail = output.slice(-OUTPUT_TAIL)
  const truncated = output.length - OUTPUT_HEAD - OUTPUT_TAIL

  return `${head}\n\n... (${truncated} chars truncated) ...\n\n${tail}`
}
