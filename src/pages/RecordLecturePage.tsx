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
  Link2,
} from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import { supabase } from '../services/supabaseClient'
import { BUTTON_STYLES } from '../theme/tokens'

const VIDEO_OR_AUDIO_EXT_RE = /\.(mp4|mov|m4v|webm|mkv|avi|mpeg|mpg|ogv|mp3|m4a|wav|ogg|aac)$/i

function formatTimer(totalSeconds: number): string {
  const m = String(Math.floor(totalSeconds / 60)).padStart(2, '0')
  const s = String(totalSeconds % 60).padStart(2, '0')
  return `${m}:${s}`
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function getFileExtension(blob: Blob): string {
  if (blob instanceof File && blob.name.includes('.')) {
    const ext = blob.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '')
    if (ext) return ext
  }
  const cleanMime = blob.type.split(';')[0].trim().toLowerCase()
  if (cleanMime === 'video/mp4' || cleanMime === 'audio/mp4') return 'mp4'
  if (cleanMime === 'video/quicktime') return 'mov'
  if (cleanMime === 'video/x-matroska') return 'mkv'
  if (cleanMime === 'audio/mpeg') return 'mp3'
  if (cleanMime === 'audio/wav') return 'wav'
  return 'webm'
}

export function RecordLecturePage() {
  const { isAuthenticated, role, authLoading, catalogCourses, refreshCatalog } = useDashboard()

  const [activeSource, setActiveSource] = useState<'camera' | 'screen'>('camera')
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [externalVideoUrl, setExternalVideoUrl] = useState('')
  const [showLinkInput, setShowLinkInput] = useState(false)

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

  const startRecording = async (mode: 'camera' | 'screen') => {
    setErrorMsg('')
    setPostedCourse(null)
    setActiveSource(mode)
    setExternalVideoUrl('')
    setShowLinkInput(false)

    if (!navigator.mediaDevices) {
      setErrorMsg('Camera or screen recording is not supported in this browser. Upload a video file or paste a video link instead.')
      return
    }

    try {
      let stream: MediaStream
      if (mode === 'screen') {
        if (typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
          setErrorMsg('Screen sharing is not supported in this browser/device. Use Camera recording or Upload Video File.')
          return
        }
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

      // Stop cleanly if the user clicks browser's native "Stop sharing" bar
      const primaryVideoTrack = stream.getVideoTracks()[0]
      if (primaryVideoTrack) {
        primaryVideoTrack.onended = () => {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop()
          }
        }
      }

      mediaRecorderRef.current = recorder
      setRecordedBlob(null)
      setSeconds(0)
      setRecording(true)
      recorder.start(1000)
    } catch (err) {
      stopStream()
      setRecording(false)
      setErrorMsg(
        err instanceof Error
          ? err.message
          : mode === 'screen'
            ? 'Screen sharing was cancelled or blocked by browser permissions.'
            : 'Could not start recording. Check camera/microphone permissions.',
      )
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
    const looksLikeMedia =
      file.type.startsWith('video/')
      || file.type.startsWith('audio/')
      || VIDEO_OR_AUDIO_EXT_RE.test(file.name)

    if (!looksLikeMedia) {
      setErrorMsg('Please choose a video or audio file (.mp4, .mov, .webm, .mkv, .mp3).')
      return
    }
    if (file.size > 500 * 1024 * 1024) {
      setErrorMsg('Video file must be under 500 MB (or paste a YouTube / Google Drive link instead).')
      return
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setErrorMsg('')
    setPostedCourse(null)
    setExternalVideoUrl('')
    setRecordedBlob(file)
    setPreviewUrl(URL.createObjectURL(file))
    if (!lectureTitle.trim()) {
      setLectureTitle(file.name.replace(/\.[^.]+$/, ''))
    }
  }

  const resetRecording = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setRecordedBlob(null)
    setPreviewUrl(null)
    setExternalVideoUrl('')
    setShowLinkInput(false)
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
    const cleanExternalUrl = externalVideoUrl.trim()
    if (!recordedBlob && !cleanExternalUrl) {
      setErrorMsg('Record a lecture, upload a video file, or paste a video link first.')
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

    let storedVideoValue = cleanExternalUrl
    let uploadedPath: string | null = null

    if (!storedVideoValue && recordedBlob) {
      const ext = getFileExtension(recordedBlob)
      // Strip ";codecs=..." parameters so Supabase Storage accepts the MIME type cleanly
      const cleanContentType = (recordedBlob.type || `video/${ext === 'mp4' ? 'mp4' : 'webm'}`).split(';')[0].trim()
      const filePath = `${course.id}/${crypto.randomUUID()}.${ext}`

      const { error: uploadErr } = await supabase.storage
        .from('recorded-lectures')
        .upload(filePath, recordedBlob, { contentType: cleanContentType, upsert: false })

      if (uploadErr) {
        setUploading(false)
        const msg = uploadErr.message || 'Upload failed.'
        if (msg.toLowerCase().includes('bucket') && msg.toLowerCase().includes('not found')) {
          setErrorMsg(
            'Upload blocked: the "recorded-lectures" storage bucket does not exist yet. Run supabase/migrations/20261213_live_and_recordings.sql in Supabase SQL Editor, or switch to Paste Video Link below.',
          )
        } else if (msg.toLowerCase().includes('exceeded') || msg.toLowerCase().includes('too large') || msg.includes('413')) {
          setErrorMsg(
            `Upload failed (${formatFileSize(recordedBlob.size)}): Supabase Free plan limits uploads to 50 MB per file. Compress the video or switch to Paste Video Link (YouTube / Google Drive).`,
          )
        } else {
          setErrorMsg(`Upload failed: ${msg}`)
        }
        return
      }
      uploadedPath = filePath
      storedVideoValue = filePath
    }

    // Ensure a unit exists for this course (reuse first unit or create "Recorded Lectures")
    let unitId = course.units[0]?.id
    let nextNumber = (course.units[0]?.lectures.length || 0) + 1

    if (!unitId) {
      const { data: existingUnits, error: unitQueryErr } = await supabase
        .from('units')
        .select('id')
        .eq('course_id', course.id)
        .order('sort_order', { ascending: true })
        .limit(1)

      if (unitQueryErr) {
        if (uploadedPath) await supabase.storage.from('recorded-lectures').remove([uploadedPath])
        setUploading(false)
        setErrorMsg(unitQueryErr.message)
        return
      }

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
          if (uploadedPath) await supabase.storage.from('recorded-lectures').remove([uploadedPath])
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
      video_url: storedVideoValue,
      notes_available: false,
      sort_order: nextNumber,
    })

    if (lecErr) {
      if (uploadedPath) await supabase.storage.from('recorded-lectures').remove([uploadedPath])
      setUploading(false)
      setErrorMsg(lecErr.message)
      return
    }

    await refreshCatalog()
    setUploading(false)
    setPostedCourse({ id: course.id, code: course.code, name: course.name })
    setLectureTitle('')
    setSelectedCourseId('')
    setExternalVideoUrl('')
    setShowLinkInput(false)
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setRecordedBlob(null)
    setPreviewUrl(null)
    setSeconds(0)
  }

  const readyToPost = Boolean(recordedBlob || (showLinkInput && externalVideoUrl.trim()))

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <header className="border-b border-slate-200 pb-4 dark:border-navy-light/40">
        <p className="text-xs font-bold uppercase tracking-widest text-gold">Courses &amp; Delivery</p>
        <h1 className="mt-1 text-2xl font-bold text-navy dark:text-canvas sm:text-3xl">
          Record or Upload Lecture
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Step 1: Record camera, share screen, or upload video. Step 2: Choose which course to post it in.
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

      {/* STEP 1: RECORD, SHARE SCREEN, UPLOAD FILE, OR PASTE LINK */}
      {!readyToPost && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-navy-light dark:bg-navy-card">
          <h2 className="text-sm font-bold text-navy dark:text-canvas">
            Step 1: Record Camera, Share Screen, or Upload Video
          </h2>

          <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-navy-dark flex items-center justify-center">
            <video ref={liveVideoRef} muted playsInline className="h-full w-full object-contain" />
            {!recording && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 text-slate-300">
                {activeSource === 'screen' ? (
                  <Monitor className="h-10 w-10 text-teal mb-2" />
                ) : (
                  <Video className="h-10 w-10 text-teal mb-2" />
                )}
                <p className="text-sm font-semibold">Choose Camera, Share Screen, or Upload Video below</p>
                <p className="text-xs text-slate-400 mt-1">After recording or picking a video, choose which course to post it in.</p>
              </div>
            )}
            {recording && (
              <div className="absolute top-3 left-3 inline-flex items-center gap-2 rounded-full bg-rose-600 px-3 py-1 text-xs font-bold text-white shadow">
                <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                REC {activeSource === 'screen' ? 'SCREEN' : 'CAM'} · {formatTimer(seconds)}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!recording ? (
              <>
                <button
                  type="button"
                  onClick={() => void startRecording('camera')}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700 cursor-pointer"
                >
                  <Video className="h-4 w-4" />
                  <span>Record Camera</span>
                </button>

                <button
                  type="button"
                  onClick={() => void startRecording('screen')}
                  className="inline-flex items-center gap-2 rounded-xl bg-teal px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-dark cursor-pointer"
                >
                  <Monitor className="h-4 w-4" />
                  <span>Share Screen &amp; Record</span>
                </button>

                <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-navy hover:border-teal dark:border-navy-light dark:text-canvas cursor-pointer">
                  <Upload className="h-4 w-4 text-teal" />
                  <span>Upload Video File</span>
                  <input
                    type="file"
                    accept="video/*,audio/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.mp3,.m4a,.wav"
                    onChange={e => {
                      const file = e.target.files?.[0] || null
                      e.target.value = ''
                      handleFilePick(file)
                    }}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowLinkInput(v => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:border-teal dark:border-navy-light dark:text-slate-300 cursor-pointer"
                >
                  <Link2 className="h-4 w-4 text-teal" />
                  <span>Paste Video Link</span>
                </button>
              </>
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
          </div>

          {showLinkInput && !recording && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3 dark:border-navy-light dark:bg-navy">
              <label className="block text-xs font-bold text-navy dark:text-canvas">
                External Video URL (YouTube, Google Drive, Loom, or direct MP4 link)
                <input
                  type="url"
                  placeholder="https://youtube.com/... or https://drive.google.com/..."
                  value={externalVideoUrl}
                  onChange={e => setExternalVideoUrl(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-navy focus:border-teal focus:outline-none dark:border-navy-light dark:bg-navy-card dark:text-canvas"
                />
              </label>
            </div>
          )}
        </section>
      )}

      {/* STEP 2: AFTER RECORDING / PICKING FILE / ENTERING LINK, ASK WHERE TO POST */}
      {readyToPost && (
        <form onSubmit={(e) => void handlePostLecture(e)} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-navy-light dark:bg-navy-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-navy dark:text-canvas">
                Step 2: Where should this lecture be posted?
              </h2>
              {recordedBlob && (
                <p className="text-xs text-slate-500 mt-0.5">
                  File size: {formatFileSize(recordedBlob.size)}
                  {recordedBlob.size > 50 * 1024 * 1024 && (
                    <span className="ml-2 text-amber-600 font-semibold">
                      (Over 50 MB: Supabase Free tier caps uploads at 50 MB — use Paste Video Link if upload is rejected)
                    </span>
                  )}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={resetRecording}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-navy cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Start Over
            </button>
          </div>

          {previewUrl && (
            <video controls src={previewUrl} className="aspect-video w-full rounded-xl bg-black" />
          )}

          {catalogCourses.length === 0 ? (
            <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 p-4 text-center space-y-2">
              <p className="text-xs font-semibold text-amber-900">
                No courses exist yet. Create a course first, then post this lecture into it.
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

              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Or Paste External Video Link instead of uploading file (optional)
                <input
                  type="url"
                  placeholder="https://youtube.com/... or https://drive.google.com/..."
                  value={externalVideoUrl}
                  onChange={e => setExternalVideoUrl(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-navy focus:border-teal focus:outline-none dark:border-navy-light dark:bg-navy dark:text-canvas"
                />
              </label>

              <button
                type="submit"
                disabled={uploading}
                className={`${BUTTON_STYLES.primary} px-5 py-2.5 text-xs font-bold disabled:opacity-50`}
              >
                {uploading ? 'Uploading & Posting…' : externalVideoUrl.trim() ? 'Post Video Link to Course' : 'Upload & Post to Course'}
              </button>
            </div>
          )}
        </form>
      )}
    </main>
  )
}
