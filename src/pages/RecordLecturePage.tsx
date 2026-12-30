import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  Video,
  VideoOff,
  Monitor,
  MonitorOff,
  RefreshCw,
  PictureInPicture2,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Pause,
  Play,
  Square,
  Upload,
  CheckCircle2,
  RotateCcw,
  Plus,
  Link2,
  Download,
  FlipHorizontal2,
  Circle,
  RectangleHorizontal,
} from 'lucide-react'
import { useDashboard } from '../context/DashboardContext'
import { supabase } from '../services/supabaseClient'
import { BUTTON_STYLES } from '../theme/tokens'

const VIDEO_OR_AUDIO_EXT_RE = /\.(mp4|mov|m4v|webm|mkv|avi|mpeg|mpg|ogv|mp3|m4a|wav|ogg|aac)$/i

type CaptureMode = 'screen_cam' | 'screen_only' | 'camera_only'
type CamShape = 'circle' | 'rounded'
type CamSize = 'sm' | 'md' | 'lg'
type QualityPreset = '720p' | '1080p'

interface DocumentPictureInPictureApi {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPictureApi
  }
}

const CAM_SIZE_RATIO: Record<CamSize, number> = {
  sm: 0.15,
  md: 0.21,
  lg: 0.28,
}

const QUALITY_CONFIG: Record<QualityPreset, { width: number; height: number; bitrate: number }> = {
  '720p': { width: 1280, height: 720, bitrate: 2_200_000 },
  '1080p': { width: 1920, height: 1080, bitrate: 4_000_000 },
}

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

  // Studio / Capture state
  const [captureMode, setCaptureMode] = useState<CaptureMode>('screen_cam')
  const [quality, setQuality] = useState<QualityPreset>('720p')
  const [studioReady, setStudioReady] = useState(false)
  const [hasScreen, setHasScreen] = useState(false)
  const [camEnabled, setCamEnabled] = useState(true)
  const [micMuted, setMicMuted] = useState(false)
  const [sysMuted, setSysMuted] = useState(false)
  const [hasSystemAudio, setHasSystemAudio] = useState(false)
  const [micLevel, setMicLevel] = useState(0)
  const [floatingPipOpen, setFloatingPipOpen] = useState(false)

  // Adjustable Facecam PiP controls
  const [camShape, setCamShape] = useState<CamShape>('circle')
  const [camSize, setCamSize] = useState<CamSize>('md')
  const [mirrorCam, setMirrorCam] = useState(true)
  const [camPos, setCamPos] = useState<{ x: number; y: number }>({ x: 0.86, y: 0.78 })
  const [draggingCam, setDraggingCam] = useState(false)

  // Recording / Pause / Preview state
  const [recording, setRecording] = useState(false)
  const [paused, setPaused] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewPlaying, setPreviewPlaying] = useState(false)
  const [previewMuted, setPreviewMuted] = useState(false)

  // External link / Posting state
  const [externalVideoUrl, setExternalVideoUrl] = useState('')
  const [showLinkInput, setShowLinkInput] = useState(false)
  const [selectedCourseId, setSelectedCourseId] = useState('')
  const [lectureTitle, setLectureTitle] = useState('')
  const [uploading, setUploading] = useState(false)
  const [statusNote, setStatusNote] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [postedCourse, setPostedCourse] = useState<{ id: string; code: string; name: string } | null>(null)

  // Media & Canvas Refs
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const screenVideoRef = useRef<HTMLVideoElement>(null)
  const camVideoRef = useRef<HTMLVideoElement>(null)
  const pipFallbackVideoRef = useRef<HTMLVideoElement>(null)
  const previewVideoRef = useRef<HTMLVideoElement>(null)

  const screenStreamRef = useRef<MediaStream | null>(null)
  const camStreamRef = useRef<MediaStream | null>(null)
  const micStreamRef = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null)
  const micGainRef = useRef<GainNode | null>(null)
  const sysGainRef = useRef<GainNode | null>(null)
  const sysSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)

  const drawTimerRef = useRef<number | null>(null)
  const drawWorkerRef = useRef<Worker | null>(null)
  const meterTimerRef = useRef<number | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const docPipWindowRef = useRef<Window | null>(null)

  // Latest render refs so interval draw loop never reads stale closure values
  const renderStateRef = useRef({
    captureMode,
    camEnabled,
    camShape,
    camSize,
    mirrorCam,
    camPos,
    hasScreen,
  })
  useEffect(() => {
    renderStateRef.current = {
      captureMode,
      camEnabled,
      camShape,
      camSize,
      mirrorCam,
      camPos,
      hasScreen,
    }
  }, [captureMode, camEnabled, camShape, camSize, mirrorCam, camPos, hasScreen])

  const closeFloatingPip = useCallback(() => {
    if (docPipWindowRef.current) {
      docPipWindowRef.current.close()
      docPipWindowRef.current = null
    }
    if (document.pictureInPictureElement) {
      void document.exitPictureInPicture().catch(() => undefined)
    }
    if (pipFallbackVideoRef.current) {
      pipFallbackVideoRef.current.srcObject = null
    }
    setFloatingPipOpen(false)
  }, [])

  const stopDrawLoop = useCallback(() => {
    if (drawWorkerRef.current) {
      drawWorkerRef.current.terminate()
      drawWorkerRef.current = null
    }
    if (drawTimerRef.current !== null) {
      window.clearInterval(drawTimerRef.current)
      drawTimerRef.current = null
    }
  }, [])

  const stopScreenTracksOnly = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach(t => {
        t.onended = null
        t.stop()
      })
      screenStreamRef.current = null
    }
    if (sysSourceNodeRef.current) {
      sysSourceNodeRef.current.disconnect()
      sysSourceNodeRef.current = null
    }
    if (screenVideoRef.current) screenVideoRef.current.srcObject = null
    setHasScreen(false)
    setHasSystemAudio(false)
  }, [])

  const cleanupStreams = useCallback(() => {
    closeFloatingPip()
    stopDrawLoop()
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current)
      meterTimerRef.current = null
    }
    stopScreenTracksOnly()
    camStreamRef.current?.getTracks().forEach(t => t.stop())
    camStreamRef.current = null
    micStreamRef.current?.getTracks().forEach(t => t.stop())
    micStreamRef.current = null
    if (camVideoRef.current) camVideoRef.current.srcObject = null
    if (audioCtxRef.current) {
      void audioCtxRef.current.close()
      audioCtxRef.current = null
    }
    audioDestRef.current = null
    micGainRef.current = null
    sysGainRef.current = null
    analyserRef.current = null
    setStudioReady(false)
    setMicLevel(0)
  }, [closeFloatingPip, stopDrawLoop, stopScreenTracksOnly])

  useEffect(() => {
    if (!recording || paused) return
    const timer = window.setInterval(() => setSeconds(s => s + 1), 1000)
    return () => window.clearInterval(timer)
  }, [recording, paused])

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop()
      }
      cleanupStreams()
    }
  }, [cleanupStreams])

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  // Composite Screen + Adjustable Facecam + Top-Right basicS. Watermark onto Canvas
  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const { width: W, height: H } = canvas
    const cfg = renderStateRef.current
    const screenVid = screenVideoRef.current
    const camVid = camVideoRef.current

    ctx.fillStyle = '#0f172a'
    ctx.fillRect(0, 0, W, H)

    const screenReady =
      cfg.captureMode !== 'camera_only'
      && cfg.hasScreen
      && screenVid
      && screenVid.readyState >= 2
      && screenVid.videoWidth > 0

    const camReady =
      cfg.camEnabled
      && cfg.captureMode !== 'screen_only'
      && camVid
      && camVid.readyState >= 2
      && camVid.videoWidth > 0

    // 1. Background layer (Shared Screen or Full-frame Camera)
    if (screenReady) {
      const scale = Math.min(W / screenVid.videoWidth, H / screenVid.videoHeight)
      const dw = screenVid.videoWidth * scale
      const dh = screenVid.videoHeight * scale
      ctx.drawImage(screenVid, (W - dw) / 2, (H - dh) / 2, dw, dh)
    } else if (cfg.captureMode === 'camera_only' && camReady) {
      const scale = Math.max(W / camVid.videoWidth, H / camVid.videoHeight)
      const dw = camVid.videoWidth * scale
      const dh = camVid.videoHeight * scale
      ctx.save()
      if (cfg.mirrorCam) {
        ctx.translate(W, 0)
        ctx.scale(-1, 1)
      }
      ctx.drawImage(camVid, (W - dw) / 2, (H - dh) / 2, dw, dh)
      ctx.restore()
    } else {
      ctx.fillStyle = '#94a3b8'
      ctx.font = '600 22px system-ui, -apple-system, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('Preparing video feed…', W / 2, H / 2)
    }

    // 2. Adjustable Instructor Facecam PiP overlay (when sharing screen)
    if (cfg.captureMode === 'screen_cam' && camReady) {
      const pipW = Math.round(W * CAM_SIZE_RATIO[cfg.camSize])
      const pipH = cfg.camShape === 'circle' ? pipW : Math.round(pipW * 0.62)
      const cx = Math.min(Math.max(cfg.camPos.x * W, pipW / 2 + 12), W - pipW / 2 - 12)
      const cy = Math.min(Math.max(cfg.camPos.y * H, pipH / 2 + 12), H - pipH / 2 - 12)
      const x = cx - pipW / 2
      const y = cy - pipH / 2

      ctx.save()
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
      ctx.shadowBlur = 18
      ctx.shadowOffsetY = 6

      ctx.beginPath()
      if (cfg.camShape === 'circle') {
        ctx.arc(cx, cy, pipW / 2, 0, Math.PI * 2)
      } else {
        ctx.roundRect(x, y, pipW, pipH, 16)
      }
      ctx.fillStyle = '#0f172a'
      ctx.fill()
      ctx.clip()

      const scale = Math.max(pipW / camVid.videoWidth, pipH / camVid.videoHeight)
      const dw = camVid.videoWidth * scale
      const dh = camVid.videoHeight * scale

      ctx.save()
      ctx.translate(cx, cy)
      if (cfg.mirrorCam) ctx.scale(-1, 1)
      ctx.drawImage(camVid, -dw / 2, -dh / 2, dw, dh)
      ctx.restore()
      ctx.restore()

      ctx.save()
      ctx.beginPath()
      if (cfg.camShape === 'circle') {
        ctx.arc(cx, cy, pipW / 2, 0, Math.PI * 2)
      } else {
        ctx.roundRect(x, y, pipW, pipH, 16)
      }
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)'
      ctx.stroke()
      ctx.restore()
    }

    // 3. Top-Right Corner Watermark ("basicS.") burned onto recorded frames
    ctx.save()
    const wmMargin = Math.round(W * 0.018)
    const badgeH = Math.round(W * 0.032)
    const badgeW = Math.round(W * 0.112)
    const bx = W - badgeW - wmMargin
    const by = wmMargin

    ctx.beginPath()
    ctx.roundRect(bx, by, badgeW, badgeH, 10)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)'
    ctx.fill()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = 'rgba(20, 184, 166, 0.65)'
    ctx.stroke()

    const dotR = Math.max(4, Math.round(badgeH * 0.14))
    ctx.beginPath()
    ctx.arc(bx + badgeH * 0.42, by + badgeH / 2, dotR, 0, Math.PI * 2)
    ctx.fillStyle = '#14b8a6'
    ctx.fill()

    ctx.fillStyle = '#ffffff'
    ctx.font = `700 ${Math.round(badgeH * 0.52)}px system-ui, -apple-system, sans-serif`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText('basicS.', bx + badgeH * 0.72, by + badgeH / 2 + 1)
    ctx.restore()
  }, [])

  // Web Worker timer avoids heavy browser throttling when user switches to another window
  const startDrawLoop = useCallback(() => {
    stopDrawLoop()
    drawFrame()
    try {
      const workerCode = 'setInterval(() => postMessage(1), 33);'
      const blob = new Blob([workerCode], { type: 'application/javascript' })
      const workerUrl = URL.createObjectURL(blob)
      const worker = new Worker(workerUrl)
      URL.revokeObjectURL(workerUrl)
      worker.onmessage = () => drawFrame()
      drawWorkerRef.current = worker
    } catch {
      drawTimerRef.current = window.setInterval(drawFrame, 1000 / 30)
    }
  }, [drawFrame, stopDrawLoop])

  // Attach native "Stop sharing" behavior cleanly: fall back to camera instead of killing active lecture
  const bindScreenEndedHandler = useCallback((screenStream: MediaStream) => {
    const screenTrack = screenStream.getVideoTracks()[0]
    if (!screenTrack) return
    screenTrack.onended = () => {
      stopScreenTracksOnly()
      if (renderStateRef.current.camEnabled) {
        setCaptureMode('camera_only')
        setStatusNote('Screen sharing stopped — switched smoothly to Camera Only. Click Share Screen anytime to share another window.')
      } else if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop()
      } else {
        cleanupStreams()
      }
    }
  }, [cleanupStreams, stopScreenTracksOnly])

  // Mid-recording / Live Switch Screen (keeps active MediaRecorder running continuously!)
  const switchOrStartScreen = async () => {
    setErrorMsg('')
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      setErrorMsg('Screen sharing is not supported in this browser.')
      return
    }
    const preset = QUALITY_CONFIG[quality]
    try {
      const newScreenStream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: preset.width }, height: { ideal: preset.height }, frameRate: { ideal: 30 } },
        audio: true,
      })

      // Replace previous screen only AFTER user confirms new screen picker
      stopScreenTracksOnly()
      screenStreamRef.current = newScreenStream
      setHasScreen(true)
      setHasSystemAudio(newScreenStream.getAudioTracks().length > 0)

      if (screenVideoRef.current) {
        screenVideoRef.current.srcObject = newScreenStream
        await screenVideoRef.current.play().catch(() => undefined)
      }

      if (audioCtxRef.current && sysGainRef.current && newScreenStream.getAudioTracks().length > 0) {
        const sysSrc = audioCtxRef.current.createMediaStreamSource(newScreenStream)
        sysSrc.connect(sysGainRef.current)
        sysSourceNodeRef.current = sysSrc
      }

      bindScreenEndedHandler(newScreenStream)
      setCaptureMode(camEnabled ? 'screen_cam' : 'screen_only')
      setStatusNote('Switched shared screen seamlessly without stopping recording.')
    } catch {
      // User cancelled picker — leave existing recording/stream untouched
    }
  }

  // Stop screen sharing mid-recording and show full-screen Camera Only
  const switchToCameraOnly = async () => {
    setErrorMsg('')
    stopScreenTracksOnly()
    if (!camEnabled) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false,
        })
        camStreamRef.current = stream
        if (camVideoRef.current) {
          camVideoRef.current.srcObject = stream
          await camVideoRef.current.play().catch(() => undefined)
        }
        setCamEnabled(true)
      } catch {
        setErrorMsg('Camera permission denied or no camera available.')
        return
      }
    }
    setCaptureMode('camera_only')
    setStatusNote('Screen sharing stopped — showing full Camera view. Click Switch / Share Screen anytime.')
  }

  // Start Studio Feeds (Screen, Camera, Mixed AudioContext Mic + System Sound)
  const initializeStudio = async (mode: CaptureMode) => {
    setErrorMsg('')
    setStatusNote('')
    setPostedCourse(null)
    setExternalVideoUrl('')
    setShowLinkInput(false)
    cleanupStreams()

    if (!navigator.mediaDevices) {
      setErrorMsg('Camera/screen recording is not supported in this browser. Upload a video file or paste a video link instead.')
      return
    }

    setCaptureMode(mode)
    const preset = QUALITY_CONFIG[quality]
    if (canvasRef.current) {
      canvasRef.current.width = preset.width
      canvasRef.current.height = preset.height
    }

    let screenStream: MediaStream | null = null
    let camStream: MediaStream | null = null
    let micStream: MediaStream | null = null
    const notices: string[] = []

    try {
      if (mode !== 'camera_only') {
        if (typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
          setErrorMsg('Screen sharing is not supported on this device/browser.')
          return
        }
        screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: { width: { ideal: preset.width }, height: { ideal: preset.height }, frameRate: { ideal: 30 } },
          audio: true,
        })
        screenStreamRef.current = screenStream
        setHasScreen(true)
        setHasSystemAudio(screenStream.getAudioTracks().length > 0)
        if (screenVideoRef.current) {
          screenVideoRef.current.srcObject = screenStream
          await screenVideoRef.current.play().catch(() => undefined)
        }
      }

      if (mode !== 'screen_only') {
        try {
          camStream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
            audio: false,
          })
          camStreamRef.current = camStream
          setCamEnabled(true)
          if (camVideoRef.current) {
            camVideoRef.current.srcObject = camStream
            await camVideoRef.current.play().catch(() => undefined)
          }
        } catch {
          setCamEnabled(false)
          if (mode === 'camera_only') {
            throw new Error('Camera permission denied or no camera detected.')
          }
          notices.push('Camera not available — recording screen without facecam.')
        }
      } else {
        setCamEnabled(false)
      }

      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        })
        micStreamRef.current = micStream
      } catch {
        notices.push('Microphone permission blocked — check browser mic access if voice audio is needed.')
      }

      // Mix Microphone + Screen/System Audio into 1 clean audio track via Web Audio API
      const audioCtx = new AudioContext()
      if (audioCtx.state === 'suspended') await audioCtx.resume()
      const dest = audioCtx.createMediaStreamDestination()
      const analyser = audioCtx.createAnalyser()
      analyser.fftSize = 256

      const micGain = audioCtx.createGain()
      micGain.gain.value = micMuted ? 0 : 1
      const sysGain = audioCtx.createGain()
      sysGain.gain.value = sysMuted ? 0 : 1

      if (micStream && micStream.getAudioTracks().length > 0) {
        const micSrc = audioCtx.createMediaStreamSource(micStream)
        micSrc.connect(micGain)
        micGain.connect(analyser)
        micGain.connect(dest)
      }
      if (screenStream && screenStream.getAudioTracks().length > 0) {
        const sysSrc = audioCtx.createMediaStreamSource(screenStream)
        sysSrc.connect(sysGain)
        sysGain.connect(dest)
        sysSourceNodeRef.current = sysSrc
      }

      audioCtxRef.current = audioCtx
      audioDestRef.current = dest
      micGainRef.current = micGain
      sysGainRef.current = sysGain
      analyserRef.current = analyser

      const levelData = new Uint8Array(analyser.frequencyBinCount)
      meterTimerRef.current = window.setInterval(() => {
        if (!analyserRef.current) return
        analyserRef.current.getByteTimeDomainData(levelData)
        let peak = 0
        for (let i = 0; i < levelData.length; i += 1) {
          const val = Math.abs(levelData[i] - 128)
          if (val > peak) peak = val
        }
        setMicLevel(Math.min(100, Math.round((peak / 48) * 100)))
      }, 90)

      if (screenStream) {
        bindScreenEndedHandler(screenStream)
      }

      setStudioReady(true)
      startDrawLoop()
      if (notices.length > 0) setStatusNote(notices.join(' '))
    } catch (err) {
      cleanupStreams()
      setRecording(false)
      setPaused(false)
      setErrorMsg(err instanceof Error ? err.message : 'Could not start studio capture. Check camera, screen, and mic permissions.')
    }
  }

  const startMediaRecorder = () => {
    const canvas = canvasRef.current
    if (!canvas) {
      setErrorMsg('Studio canvas is not ready yet.')
      return
    }
    const videoStream = canvas.captureStream(30)
    const audioTracks = audioDestRef.current?.stream.getAudioTracks() || []
    const combined = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...audioTracks,
    ])

    const preferredTypes = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    const mimeType = preferredTypes.find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || ''
    const recorder = mimeType
      ? new MediaRecorder(combined, { mimeType, videoBitsPerSecond: QUALITY_CONFIG[quality].bitrate })
      : new MediaRecorder(combined, { videoBitsPerSecond: QUALITY_CONFIG[quality].bitrate })

    chunksRef.current = []
    recorder.ondataavailable = event => {
      if (event.data.size > 0) chunksRef.current.push(event.data)
    }
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'video/webm' })
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      setRecordedBlob(blob)
      setPreviewUrl(URL.createObjectURL(blob))
      setPreviewPlaying(false)
      setPreviewMuted(false)
      setRecording(false)
      setPaused(false)
      cleanupStreams()
    }

    mediaRecorderRef.current = recorder
    setRecordedBlob(null)
    setSeconds(0)
    setPaused(false)
    setRecording(true)
    recorder.start(1000)
  }

  const togglePause = () => {
    const rec = mediaRecorderRef.current
    if (!rec) return
    if (rec.state === 'recording') {
      rec.pause()
      setPaused(true)
    } else if (rec.state === 'paused') {
      rec.resume()
      setPaused(false)
    }
  }

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    } else {
      cleanupStreams()
      setRecording(false)
      setPaused(false)
    }
  }

  const toggleMicMute = () => {
    const next = !micMuted
    setMicMuted(next)
    if (micGainRef.current) micGainRef.current.gain.value = next ? 0 : 1
    micStreamRef.current?.getAudioTracks().forEach(t => { t.enabled = !next })
  }

  const toggleSystemMute = () => {
    const next = !sysMuted
    setSysMuted(next)
    if (sysGainRef.current) sysGainRef.current.gain.value = next ? 0 : 1
  }

  // Keep latest handlers accessible from Document PiP floating window buttons
  const pipActionsRef = useRef({ togglePause, stopRecording, toggleMicMute, switchOrStartScreen })
  useEffect(() => {
    pipActionsRef.current = { togglePause, stopRecording, toggleMicMute, switchOrStartScreen }
  })

  // Open Floating Always-on-Top Facecam Window (visible over other apps / windows)
  const toggleFloatingPip = async () => {
    if (floatingPipOpen) {
      closeFloatingPip()
      return
    }
    setErrorMsg('')
    const camStream = camStreamRef.current
    if (!camStream || !camEnabled) {
      setErrorMsg('Turn Facecam On first to pop out the floating always-on-top face window.')
      return
    }

    // 1. Best option (Chrome/Edge Desktop): Document PiP window with live facecam + Pause/Mute/Stop controls
    if (window.documentPictureInPicture?.requestWindow) {
      try {
        const pipWin = await window.documentPictureInPicture.requestWindow({ width: 250, height: 290 })
        docPipWindowRef.current = pipWin
        pipWin.document.title = 'basicS. Instructor Cam'
        pipWin.document.body.style.cssText =
          'margin:0;background:#0f172a;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;display:flex;flex-direction:column;height:100vh;overflow:hidden;'

        const header = pipWin.document.createElement('div')
        header.style.cssText = 'padding:6px 10px;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:space-between;background:#1e293b;'
        header.innerHTML = '<span style="display:inline-flex;align-items:center;gap:6px;"><span style="width:7px;height:7px;border-radius:999px;background:#14b8a6;display:inline-block;"></span>basicS. Cam</span><span style="color:#94a3b8;font-weight:600;">Always on top</span>'

        const vid = pipWin.document.createElement('video')
        vid.muted = true
        vid.playsInline = true
        vid.autoplay = true
        vid.srcObject = camStream
        vid.style.cssText = `flex:1;width:100%;object-fit:cover;background:#000;transform:${mirrorCam ? 'scaleX(-1)' : 'none'};`

        const bar = pipWin.document.createElement('div')
        bar.style.cssText = 'padding:8px;display:flex;gap:6px;justify-content:center;background:#1e293b;'

        const mkBtn = (label: string, bg: string, onClick: () => void) => {
          const b = pipWin.document.createElement('button')
          b.type = 'button'
          b.textContent = label
          b.style.cssText = `border:0;border-radius:6px;padding:6px 8px;font-size:11px;font-weight:700;color:#fff;background:${bg};cursor:pointer;`
          b.onclick = onClick
          return b
        }

        bar.append(
          mkBtn('Pause / Play', '#d97706', () => pipActionsRef.current.togglePause()),
          mkBtn('Mute Mic', '#0d9488', () => pipActionsRef.current.toggleMicMute()),
          mkBtn('Stop', '#e11d48', () => pipActionsRef.current.stopRecording()),
        )

        pipWin.document.body.append(header, vid, bar)
        void vid.play().catch(() => undefined)
        pipWin.addEventListener('pagehide', () => {
          docPipWindowRef.current = null
          setFloatingPipOpen(false)
        })
        setFloatingPipOpen(true)
        return
      } catch {
        // Fall through to standard <video>.requestPictureInPicture()
      }
    }

    // 2. Fallback (Safari / Firefox / older browsers): Native video Picture-in-Picture
    const pipVid = pipFallbackVideoRef.current
    if (pipVid && typeof pipVid.requestPictureInPicture === 'function') {
      try {
        pipVid.srcObject = camStream
        await pipVid.play()
        await pipVid.requestPictureInPicture()
        pipVid.onleavepictureinpicture = () => setFloatingPipOpen(false)
        setFloatingPipOpen(true)
        return
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not open floating Picture-in-Picture window.')
        return
      }
    }

    setErrorMsg('Floating Picture-in-Picture is not supported in this browser.')
  }

  const toggleFacecam = async () => {
    if (camEnabled) {
      closeFloatingPip()
      camStreamRef.current?.getTracks().forEach(t => t.stop())
      camStreamRef.current = null
      if (camVideoRef.current) camVideoRef.current.srcObject = null
      setCamEnabled(false)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      })
      camStreamRef.current = stream
      if (camVideoRef.current) {
        camVideoRef.current.srcObject = stream
        await camVideoRef.current.play().catch(() => undefined)
      }
      setCamEnabled(true)
      if (captureMode === 'screen_only') setCaptureMode('screen_cam')
    } catch {
      setErrorMsg('Could not access camera. Check camera permission in browser settings.')
    }
  }

  // Drag Facecam directly on canvas (before OR during recording)
  const updateCamPosFromPointer = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const nx = (e.clientX - rect.left) / rect.width
    const ny = (e.clientY - rect.top) / rect.height
    setCamPos({
      x: Math.min(0.92, Math.max(0.08, nx)),
      y: Math.min(0.9, Math.max(0.12, ny)),
    })
  }

  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (captureMode !== 'screen_cam' || !camEnabled) return
    setDraggingCam(true)
    e.currentTarget.setPointerCapture(e.pointerId)
    updateCamPosFromPointer(e)
  }

  const handleCanvasPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!draggingCam) return
    updateCamPosFromPointer(e)
  }

  const handleCanvasPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!draggingCam) return
    setDraggingCam(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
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

    cleanupStreams()
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setErrorMsg('')
    setStatusNote('')
    setPostedCourse(null)
    setExternalVideoUrl('')
    setRecordedBlob(file)
    setPreviewUrl(URL.createObjectURL(file))
    setPreviewPlaying(false)
    setPreviewMuted(false)
    if (!lectureTitle.trim()) {
      setLectureTitle(file.name.replace(/\.[^.]+$/, ''))
    }
  }

  const resetRecording = () => {
    cleanupStreams()
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setRecordedBlob(null)
    setPreviewUrl(null)
    setExternalVideoUrl('')
    setShowLinkInput(false)
    setSeconds(0)
    setPaused(false)
    setPreviewPlaying(false)
    setPreviewMuted(false)
    setLectureTitle('')
    setSelectedCourseId('')
    setPostedCourse(null)
    setStatusNote('')
    setErrorMsg('')
  }

  const togglePreviewPlay = () => {
    const vid = previewVideoRef.current
    if (!vid) return
    if (vid.paused) {
      void vid.play()
    } else {
      vid.pause()
    }
  }

  const togglePreviewMute = () => {
    const vid = previewVideoRef.current
    if (!vid) return
    vid.muted = !vid.muted
    setPreviewMuted(vid.muted)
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
            'Upload blocked: the "recorded-lectures" storage bucket does not exist yet. Run supabase/migrations/20261213_live_and_recordings.sql in Supabase SQL Editor, or paste an external video link below.',
          )
        } else if (msg.toLowerCase().includes('exceeded') || msg.toLowerCase().includes('too large') || msg.includes('413')) {
          setErrorMsg(
            `Upload failed (${formatFileSize(recordedBlob.size)}): Supabase Free plan caps uploads at 50 MB per file. Download your recording, upload to YouTube/Drive, and paste the link below.`,
          )
        } else {
          setErrorMsg(`Upload failed: ${msg}`)
        }
        return
      }
      uploadedPath = filePath
      storedVideoValue = filePath
    }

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

  const readyToPost = Boolean(recordedBlob || (showLinkInput && externalVideoUrl.trim()))

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <header className="border-b border-slate-200 pb-4 dark:border-navy-light/40">
        <p className="text-xs font-bold uppercase tracking-widest text-gold">Courses &amp; Delivery &bull; Recording Studio</p>
        <h1 className="mt-1 text-2xl font-bold text-navy dark:text-canvas sm:text-3xl">
          Record or Upload Lecture
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Switch screens live mid-recording, pop out an always-on-top Floating Cam when presenting in other windows, preview before uploading, and post to any course.
        </p>
      </header>

      {/* Hidden media elements feeding composited canvas & PiP fallback (never display:none so frames keep decoding) */}
      <div className="pointer-events-none fixed -left-[9999px] top-0 h-px w-px overflow-hidden opacity-0" aria-hidden="true">
        <video ref={screenVideoRef} muted playsInline autoPlay />
        <video ref={camVideoRef} muted playsInline autoPlay />
        <video ref={pipFallbackVideoRef} muted playsInline autoPlay />
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {statusNote && !errorMsg && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-900">
          {statusNote}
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

      {/* STEP 1: RECORDING STUDIO OR FILE UPLOAD */}
      {!readyToPost && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-navy-light dark:bg-navy-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-navy dark:text-canvas">
              Step 1: Recording Studio
            </h2>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">Quality:</span>
              <select
                disabled={studioReady}
                value={quality}
                onChange={e => setQuality(e.target.value as QualityPreset)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-navy dark:border-navy-light dark:bg-navy dark:text-canvas disabled:opacity-60"
              >
                <option value="720p">720p Compact (best for upload)</option>
                <option value="1080p">1080p HD</option>
              </select>
            </div>
          </div>

          {/* Studio Canvas Stage */}
          <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-navy-dark flex items-center justify-center border border-slate-800">
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              className={`h-full w-full object-contain ${
                studioReady && captureMode === 'screen_cam' && camEnabled
                  ? draggingCam
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                  : ''
              } ${studioReady ? 'block' : 'hidden'}`}
            />

            {!studioReady && (
              <div className="flex flex-col items-center justify-center text-center p-6 text-slate-300 space-y-2">
                <Monitor className="h-11 w-11 text-teal" />
                <p className="text-sm font-semibold">
                  Screen + Facecam + Mic &amp; Sound Studio
                </p>
                <p className="text-xs text-slate-400 max-w-md">
                  Switch shared windows mid-recording, pop out your Floating Cam over any app, pause/resume anytime, and brand every video with the top-right <strong>basicS.</strong> watermark.
                </p>
              </div>
            )}

            {studioReady && (
              <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap items-center gap-2">
                {recording ? (
                  <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold text-white shadow ${paused ? 'bg-amber-600' : 'bg-rose-600'}`}>
                    <span className={`h-2 w-2 rounded-full bg-white ${paused ? '' : 'animate-pulse'}`} />
                    {paused ? `PAUSED · ${formatTimer(seconds)}` : `REC · ${formatTimer(seconds)}`}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-teal px-3 py-1 text-xs font-bold text-white shadow">
                    PREVIEW READY — Drag facecam to adjust
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Primary Launch Modes (when studio is not yet active) */}
          {!studioReady && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void initializeStudio('screen_cam')}
                className="inline-flex items-center gap-2 rounded-xl bg-teal px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-dark cursor-pointer"
              >
                <Monitor className="h-4 w-4" />
                <span>Share Screen + Facecam</span>
              </button>

              <button
                type="button"
                onClick={() => void initializeStudio('camera_only')}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-rose-700 cursor-pointer"
              >
                <Video className="h-4 w-4" />
                <span>Camera Only</span>
              </button>

              <button
                type="button"
                onClick={() => void initializeStudio('screen_only')}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-navy hover:border-teal dark:border-navy-light dark:text-canvas cursor-pointer"
              >
                <Monitor className="h-4 w-4 text-teal" />
                <span>Screen Only</span>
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
            </div>
          )}

          {/* Active Studio Controls: Record / Pause / Switch Screen / Floating Cam / Mute / Facecam Adjustments */}
          {studioReady && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-navy-light dark:bg-navy">
              {/* Row 1: Transport + Audio Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {!recording ? (
                    <button
                      type="button"
                      onClick={startMediaRecorder}
                      className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 cursor-pointer"
                    >
                      <span className="h-2.5 w-2.5 rounded-full bg-white" />
                      <span>Start Recording</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={togglePause}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-white hover:bg-amber-600 cursor-pointer"
                      >
                        {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                        <span>{paused ? 'Resume' : 'Pause'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={stopRecording}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-navy px-4 py-2 text-sm font-bold text-white hover:bg-navy-light cursor-pointer"
                      >
                        <Square className="h-4 w-4 text-rose-400" />
                        <span>Stop &amp; Preview ({formatTimer(seconds)})</span>
                      </button>
                    </>
                  )}

                  {!recording && (
                    <button
                      type="button"
                      onClick={cleanupStreams}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:border-rose-400 dark:border-navy-light dark:bg-navy-card dark:text-slate-300 cursor-pointer"
                    >
                      Cancel Studio
                    </button>
                  )}
                </div>

                {/* Live Audio Mute/Unmute + Mic Level Meter */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleMicMute}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold border cursor-pointer ${
                      micMuted
                        ? 'border-rose-300 bg-rose-50 text-rose-700'
                        : 'border-teal/30 bg-teal/10 text-teal'
                    }`}
                  >
                    {micMuted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    <span>{micMuted ? 'Mic Muted' : 'Mic On'}</span>
                  </button>

                  {!micMuted && (
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500" title="Live Mic Audio Level">
                      <div className="h-2 w-14 overflow-hidden rounded-full bg-slate-200 dark:bg-navy-light">
                        <div className="h-full bg-teal transition-all duration-75" style={{ width: `${micLevel}%` }} />
                      </div>
                    </div>
                  )}

                  {hasSystemAudio && (
                    <button
                      type="button"
                      onClick={toggleSystemMute}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold border cursor-pointer ${
                        sysMuted
                          ? 'border-rose-300 bg-rose-50 text-rose-700'
                          : 'border-slate-300 bg-white text-navy dark:border-navy-light dark:bg-navy-card dark:text-canvas'
                      }`}
                    >
                      {sysMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5 text-teal" />}
                      <span>{sysMuted ? 'System Muted' : 'System Sound'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void toggleFacecam()}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold border cursor-pointer ${
                      camEnabled
                        ? 'border-slate-300 bg-white text-navy dark:border-navy-light dark:bg-navy-card dark:text-canvas'
                        : 'border-amber-300 bg-amber-50 text-amber-800'
                    }`}
                  >
                    {camEnabled ? <Video className="h-3.5 w-3.5 text-teal" /> : <VideoOff className="h-3.5 w-3.5" />}
                    <span>{camEnabled ? 'Facecam On' : 'Facecam Off'}</span>
                  </button>
                </div>
              </div>

              {/* Row 2: Live Screen Switching + Always-on-Top Floating Cam */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs dark:border-navy-light">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void switchOrStartScreen()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal/15 border border-teal/40 px-3 py-1.5 font-bold text-teal hover:bg-teal/25 cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{hasScreen ? 'Switch Screen / Window' : 'Share Screen Now'}</span>
                  </button>

                  {hasScreen && (
                    <button
                      type="button"
                      onClick={() => void switchToCameraOnly()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-navy hover:border-rose-400 dark:border-navy-light dark:bg-navy-card dark:text-canvas cursor-pointer"
                    >
                      <MonitorOff className="h-3.5 w-3.5 text-rose-500" />
                      <span>Stop Sharing (Camera Only)</span>
                    </button>
                  )}
                </div>

                {camEnabled && (
                  <button
                    type="button"
                    onClick={() => void toggleFloatingPip()}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold border cursor-pointer ${
                      floatingPipOpen
                        ? 'border-rose-300 bg-rose-50 text-rose-700'
                        : 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
                    }`}
                  >
                    <PictureInPicture2 className="h-3.5 w-3.5" />
                    <span>{floatingPipOpen ? 'Close Floating Cam' : 'Floating Cam (Always on Top)'}</span>
                  </button>
                )}
              </div>

              <p className="text-[11px] text-slate-500">
                Tip: Click <strong>Floating Cam (Always on Top)</strong> to keep your facecam + controls visible over PowerPoint, PDFs, or other apps. Switch windows with <kbd className="rounded bg-slate-200 px-1 text-[10px] dark:bg-navy-light">Cmd+Tab</kbd> (don&apos;t minimize Chrome completely so video stays smooth).
              </p>

              {/* Row 3: Adjustable Instructor Facecam Position / Size / Shape */}
              {captureMode === 'screen_cam' && camEnabled && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 text-xs dark:border-navy-light">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-500 mr-1">Facecam Size:</span>
                    {(['sm', 'md', 'lg'] as CamSize[]).map(sz => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setCamSize(sz)}
                        className={`rounded-md px-2.5 py-1 font-bold uppercase cursor-pointer ${
                          camSize === sz ? 'bg-teal text-white' : 'bg-white text-slate-600 border border-slate-200 dark:bg-navy-card dark:text-slate-300 dark:border-navy-light'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-500 mr-1">Shape:</span>
                    <button
                      type="button"
                      onClick={() => setCamShape('circle')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-bold cursor-pointer ${
                        camShape === 'circle' ? 'bg-teal text-white' : 'bg-white text-slate-600 border border-slate-200 dark:bg-navy-card dark:text-slate-300 dark:border-navy-light'
                      }`}
                    >
                      <Circle className="h-3 w-3" /> Circle
                    </button>
                    <button
                      type="button"
                      onClick={() => setCamShape('rounded')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-bold cursor-pointer ${
                        camShape === 'rounded' ? 'bg-teal text-white' : 'bg-white text-slate-600 border border-slate-200 dark:bg-navy-card dark:text-slate-300 dark:border-navy-light'
                      }`}
                    >
                      <RectangleHorizontal className="h-3 w-3" /> Card
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-500 mr-1">Corner (or drag):</span>
                    <button
                      type="button"
                      onClick={() => setCamPos({ x: 0.14, y: 0.78 })}
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-600 hover:border-teal dark:border-navy-light dark:bg-navy-card dark:text-slate-300 cursor-pointer"
                    >
                      Bottom-Left
                    </button>
                    <button
                      type="button"
                      onClick={() => setCamPos({ x: 0.86, y: 0.78 })}
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-600 hover:border-teal dark:border-navy-light dark:bg-navy-card dark:text-slate-300 cursor-pointer"
                    >
                      Bottom-Right
                    </button>
                    <button
                      type="button"
                      onClick={() => setCamPos({ x: 0.14, y: 0.22 })}
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold text-slate-600 hover:border-teal dark:border-navy-light dark:bg-navy-card dark:text-slate-300 cursor-pointer"
                    >
                      Top-Left
                    </button>
                    <button
                      type="button"
                      onClick={() => setMirrorCam(v => !v)}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold border cursor-pointer ${
                        mirrorCam ? 'border-teal/40 bg-teal/10 text-teal' : 'border-slate-200 bg-white text-slate-600 dark:border-navy-light dark:bg-navy-card dark:text-slate-300'
                      }`}
                    >
                      <FlipHorizontal2 className="h-3 w-3" /> Mirror
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {showLinkInput && !studioReady && (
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

      {/* STEP 2: FULL PREVIEW PLAYER (PLAY / PAUSE / MUTE / DOWNLOAD) + COURSE SELECTION */}
      {readyToPost && (
        <form onSubmit={(e) => void handlePostLecture(e)} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-navy-light dark:bg-navy-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-navy dark:text-canvas">
                Step 2: Preview Recording &amp; Choose Course
              </h2>
              {recordedBlob && (
                <p className="text-xs text-slate-500 mt-0.5">
                  Duration: {seconds > 0 ? formatTimer(seconds) : 'Uploaded file'} &bull; Size: {formatFileSize(recordedBlob.size)}
                  {recordedBlob.size > 50 * 1024 * 1024 && (
                    <span className="ml-2 text-amber-600 font-semibold">
                      (Over 50 MB: Supabase Free plan caps uploads at 50 MB — use Download + Paste Link if rejected)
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
              <RotateCcw className="h-3.5 w-3.5" /> Re-record
            </button>
          </div>

          {previewUrl && (
            <div className="space-y-2.5">
              <video
                ref={previewVideoRef}
                controls
                playsInline
                src={previewUrl}
                onPlay={() => setPreviewPlaying(true)}
                onPause={() => setPreviewPlaying(false)}
                onEnded={() => setPreviewPlaying(false)}
                onVolumeChange={() => {
                  if (previewVideoRef.current) setPreviewMuted(previewVideoRef.current.muted)
                }}
                className="aspect-video w-full rounded-xl bg-black"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={togglePreviewPlay}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-navy hover:border-teal dark:border-navy-light dark:text-canvas cursor-pointer"
                >
                  {previewPlaying ? <Pause className="h-3.5 w-3.5 text-teal" /> : <Play className="h-3.5 w-3.5 text-teal" />}
                  <span>{previewPlaying ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={togglePreviewMute}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-navy hover:border-teal dark:border-navy-light dark:text-canvas cursor-pointer"
                >
                  {previewMuted ? <VolumeX className="h-3.5 w-3.5 text-rose-500" /> : <Volume2 className="h-3.5 w-3.5 text-teal" />}
                  <span>{previewMuted ? 'Unmute' : 'Mute'}</span>
                </button>
                <a
                  href={previewUrl}
                  download={`basicS-lecture.${recordedBlob ? getFileExtension(recordedBlob) : 'webm'}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-navy hover:border-teal dark:border-navy-light dark:text-canvas"
                >
                  <Download className="h-3.5 w-3.5 text-teal" />
                  <span>Download Copy</span>
                </a>
              </div>
            </div>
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
