import { useState } from 'react'
import { useStore } from '../store'
import type { Plan, PlanStep, PlanStepStatus } from '../types'
import {
  FilePlus, FileEdit, Trash2, Terminal, CheckCircle2,
  Loader2, Check, X, Play, Pencil, RotateCcw, Plus,
} from 'lucide-react'

const KIND_ICON: Record<PlanStep['kind'], typeof FilePlus> = {
  create: FilePlus,
  edit: FileEdit,
  delete: Trash2,
  command: Terminal,
  check: CheckCircle2,
}

function StatusDot({ status }: { status: PlanStepStatus }) {
  if (status === 'running') return <Loader2 size={14} className="animate-spin text-accent" />
  if (status === 'done') return <Check size={14} className="text-success" />
  if (status === 'failed') return <X size={14} className="text-danger" />
  return <span className="h-2.5 w-2.5 rounded-full bg-bg-tertiary" />
}

export default function PlanCard() {
  const activePlan = useStore((s) => s.activePlan)
  const approvePlan = useStore((s) => s.approvePlan)
  const rejectPlan = useStore((s) => s.rejectPlan)
  const [editing, setEditing] = useState(false)
  const [rejecting, setRejecting] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [draft, setDraft] = useState<Plan | null>(null)

  if (!activePlan) return null
  const { plan, phase, stepStatus } = activePlan
  const current = editing && draft ? draft : plan

  const startEdit = () => {
    setDraft(JSON.parse(JSON.stringify(plan)))
    setEditing(true)
  }
  const updateStep = (i: number, field: keyof PlanStep, val: string) => {
    if (!draft) return
    const steps = [...draft.steps]
    steps[i] = { ...steps[i], [field]: val }
    setDraft({ ...draft, steps })
  }
  const removeStep = (i: number) => {
    if (!draft) return
    setDraft({ ...draft, steps: draft.steps.filter((_, idx) => idx !== i) })
  }
  const addStep = () => {
    if (!draft) return
    setDraft({ ...draft, steps: [...draft.steps, { title: '新步骤', detail: '', kind: 'edit' }] })
  }

  return (
    <div className="mx-auto my-3 max-w-[800px] overflow-hidden rounded-xl border border-border bg-bg-secondary">
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-text-primary">
          <ListLabel phase={phase} />
        </div>
      </div>

      <div className="px-4 py-3">
        <p className="mb-3 text-[13px] leading-relaxed text-text-secondary">{current.summary}</p>

        <div className="space-y-2">
          {current.steps.map((step, i) => {
            const Icon = KIND_ICON[step.kind] ?? FileEdit
            return (
              <div key={i} className="flex gap-2.5 rounded-lg bg-bg-tertiary/40 px-3 py-2">
                <div className="mt-0.5 flex shrink-0 items-center gap-1.5">
                  {phase !== 'review' && <StatusDot status={stepStatus[i] ?? 'pending'} />}
                  <Icon size={14} className="text-text-tertiary" />
                </div>
                <div className="min-w-0 flex-1">
                  {editing ? (
                    <div className="space-y-1">
                      <input
                        value={step.title}
                        onChange={(e) => updateStep(i, 'title', e.target.value)}
                        className="w-full rounded border border-border bg-bg-primary px-2 py-1 text-[12px] text-text-primary outline-none focus:border-accent-dim"
                      />
                      <textarea
                        value={step.detail}
                        onChange={(e) => updateStep(i, 'detail', e.target.value)}
                        rows={2}
                        className="w-full resize-none rounded border border-border bg-bg-primary px-2 py-1 text-[11px] text-text-secondary outline-none focus:border-accent-dim"
                      />
                    </div>
                  ) : (
                    <>
                      <div className="text-[12px] font-medium text-text-primary">
                        {i + 1}. {step.title}
                      </div>
                      {step.detail && (
                        <div className="mt-0.5 text-[11px] leading-relaxed text-text-tertiary">{step.detail}</div>
                      )}
                    </>
                  )}
                </div>
                {editing && (
                  <button onClick={() => removeStep(i)} className="shrink-0 text-text-tertiary hover:text-danger" title="删除步骤">
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            )
          })}
        </div>

        {editing && (
          <button onClick={addStep} className="mt-2 flex items-center gap-1 text-[12px] text-accent hover:text-accent-hover">
            <Plus size={13} /> 添加步骤
          </button>
        )}

        {current.risks && !editing && (
          <div className="mt-3 rounded-lg bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-warning">
            <span className="font-medium">风险/假设：</span>
            {current.risks}
          </div>
        )}

        {rejecting && (
          <textarea
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="告诉我哪里需要改进…"
            rows={2}
            className="mt-3 w-full resize-none rounded-lg border border-border bg-bg-primary px-3 py-2 text-[12px] text-text-primary outline-none focus:border-accent-dim"
          />
        )}
      </div>

      {phase === 'review' && (
        <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-2.5">
          {rejecting ? (
            <>
              <button onClick={() => setRejecting(false)} className="rounded-lg px-3 py-1.5 text-[12px] text-text-secondary hover:text-text-primary">
                取消
              </button>
              <button
                onClick={() => { rejectPlan(feedback); setRejecting(false); setFeedback('') }}
                className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[12px] font-medium text-white hover:bg-accent-hover"
              >
                <RotateCcw size={13} /> 重新规划
              </button>
            </>
          ) : editing ? (
            <>
              <button onClick={() => setEditing(false)} className="rounded-lg px-3 py-1.5 text-[12px] text-text-secondary hover:text-text-primary">
                取消编辑
              </button>
              <button
                onClick={() => { if (draft) { approvePlan(draft); setEditing(false) } }}
                className="flex items-center gap-1.5 rounded-lg bg-success px-3 py-1.5 text-[12px] font-medium text-white hover:opacity-90"
              >
                <Play size={13} /> 批准并执行
              </button>
            </>
          ) : (
            <>
              <button onClick={() => setRejecting(true)} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] text-text-secondary hover:text-text-primary">
                <RotateCcw size={13} /> 重新规划
              </button>
              <button onClick={startEdit} className="flex items-center gap-1.5 rounded-lg bg-bg-tertiary px-3 py-1.5 text-[12px] font-medium text-text-primary hover:opacity-90">
                <Pencil size={13} /> 编辑
              </button>
              <button
                onClick={() => approvePlan(plan)}
                className="flex items-center gap-1.5 rounded-lg bg-success px-3 py-1.5 text-[12px] font-medium text-white hover:opacity-90"
              >
                <Play size={13} /> 批准执行
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function ListLabel({ phase }: { phase: 'review' | 'executing' | 'done' }) {
  if (phase === 'executing') return <><Loader2 size={14} className="animate-spin text-accent" /> 执行计划中…</>
  if (phase === 'done') return <><Check size={14} className="text-success" /> 计划已完成</>
  return <>执行计划</>
}
