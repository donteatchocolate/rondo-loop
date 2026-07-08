import { readFileSync, writeFileSync, existsSync, rmSync, readdirSync, statSync } from 'fs'
import { join, relative } from 'path'
import { resolveSafePath, ensureParentDir, getSessionWorkspace } from '../../workspace'

export interface ToolResult {
  content: string
  isError?: boolean
}

// ---------- write_file ----------

export async function write_file(sessionId: string, args: { path: string; content: string }): Promise<ToolResult> {
  try {
    const absPath = resolveSafePath(sessionId, args.path)
    const existed = existsSync(absPath)
    const oldSize = existed ? statSync(absPath).size : 0

    ensureParentDir(absPath)
    writeFileSync(absPath, args.content, 'utf-8')

    const newStats = statSync(absPath)
    const lines = args.content.split('\n').length
    const sizeKB = (newStats.size / 1024).toFixed(1)

    const dirPart = args.path.includes('/') ? args.path.split('/').slice(0, -1).join('/') : ''
    const dirMsg = dirPart && !existed ? `\nCreated directory: ${dirPart}/` : ''

    return {
      content: existed
        ? `File overwritten: ${args.path} (${lines} lines, ${sizeKB}KB)\nPrevious size: ${(oldSize / 1024).toFixed(1)}KB`
        : `File written: ${args.path} (${lines} lines, ${sizeKB}KB)${dirMsg}`,
    }
  } catch (err) {
    return { content: `Error: ${err instanceof Error ? err.message : String(err)}`, isError: true }
  }
}

// ---------- read_file ----------

export async function read_file(sessionId: string, args: { path: string }): Promise<ToolResult> {
  try {
    const absPath = resolveSafePath(sessionId, args.path)

    if (!existsSync(absPath)) {
      // List available files in the same directory
      const dir = absPath.split('/').slice(0, -1).join('/')
      let hint = ''
      if (existsSync(dir)) {
        const files = readdirSync(dir).filter(f => !f.startsWith('.'))
        if (files.length > 0) {
          hint = `\nAvailable files in ${args.path.includes('/') ? args.path.split('/').slice(0, -1).join('/') : '.'}:\n${files.map(f => `  - ${f}`).join('\n')}`
        }
      }
      return { content: `Error: File not found: ${args.path}${hint}`, isError: true }
    }

    const content = readFileSync(absPath, 'utf-8')
    const stats = statSync(absPath)
    const lines = content.split('\n').length
    const sizeKB = (stats.size / 1024).toFixed(1)

    return {
      content: `File: ${args.path}\nSize: ${sizeKB}KB, ${lines} lines\n\n${content}`,
    }
  } catch (err) {
    return { content: `Error: ${err instanceof Error ? err.message : String(err)}`, isError: true }
  }
}

// ---------- str_replace ----------

export async function str_replace(sessionId: string, args: { path: string; old_str: string; new_str: string }): Promise<ToolResult> {
  try {
    const absPath = resolveSafePath(sessionId, args.path)

    if (!existsSync(absPath)) {
      return { content: `Error: File not found: ${args.path}`, isError: true }
    }

    const content = readFileSync(absPath, 'utf-8')

    // Count occurrences
    const occurrences = content.split(args.old_str).length - 1

    if (occurrences === 0) {
      return {
        content: `Error: old_str not found in ${args.path}\nHint: Check for whitespace or indentation differences.`,
        isError: true,
      }
    }

    if (occurrences > 1) {
      return {
        content: `Error: old_str matches ${occurrences} locations in ${args.path}\nPlease provide a longer, more unique old_str that includes surrounding context.`,
        isError: true,
      }
    }

    // Exactly 1 match — safe to replace
    const newContent = content.replace(args.old_str, args.new_str)
    writeFileSync(absPath, newContent, 'utf-8')

    const stats = statSync(absPath)
    const sizeKB = (stats.size / 1024).toFixed(1)
    const oldSizeKB = (content.length / 1024).toFixed(1)

    return {
      content: `Replaced in ${args.path} (1 occurrence)\nFile size: ${sizeKB}KB (was ${oldSizeKB}KB)`,
    }
  } catch (err) {
    return { content: `Error: ${err instanceof Error ? err.message : String(err)}`, isError: true }
  }
}

// ---------- delete_file ----------

export async function delete_file(sessionId: string, args: { path: string }): Promise<ToolResult> {
  try {
    const absPath = resolveSafePath(sessionId, args.path)

    if (!existsSync(absPath)) {
      return { content: `Error: File or directory not found: ${args.path}`, isError: true }
    }

    const stats = statSync(absPath)
    const wasDir = stats.isDirectory()
    const sizeKB = (stats.size / 1024).toFixed(1)

    rmSync(absPath, { recursive: wasDir, force: false })

    return {
      content: wasDir
        ? `Directory deleted: ${args.path}/`
        : `File deleted: ${args.path} (${sizeKB}KB)`,
    }
  } catch (err) {
    return { content: `Error: ${err instanceof Error ? err.message : String(err)}`, isError: true }
  }
}

// ---------- list_directory ----------

export async function list_directory(sessionId: string, args: { path: string }): Promise<ToolResult> {
  try {
    // For root, use '.' which maps to workspace root
    const relPath = args.path === '.' ? '' : args.path
    const absPath = resolveSafePath(sessionId, relPath || '.')

    if (!existsSync(absPath)) {
      return { content: `Error: Directory not found: ${args.path}`, isError: true }
    }

    const stats = statSync(absPath)
    if (!stats.isDirectory()) {
      return { content: `Error: ${args.path} is not a directory`, isError: true }
    }

    const tree = buildTree(absPath, absPath, 3)
    return { content: `Directory: ${args.path}\n\n${tree}` }
  } catch (err) {
    return { content: `Error: ${err instanceof Error ? err.message : String(err)}`, isError: true }
  }
}

function buildTree(dirPath: string, rootPath: string, maxDepth: number, indent = '', depth = 0): string {
  if (depth >= maxDepth) return `${indent}... (max depth reached)`

  const entries = readdirSync(dirPath).filter(e => !e.startsWith('.') && e !== 'node_modules')
  const lines: string[] = []

  for (const entry of entries) {
    const fullPath = join(dirPath, entry)
    const relPath = relative(rootPath, fullPath)
    const stats = statSync(fullPath)

    if (stats.isDirectory()) {
      lines.push(`${indent}${entry}/`)
      lines.push(buildTree(fullPath, rootPath, maxDepth, indent + '  ', depth + 1))
    } else {
      const sizeKB = (stats.size / 1024).toFixed(1)
      lines.push(`${indent}${entry} (${sizeKB}KB)`)
    }
  }

  return lines.filter(Boolean).join('\n')
}
