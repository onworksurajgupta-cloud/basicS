import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  Video,
  Monitor,
  Square,
  Upload,
  CheckCircle2,
  RotateCcw,
  Plus,
} from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import { supabase } from '../services/supabaseClient'
import { BUTTON_STYLES } from '../theme/tokens'

function formatTimer(totalSeconds: number): string {
  const m = String(Math.floor(totalSeconds / 60)).padStart(2, '0')
  const s = String(totalSeconds % 60).padStart(2, '0')
  return `${m}:${s}`
}

export function RecordLecturePage() {
  const { isAuthenticated, role, authLoading, catalogCourses, refreshCatalog } = useDashboard()

  const [sourceMode, setSourceMode] = useState<'camera' | 'screen'>('camera')
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)

  const [selectedCourseId, setSelectedCourseId] = useState('')
  const [lectureTitle, setLectureTitle] = useState('')
  const [uploading, setUploading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [postedCourse, setPostedCourse] = useState<{ id: string; code: string; name: string } | null>(null)

  const liveVideoRef = useRef<HTMLVideoElement>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop())
      streamRef.current = null
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null
    }
  }

  useEffect(() => {
    if (!recording) return
    const timer = window.setInterval(() => setSeconds(s => s + 1), 1000)
    return () => window.clearInterval(timer)
  }, [recording])

  useEffect(() => {
    return () => {
      stopStream()
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  if (authLoading) return <div className="p-8 text-slate-500">Loading…</div>
  if (!isAuthenticated || role !== 'admin') {
    return (
      <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-navy-light dark:bg-navy-card">
        <h1 className="text-xl font-bold text-navy dark:text-canvas">Admin access required</h1>
        <p className="mt-2 text-sm text-slate-500">Sign in as administrator to record and post lectures.</p>
        <Link className="mt-4 inline-block rounded-lg bg-teal px-4 py-2 text-sm font-bold text-white" to="/admin/login">
          Admin sign in
        </Link>
      </section>
    )
  }

  const startRecording = async () => {
    setErrorMsg('')
    setPostedCourse(null)
    if (!navigator.mediaDevices) {
      setErrorMsg('Camera/screen recording is not supported in this browser. You can upload a video file below instead.')
      return
    }

    try {
      let stream: MediaStream
      if (sourceMode === 'screen') {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
        try {
          const micStream = await navigator.mediaDevices.getUserMedia({ audio: true })
          stream = new MediaStream([
            ...displayStream.getVideoTracks(),
            ...displayStream.getAudioTracks(),
            ...micStream.getAudioTracks(),
          ])
        } catch {
          stream = displayStream
        }
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
      }

      streamRef.current = stream
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream
        void liveVideoRef.current.play()
      }

      const preferredTypes = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4']
      const mimeType = preferredTypes.find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || ''
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)

      chunksRef.current = []
      recorder.ondataavailable = event => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' })
        if (previewUrl) URL.revokeObjectURL(previewUrl)
        setRecordedBlob(blob)
        setPreviewUrl(URL.createObjectURL(blob))
        setRecording(false)
        stopStream()
      }

      mediaRecorderRef.current = recorder
      setRecordedBlob(null)
      setSeconds(0)
      setRecording(true)
      recorder.start(1000)
    } catch (err) {
      stopStream()
      setRecording(false)
      setErrorMsg(err instanceof Error ? err.message : 'Could not start recording. Check camera/microphone permissions.')
    }
  }

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    } else {
      stopStream()
      setRecording(false)
    }
  }

  const handleFilePick = (file: File | null) => {
    if (!file) return
    if (!file.type.startsWith('video/') && !file.type.startsWith('audio/')) {
      setErrorMsg('Please choose a video or audio file (.webm, .mp4, .mov).')
      return
    }
    if (file.size > 200 * 1024 * 1024) {
      setErrorMsg('Video file must be smaller than 200 MB.')
      return
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setErrorMsg('')
    setPostedCourse(null)
    setRecordedBlob(file)
    setPreviewUrl(URL.createObjectURL(file))
  }

  const resetRecording = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setRecordedBlob(null)
    setPreviewUrl(null)
    setSeconds(0)
    setLectureTitle('')
    setSelectedCourseId('')
    setPostedCourse(null)
    setErrorMsg('')
  }

  const handlePostLecture = async (e: FormEvent) => {
    e.preventDefault()
    if (!supabase) {
      setErrorMsg('Connect Supabase before posting a recorded lecture.')
      return
    }
    if (!recordedBlob) {
      setErrorMsg('Record a lecture or choose a video file first.')
      return
    }
    if (!selectedCourseId || !lectureTitle.trim()) {
      setErrorMsg('Select which course to post into and enter a lecture title.')
      return
    }

    const course = catalogCourses.find(c => c.id === selectedCourseId)
    if (!course) {
      setErrorMsg('Selected course was not found.')
      return
    }

    setUploading(true)
    setErrorMsg('')

    const ext = recordedBlob.type.includes('mp4') ? 'mp4' : 'webm'
    const filePath = `${course.id}/${crypto.randomUUID()}.${ext}`
    const { error: uploadErr } = await supabase.storage
      .from('recorded-lectures')
      .upload(filePath, recordedBlob, { contentType: recordedBlob.type || 'video/webm' })

    if (uploadErr) {
      setUploading(false)
      setErrorMsg(uploadErr.message)
      return
    }

    // Ensure a unit exists for this course (reuse first unit or create "Recorded Lectures")
    let unitId = course.units[0]?.id
    let nextNumber = (course.units[0]?.lectures.length || 0) + 1

    if (!unitId) {
      const { data: existingUnits } = await supabase
        .from('units')
        .select('id')
        .eq('course_id', course.id)
        .order('sort_order', { ascending: true })
        .limit(1)

      if (existingUnits && existingUnits.length > 0) {
        unitId = existingUnits[0].id as string
      } else {
        const newUnitId = `${course.id}-recordings`
        const { error: unitErr } = await supabase.from('units').insert({
          id: newUnitId,
          course_id: course.id,
          unit_number: 1,
          title: 'Recorded Lectures',
          description: 'Recorded lessons posted by instructor',
          sort_order: 1,
        })
        if (unitErr) {
          await supabase.storage.from('recorded-lectures').remove([filePath])
          setUploading(false)
          setErrorMsg(unitErr.message)
          return
        }
        unitId = newUnitId
        nextNumber = 1
      }
    }

    const durationText = seconds > 0 ? formatTimer(seconds) : 'Recorded'
    const { error: lecErr } = await supabase.from('lectures').insert({
      id: `lec-${crypto.randomUUID()}`,
      unit_id: unitId,
      course_id: course.id,
      lecture_number: nextNumber,
      title: lectureTitle.trim(),
      duration: durationText,
      video_url: filePath,
      notes_available: false,
      sort_order: nextNumber,
    })

    if (lecErr) {
      await supabase.storage.from('recorded-lectures').remove([filePath])
      setUploading(false)
      setErrorMsg(lecErr.message)
      return
    }

    await refreshCatalog()
    setUploading(false)
    setPostedCourse({ id: course.id, code: course.code, name: course.name })
    setLectureTitle('')
    setSelectedCourseId('')
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setRecordedBlob(null)
    setPreviewUrl(null)
    setSeconds(0)
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <header className="border-b border-slate-200 pb-4 dark:border-navy-light/40">
        <p className="text-xs font-bold uppercase tracking-widest text-gold">Courses &amp; Delivery</p>
        <h1 className="mt-1 text-2xl font-bold text-navy dark:text-canvas sm:text-3xl">
          Record a Lecture
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Step 1: Record your camera or screen (or upload a video). Step 2: Choose which course to post it in.
        </p>
      </header>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {postedCourse && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal/30 bg-teal/10 p-4 text-sm text-navy dark:text-canvas">
          <span className="inline-flex items-center gap-2 font-semibold">
            <CheckCircle2 className="h-4 w-4 text-teal shrink-0" />
            Lecture posted to {postedCourse.code} · {postedCourse.name}!
          </span>
          <div className="flex gap-2 text-xs font-bold">
            <Link to={`/courses/${postedCourse.id}`} className="rounded-lg bg-teal px-3 py-1.5 text-white hover:bg-teal-dark">
              Open Course
            </Link>
            <Link to="/online-class" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-navy">
              View in History
            </Link>
          </div>
        </div>
      )}

      {/* STEP 1: RECORD OR UPLOAD VIDEO */}
      {!recordedBlob && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-navy-light dark:bg-navy-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-navy dark:text-canvas">Step 1: Record Lecture</h2>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-navy-light dark:bg-navy">
              <button
                type="button"
                disabled={recording}
                onClick={() => setSourceMode('camera')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  sourceMode === 'camera' ? 'bg-teal text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Video className="h-3.5 w-3.5" /> Camera + Mic
              </button>
              <button
                type="button"
                disabled={recording}
                onClick={() => setSourceMode('screen')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  sourceMode === 'screen' ? 'bg-teal text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" /> Screen + Mic
              </button>
            </div>
          </div>

          <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-navy-dark flex items-center justify-center">
            <video ref={liveVideoRef} muted playsInline className="h-full w-full object-contain" />
            {!recording && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 text-slate-300">
                <Video className="h-10 w-10 text-teal mb-2" />
                <p className="text-sm font-semibold">Ready to record ({sourceMode === 'camera' ? 'Camera + Mic' : 'Screen + Mic'})</p>
                <p className="text-xs text-slate-400 mt-1">Click Start Recording below when ready.</p>
              </div>
            )}
            {recording && (
              <div className="absolute top-3 left-3 inline-flex items-center gap-2 rounded-full bg-rose-600 px-3 py-1 text-xs font-bold text-white shadow">
                <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                REC {formatTimer(seconds)}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {!recording ? (
              <button
                type="button"
                onClick={() => void startRecording()}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-rose-700 cursor-pointer"
              >
                <Video className="h-4 w-4" />
                <span>Start Recording</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-2 rounded-xl bg-navy px-5 py-2.5 text-sm font-bold text-white hover:bg-navy-light cursor-pointer"
              >
                <Square className="h-4 w-4 text-rose-400" />
                <span>Stop Recording ({formatTimer(seconds)})</span>
              </button>
            )}

            <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-navy hover:border-teal dark:border-navy-light dark:text-canvas cursor-pointer">
              <Upload className="h-3.5 w-3.5 text-teal" />
              <span>Or Upload Video File</span>
              <input
                type="file"
                accept="video/*,audio/*"
                disabled={recording}
                onChange={e => handleFilePick(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
          </div>
        </section>
      )}

      {/* STEP 2: AFTER RECORDING, ASK WHERE TO POST (WHICH COURSE) */}
      {recordedBlob && previewUrl && (
        <form onSubmit={(e) => void handlePostLecture(e)} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-navy-light dark:bg-navy-card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-navy dark:text-canvas">
              Step 2: Where should this lecture be posted?
            </h2>
            <button
              type="button"
              onClick={resetRecording}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-navy cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Re-record
            </button>
          </div>

          <video controls src={previewUrl} className="aspect-video w-full rounded-xl bg-black" />

          {catalogCourses.length === 0 ? (
            <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 p-4 text-center space-y-2">
              <p className="text-xs font-semibold text-amber-900">
                No courses exist yet. Create a course first, then post this recording into it.
              </p>
              <Link to="/admin?tab=courses" className={`${BUTTON_STYLES.primary} px-4 py-2 text-xs gap-1.5`}>
                <Plus className="h-3.5 w-3.5" /> Add a Course
              </Link>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-teal/25 bg-teal/5 p-4">
              <label className="block text-xs font-bold text-navy dark:text-canvas">
                Select Course to Post In *
                <select
                  required
                  value={selectedCourseId}
                  onChange={e => setSelectedCourseId(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-navy focus:border-teal focus:outline-none dark:border-navy-light dark:bg-navy dark:text-canvas"
                >
                  <option value="">Choose which course…</option>
                  {catalogCourses.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-bold text-navy dark:text-canvas">
                Lecture Title *
                <input
                  type="text"
                  required
                  placeholder="e.g. Lecture 1: Stress Transformation"
                  value={lectureTitle}
                  onChange={e => setLectureTitle(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-navy focus:border-teal focus:outline-none dark:border-navy-light dark:bg-navy dark:text-canvas"
                />
              </label>

              <button
                type="submit"
                disabled={uploading}
                className={`${BUTTON_STYLES.primary} px-5 py-2.5 text-xs font-bold disabled:opacity-50`}
              >
                {uploading ? 'Uploading & Posting…' : 'Post Recording to Course'}
              </button>
            </div>
          )}
        </form>
      )}
    </main>
  )
}
