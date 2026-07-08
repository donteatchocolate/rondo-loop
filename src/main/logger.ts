import pino from 'pino'

let _logger: pino.Logger | null = null

function getLogger(): pino.Logger {
  if (_logger) return _logger
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { app } = require('electron')
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { join } = require('path')
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { existsSync, mkdirSync } = require('fs')
    const logDir = join(app.getPath('userData'), 'logs')
    if (!existsSync(logDir)) {
      mkdirSync(logDir, { recursive: true })
    }
    _logger = pino({
      level: app.isPackaged ? 'info' : 'debug',
      transport: {
        targets: [
          {
            target: 'pino-pretty',
            level: 'debug',
            options: {
              colorize: true,
              translateTime: 'HH:MM:ss',
              ignore: 'pid,hostname'
            }
          },
          {
            target: 'pino/file',
            level: 'info',
            options: {
              destination: join(logDir, 'app.log'),
              mkdir: true
            }
          }
        ]
      }
    })
  } catch {
    // Non-electron environment (tests, scripts) — use console-only logger
    _logger = pino({
      level: 'debug',
      transport: {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' }
      }
    })
  }
  return _logger
}

// Proxy that lazily creates the real logger on first use.
// This avoids calling app.getPath() at module load time,
// which would crash in non-Electron environments (tests, scripts).
const handler: ProxyHandler<{}> = {
  get(_target, prop) {
    const logger = getLogger()
    const val = (logger as any)[prop]
    return typeof val === 'function' ? val.bind(logger) : val
  },
}

export const logger = new Proxy({}, handler) as pino.Logger
