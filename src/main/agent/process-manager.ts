import { ChildProcess } from 'child_process'
import { logger } from '../logger'

// Map<sessionId, ChildProcess[]>
const sessionProcesses = new Map<string, ChildProcess[]>()

// Map<pid, sessionId> — for reverse lookup
const pidToSession = new Map<number, string>()

export function trackProcess(sessionId: string, proc: ChildProcess): void {
  const list = sessionProcesses.get(sessionId) || []
  list.push(proc)
  sessionProcesses.set(sessionId, list)

  if (proc.pid) {
    pidToSession.set(proc.pid, sessionId)
  }

  proc.on('exit', () => {
    if (proc.pid) {
      pidToSession.delete(proc.pid)
    }
    const arr = sessionProcesses.get(sessionId)
    if (arr) {
      const idx = arr.indexOf(proc)
      if (idx >= 0) arr.splice(idx, 1)
      if (arr.length === 0) sessionProcesses.delete(sessionId)
    }
  })
}

export function killSessionProcesses(sessionId: string): void {
  const list = sessionProcesses.get(sessionId)
  if (!list || list.length === 0) return

  for (const proc of list) {
    try {
      if (!proc.killed) {
        proc.kill('SIGTERM')
        // Force kill after 3 seconds if still alive
        setTimeout(() => {
          if (!proc.killed) {
            proc.kill('SIGKILL')
          }
        }, 3000)
      }
    } catch (err) {
      logger.error({ err, pid: proc.pid }, 'Failed to kill process')
    }
  }

  sessionProcesses.delete(sessionId)
  logger.info({ sessionId, count: list.length }, 'Killed session processes')
}

export function killAllProcesses(): void {
  for (const [sessionId] of sessionProcesses) {
    killSessionProcesses(sessionId)
  }
  logger.info('Killed all tracked processes')
}

export function getActiveProcessCount(sessionId: string): number {
  const list = sessionProcesses.get(sessionId)
  return list ? list.filter(p => !p.killed).length : 0
}
