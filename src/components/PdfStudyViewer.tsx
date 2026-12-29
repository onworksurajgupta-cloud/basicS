import { useCallback, useEffect, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist'
import { ZoomIn, ZoomOut, PenLine } from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import { supabase, saveMaterialLearningOutcome } from '../services/supabaseClient'

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()

type PdfStudyViewerProps = { materialId: string; title: string; fileUrl: string; onClose: () => void }
type StoredProgress = { open_count: number; total_seconds: number; progress_percent: number; learning_outcome?: string | null }

function PdfPage({
  document,
  pageNumber,
  zoom,
}: {
  document: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>
  pageNumber: number
  zoom: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [pageSize, setPageSize] = useState<{ width: number; height: number } | null>(null)

  useEffect(() => {
    let disposed = false
    let task: ReturnType<Awaited<ReturnType<typeof document.getPage>>['render']> | undefined
    const draw = async () => {
      const page = await document.getPage(pageNumber)
      if (disposed || !canvasRef.current) return

      const unscaled = page.getViewport({ scale: 1 })
      const horizontalPadding = window.innerWidth < 640 ? 32 : 96
      const targetWidth = Math.min(1040, Math.max(280, window.innerWidth - horizontalPadding))
      const cssScale = Math.min(3.5, Math.max(0.6, (targetWidth / unscaled.width) * zoom))
      const outputScale = Math.min(3, Math.max(1, window.devicePixelRatio || 1))

      const viewport = page.getViewport({ scale: cssScale })
      const canvas = canvasRef.current
      const context = canvas.getContext('2d')
      if (!context) return

      const cssWidth = Math.floor(viewport.width)
      const cssHeight = Math.floor(viewport.height)
      canvas.width = Math.floor(viewport.width * outputScale)
      canvas.height = Math.floor(viewport.height * outputScale)
      setPageSize({ width: cssWidth, height: cssHeight })

      context.setTransform(1, 0, 0, 1, 0, 0)
      task = page.render({
        canvas,
        canvasContext: context,
        viewport,
        transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
      })
      try {
        await task.promise
      } catch (error) {
        if (!disposed) console.error('PDF page render failed', error)
      }
    }
    void draw()
    return () => {
      disposed = true
      task?.cancel()
    }
  }, [document, pageNumber, zoom])

  return (
    <div data-pdf-page={pageNumber} className="mb-4 flex justify-center">
      <canvas
        ref={canvasRef}
        style={pageSize ? { width: `${pageSize.width}px`, height: `${pageSize.height}px` } : undefined}
        className="block shrink-0 bg-white shadow-md"
      />
    </div>
  )
}

const formatDuration = (seconds: number) => {
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60
  return minutes ? `${minutes}m ${remainingSeconds}s` : `${remainingSeconds}s`
}

export function PdfStudyViewer({ materialId, title, fileUrl, onClose }: PdfStudyViewerProps) {
  const { user, isAuthenticated, isAdminAccount } = useDashboard()
  const [pdfDocument, setPdfDocument] = useState<Awaited<ReturnType<typeof pdfjs.getDocument>['promise']> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<StoredProgress>({ open_count: 0, total_seconds: 0, progress_percent: 0, learning_outcome: null })
  const [sessionSeconds, setSessionSeconds] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [outcomeOpen, setOutcomeOpen] = useState(false)
  const [outcomeDraft, setOutcomeDraft] = useState('')
  const [outcomeSaving, setOutcomeSaving] = useState(false)
  const [outcomeStatus, setOutcomeStatus] = useState('')
  const progressRef = useRef(0)
  const pendingSecondsRef = useRef(0)
  const hasCountedOpenRef = useRef(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const documentRef = useRef<Awaited<ReturnType<typeof pdfjs.getDocument>['promise']> | null>(null)
  const loadingTaskRef = useRef<ReturnType<typeof pdfjs.getDocument> | null>(null)

  const record = useCallback(async (seconds: number, percent: number, opened = false) => {
    if (!supabase || !isAuthenticated) return
    const { error: saveError } = await supabase.rpc('record_material_reading', {
      p_material_id: materialId,
      p_add_seconds: seconds,
      p_progress_percent: percent,
      p_opened: opened,
    })
    if (saveError) setError(saveError.message)
  }, [isAuthenticated, materialId])

  useEffect(() => {
    let disposed = false
    const open = async () => {
      if (!isAuthenticated || !supabase) { setError('Sign in to view and track this PDF.'); setLoading(false); return }
      let url = fileUrl
      if (!/^https?:\/\//i.test(url)) {
        const { data, error: signedError } = await supabase.storage.from('study-materials').createSignedUrl(url, 60 * 60, { download: false })
        if (signedError || !data?.signedUrl) { setError(signedError?.message || 'Could not open this PDF.'); setLoading(false); return }
        url = data.signedUrl
      }
      let prior = await supabase.from('material_reading_progress').select('open_count,total_seconds,progress_percent,learning_outcome').eq('student_id', user.id).eq('material_id', materialId).maybeSingle()
      if (prior.error && prior.error.message.includes('learning_outcome')) {
        const fallbackPrior = await supabase.from('material_reading_progress').select('open_count,total_seconds,progress_percent').eq('student_id', user.id).eq('material_id', materialId).maybeSingle()
        prior = fallbackPrior as typeof prior
      }
      if (!disposed && prior.data) {
        const saved = prior.data as StoredProgress
        setProgress(saved); progressRef.current = saved.progress_percent
        setOutcomeDraft(saved.learning_outcome || '')
      }
      if (!hasCountedOpenRef.current) {
        hasCountedOpenRef.current = true
        await record(0, prior.data?.progress_percent || 0, true)
      }
      if (disposed) return
      try {
        const task = pdfjs.getDocument({ url })
        loadingTaskRef.current = task
        const loaded = await task.promise
        if (disposed) { await task.destroy(); return }
        documentRef.current = loaded
        setPdfDocument(loaded)
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Could not render this PDF.')
      } finally {
        if (!disposed) setLoading(false)
      }
    }
    void open()
    return () => { disposed = true; void loadingTaskRef.current?.destroy(); loadingTaskRef.current = null; documentRef.current = null }
  }, [fileUrl, isAuthenticated, materialId, record, user.id])

  const savePending = useCallback(async () => {
    const seconds = pendingSecondsRef.current
    pendingSecondsRef.current = 0
    if (seconds > 0 || progressRef.current > 0) await record(seconds, progressRef.current)
  }, [record])

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || !documentRef.current) return
      pendingSecondsRef.current += 1
      setSessionSeconds(value => value + 1)
      if (pendingSecondsRef.current >= 15) void savePending()
    }, 1000)
    const flushWhenHidden = () => { if (document.visibilityState === 'hidden') void savePending() }
    document.addEventListener('visibilitychange', flushWhenHidden)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', flushWhenHidden); void savePending() }
  }, [savePending])

  const updateProgress = () => {
    const container = scrollRef.current
    if (!container || container.scrollHeight <= container.clientHeight) return
    const value = Math.min(100, Math.max(progressRef.current, Math.round(((container.scrollTop + container.clientHeight) / container.scrollHeight) * 100)))
    progressRef.current = value
    setProgress(current => ({ ...current, progress_percent: value }))
  }

  const close = async () => {
    await savePending()
    await loadingTaskRef.current?.destroy()
    loadingTaskRef.current = null
    documentRef.current = null
    onClose()
  }

  const saveOutcome = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isAuthenticated || isAdminAccount) return
    setOutcomeSaving(true); setOutcomeStatus('')
    const { error: outcomeError } = await saveMaterialLearningOutcome(materialId, outcomeDraft)
    setOutcomeSaving(false)
    if (outcomeError) { setOutcomeStatus(outcomeError); return }
    setProgress(current => ({ ...current, learning_outcome: outcomeDraft.trim() || null }))
    setOutcomeStatus('Saved!')
    setTimeout(() => setOutcomeStatus(''), 2000)
  }

  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-2 sm:p-5" onClick={()=>void close()}><section role="dialog" aria-modal="true" aria-label={`PDF viewer: ${title}`} className="relative flex h-[96vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-slate-100" onClick={event=>event.stopPropagation()} onContextMenu={event=>event.preventDefault()}>
    <header className="z-10 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 sm:px-5"><div className="min-w-0"><h2 className="truncate text-sm font-bold text-navy">{title}</h2><p className="text-[10px] text-slate-500">Viewing time {formatDuration(progress.total_seconds + sessionSeconds)} · Opened {progress.open_count + 1} time(s) · Read {progress.progress_percent}% · Remaining {100-progress.progress_percent}%</p></div><div className="flex flex-wrap items-center gap-1.5">{!isAdminAccount && <button type="button" onClick={()=>setOutcomeOpen(v=>!v)} className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${outcomeOpen ? 'border-teal bg-teal/10 text-teal' : 'border-slate-200 text-navy hover:border-teal'}`}><PenLine className="h-3.5 w-3.5"/><span>Learning Outcome</span></button>}<div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5"><button type="button" aria-label="Zoom out" onClick={()=>setZoom(z=>Math.max(0.75,Number((z-0.25).toFixed(2))))} className="rounded p-1.5 text-navy hover:bg-white cursor-pointer"><ZoomOut className="h-3.5 w-3.5"/></button><button type="button" aria-label="Reset zoom" onClick={()=>setZoom(1)} className="px-2 text-xs font-bold text-navy cursor-pointer">{Math.round(zoom*100)}%</button><button type="button" aria-label="Zoom in" onClick={()=>setZoom(z=>Math.min(2.5,Number((z+0.25).toFixed(2))))} className="rounded p-1.5 text-navy hover:bg-white cursor-pointer"><ZoomIn className="h-3.5 w-3.5"/></button></div><button type="button" onClick={()=>void close()} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-navy cursor-pointer">Close</button></div></header>
    {outcomeOpen && !isAdminAccount && <form onSubmit={(e)=>void saveOutcome(e)} className="z-10 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs"><input type="text" value={outcomeDraft} onChange={e=>setOutcomeDraft(e.target.value)} placeholder="Write what you learned from this note..." className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-navy focus:outline-none focus:border-teal"/><div className="flex items-center gap-2">{outcomeStatus && <span className="text-[11px] font-bold text-teal">{outcomeStatus}</span>}<button type="submit" disabled={outcomeSaving} className="rounded-lg bg-teal px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-dark disabled:opacity-50 cursor-pointer">{outcomeSaving ? 'Saving…' : 'Save Outcome'}</button></div></form>}
    {error && <div role="status" className="z-10 bg-amber-50 p-2 text-xs text-amber-900">{error}</div>}
    {loading && <div className="absolute inset-0 grid place-items-center text-sm text-slate-500">Loading PDF…</div>}
    {pdfDocument && <div ref={scrollRef} onScroll={updateProgress} onContextMenu={event=>event.preventDefault()} className="relative min-h-0 flex-1 overflow-auto px-2 py-4 sm:px-8" style={{ userSelect: 'none' }}>
      {Array.from({ length: pdfDocument.numPages }, (_, index) => <PdfPage key={index+1} document={pdfDocument} pageNumber={index+1} zoom={zoom} />)}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-20 grid place-items-center overflow-hidden"><span className="-rotate-25 whitespace-nowrap rounded bg-white/20 px-3 py-1 text-xl font-bold tracking-widest text-slate-900/25 sm:text-4xl">basicS · {user.name} · {user.email}</span></div>
      <div className="sticky bottom-2 z-30 mx-auto h-1.5 max-w-2xl overflow-hidden rounded-full bg-slate-300/70"><div className="h-full bg-teal transition-all" style={{width:`${progress.progress_percent}%`}}/></div>
    </div>}
  </section></div>
}
