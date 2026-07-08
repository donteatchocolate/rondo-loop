import { useState } from 'react'
import { useStore } from '../store'
import type { Settings } from '../types'
import { X, Loader2, CheckCircle2, AlertCircle, Download, Trash2, Database } from 'lucide-react'

export default function SettingsModal() {
  const show = useStore((s) => s.showSettings)
  const setShow = useStore((s) => s.setShowSettings)
  const settings = useStore((s) => s.settings)
  const saveSettings = useStore((s) => s.saveSettings)
  const testStatus = useStore((s) => s.testStatus)
  const testConnection = useStore((s) => s.testConnection)
  const currentSessionId = useStore((s) => s.currentSessionId)
  const exportSession = useStore((s) => s.exportSession)
  const exportMemory = useStore((s) => s.exportMemory)
  const deleteAllData = useStore((s) => s.deleteAllData)

  const [form, setForm] = useState<Settings>(settings)
  const [saving, setSaving] = useState(false)
  const [dataMsg, setDataMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  if (!show) return null

  const handleSave = async () => {
    setSaving(true)
    await saveSettings(form)
    setSaving(false)
  }

  const handleExportSession = async () => {
    if (!currentSessionId) { setDataMsg({ type: 'error', text: '请先选择一个会话' }); return }
    const result = await exportSession(currentSessionId)
    setDataMsg({ type: result.success ? 'success' : 'error', text: result.success ? `已导出到: ${result.message}` : result.message })
  }

  const handleExportMemory = async () => {
    const result = await exportMemory()
    setDataMsg({ type: result.success ? 'success' : 'error', text: result.success ? `已导出到: ${result.message}` : result.message })
  }

  const handleDeleteAll = async () => {
    const result = await deleteAllData()
    setDataMsg({ type: result.success ? 'success' : 'error', text: result.message })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={() => setShow(false)}>
      <div className="w-[520px] max-h-[85vh] overflow-y-auto rounded-xl border border-border bg-bg-elevated shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="text-[15px] font-semibold text-text-primary">设置</h2>
          <button onClick={() => setShow(false)} className="rounded-md p-1 text-text-tertiary hover:bg-bg-tertiary hover:text-text-primary">
            <X size={18} />
          </button>
        </div>

        <div className="flex flex-col gap-6 px-6 py-5">
          {/* API Config */}
          <div className="flex flex-col gap-3">
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-text-tertiary">模型配置</h3>

            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] text-text-secondary">API Key</label>
              <input type="password" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                placeholder="火山引擎方舟 API Key"
                className="rounded-lg border border-border bg-bg-primary px-3 py-2 text-[13px] text-text-primary outline-none focus:border-accent" />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] text-text-secondary">Base URL</label>
              <input type="text" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                className="rounded-lg border border-border bg-bg-primary px-3 py-2 text-[13px] text-text-primary outline-none focus:border-accent" />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] text-text-secondary">模型 ID</label>
              <input type="text" value={form.modelId} onChange={(e) => setForm({ ...form, modelId: e.target.value })}
                placeholder="例如: ep-xxxxx"
                className="rounded-lg border border-border bg-bg-primary px-3 py-2 text-[13px] text-text-primary outline-none focus:border-accent" />
            </div>

            {/* Test connection */}
            <div className="flex items-center gap-3 pt-1">
              <button onClick={() => testConnection(form)} disabled={testStatus === 'testing'}
                className="no-drag rounded-lg border border-border bg-bg-tertiary px-3 py-1.5 text-[12px] font-medium text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary disabled:opacity-50">
                {testStatus === 'testing' ? '测试中...' : '测试连接'}
              </button>
              {testStatus === 'success' && (
                <span className="flex items-center gap-1 text-[12px] text-success">
                  <CheckCircle2 size={14} /> 连接成功
                </span>
              )}
              {testStatus === 'error' && (
                <span className="flex items-center gap-1 text-[12px] text-danger">
                  <AlertCircle size={14} /> 连接失败
                </span>
              )}
            </div>
          </div>

          {/* Data Management */}
          <div className="flex flex-col gap-3 border-t border-border pt-5">
            <div className="flex items-center gap-2">
              <Database size={14} className="text-text-tertiary" />
              <h3 className="text-[12px] font-semibold uppercase tracking-wide text-text-tertiary">数据管理</h3>
            </div>

            <div className="flex flex-col gap-2">
              <button onClick={handleExportSession} disabled={!currentSessionId}
                className="no-drag flex items-center gap-2 rounded-lg border border-border bg-bg-primary px-3 py-2 text-[12px] font-medium text-text-secondary transition-colors hover:bg-bg-tertiary hover:text-text-primary disabled:opacity-40">
                <Download size={14} /> 导出当前会话
              </button>
              <button onClick={handleExportMemory}
                className="no-drag flex items-center gap-2 rounded-lg border border-border bg-bg-primary px-3 py-2 text-[12px] font-medium text-text-secondary transition-colors hover:bg-bg-tertiary hover:text-text-primary">
                <Download size={14} /> 导出全部记忆
              </button>
              <button onClick={handleDeleteAll}
                className="no-drag flex items-center gap-2 rounded-lg border border-danger/30 px-3 py-2 text-[12px] font-medium text-danger transition-colors hover:bg-danger/10">
                <Trash2 size={14} /> 删除全部本地数据
              </button>
            </div>

            {dataMsg && (
              <div className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12px] ${dataMsg.type === 'success' ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'}`}>
                {dataMsg.type === 'success' ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                {dataMsg.text}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-4">
          <button onClick={() => setShow(false)}
            className="rounded-lg px-4 py-2 text-[13px] font-medium text-text-secondary transition-colors hover:bg-bg-tertiary">
            取消
          </button>
          <button onClick={handleSave} disabled={saving}
            className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50">
            {saving && <Loader2 size={14} className="animate-spin" />}
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
