import { vi } from 'vitest'
import { mkdirSync, rmSync, existsSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { initDatabase, closeDatabase } from '../main/database/index'

// ---- Mock electron module ----
const testUserData = join(tmpdir(), `rondo-test-${Date.now()}`)
const testDocuments = join(tmpdir(), `rondo-docs-${Date.now()}`)

if (!existsSync(testUserData)) mkdirSync(testUserData, { recursive: true })
if (!existsSync(testDocuments)) mkdirSync(testDocuments, { recursive: true })

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => {
      if (name === 'userData') return testUserData
      if (name === 'documents') return testDocuments
      return testUserData
    },
    isPackaged: false,
  },
  ipcMain: {
    handle: vi.fn(),
    removeHandler: vi.fn(),
  },
  BrowserWindow: {
    fromWebContents: vi.fn(() => null),
  },
  dialog: {
    showSaveDialog: vi.fn(),
    showOpenDialog: vi.fn(),
    showMessageBox: vi.fn(),
  },
  shell: {
    openExternal: vi.fn(),
  },
}))

// Initialize database before all tests
initDatabase()

// Cleanup after all tests
afterAll(() => {
  closeDatabase()
  try {
    rmSync(testUserData, { recursive: true, force: true })
    rmSync(testDocuments, { recursive: true, force: true })
  } catch {
    // ignore
  }
})
