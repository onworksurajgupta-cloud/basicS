import { useState } from 'react'
import { PenLine, CheckCircle2, AlertCircle } from 'lucide-react'
import { saveMaterialLearningOutcome } from '../services/supabaseClient'
import { formatUploadDateTime } from '../services/performanceService'

interface MaterialLearningOutcomeBoxProps {
  materialId: string
  initialOutcome?: string | null
  updatedAt?: string | null
  canEdit: boolean
  onSaved: (materialId: string, outcome: string) => void
}

export function MaterialLearningOutcomeBox({
  materialId,
  initialOutcome,
  updatedAt,
  canEdit,
  onSaved,
}: MaterialLearningOutcomeBoxProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const currentValue = draft ?? initialOutcome ?? ''
  const isDirty = draft !== null && draft.trim() !== (initialOutcome ?? '').trim()

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canEdit) return
    setSaving(true)
    setStatusMsg(null)
    const { error } = await saveMaterialLearningOutcome(materialId, currentValue)
    setSaving(false)

    if (error) {
      setStatusMsg({ type: 'err', text: error })
      return
    }

    onSaved(materialId, currentValue.trim())
    setDraft(null)
    setStatusMsg({ type: 'ok', text: 'Learning outcome saved.' })
    setTimeout(() => setStatusMsg(null), 2500)
  }

  return (
    <div className="mt-3 rounded-lg border border-slate-200/80 dark:border-navy-light/40 bg-slate-50/70 dark:bg-navy-dark/50 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-bold text-navy dark:text-canvas inline-flex items-center gap-1.5">
          <PenLine className="w-3.5 h-3.5 text-gold" />
          <span>Learning Outcome</span>
        </span>
        {updatedAt && (
          <span className="text-[10px] text-slate-400">
            Saved {formatUploadDateTime(updatedAt)}
          </span>
        )}
      </div>

      {canEdit ? (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-2">
          <textarea
            rows={2}
            value={currentValue}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Write key takeaways or what you learned from this note..."
            className="w-full rounded-lg border border-slate-200 dark:border-navy-light bg-white dark:bg-navy px-2.5 py-1.5 text-xs text-navy dark:text-canvas placeholder-slate-400 focus:outline-none focus:border-teal"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {statusMsg ? (
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                  statusMsg.type === 'ok' ? 'text-teal' : 'text-rose-500'
                }`}
              >
                {statusMsg.type === 'ok' ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : (
                  <AlertCircle className="w-3 h-3" />
                )}
                {statusMsg.text}
              </span>
            ) : (
              <span className="text-[10px] text-slate-400">
                Tracked on your profile report
              </span>
            )}
            <button
              type="submit"
              disabled={saving || (!isDirty && Boolean(initialOutcome))}
              className="rounded-lg bg-teal px-3 py-1 text-[11px] font-bold text-white hover:bg-teal-dark disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving…' : initialOutcome ? 'Update Outcome' : 'Save Outcome'}
            </button>
          </div>
        </form>
      ) : (
        <p className="text-xs text-slate-500">
          {initialOutcome ? initialOutcome : 'Sign in as a student to write your learning outcome for this note.'}
        </p>
      )}
    </div>
  )
}
