import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Monitor,
  MonitorOff,
  CircleDot,
  Pause,
  Play,
  Square,
  Hand,
  Smile,
  Users,
  MessageSquare,
  PhoneOff,
  Send,
  Volume2,
  VolumeX,
  X,
  Lock,
  Radio,
  Download,
  CheckCircle2,
  Maximize2,
  Minimize2,
  LayoutTemplate,
} from 'lucide-react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useDashboard } from '../context/DashboardContext'
import { supabase, recordClassActivity } from '../services/supabaseClient'
import {
  publishLectureRecording,
  formatDurationTimer,
  formatBytes,
  getMediaFileExtension,
} from '../services/recordingUploadService'
import { BUTTON_STYLES } from '../theme/tokens'

type ClassDetail = {
  id: string
  course_id: string | null
  title: string
  subject: string
  subject_code: string
  instructor: string
  status: 'Live Now' | 'Scheduled' | 'Completed'
}

type ParticipantInfo = {
  peerId: string
  userId: string
  name: string
  isHost: boolean
  handRaised: boolean
  camOn: boolean
  micOn: boolean
  presenting: boolean
}

type ChatMessage = {
  id: string
  senderName: string
  isHost: boolean
  text: string
  time: string
}

type FloatingReaction = {
  id: string
  emoji: string
  senderName: string
}

type FaceCorner = 'tr' | 'br' | 'tl' | 'bl'
type DockOrientation = 'auto' | 'side' | 'top-bottom'

const FACE_CORNER_ORDER: FaceCorner[] = ['tr', 'br', 'bl', 'tl']

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
}

const QUICK_REACTIONS = ['👍', '👏', '❤️', '💡', '❓']

function formatClock(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function LiveRoomPage() {
  const { sessionId } = useParams<{ sessionId: string }>()
  const navigate = useNavigate()
  const { user, role, isAuthenticated, isAdminAccount, authLoading, enrollments, catalogCourses, refreshCatalog, refreshLiveClasses } = useDashboard()

  const isHost = role === 'admin'
  const [myPeerId] = useState<string>(() => crypto.randomUUID())
  const [session, setSession] = useState<ClassDetail | null>(null)
  const [accessState, setAccessState] = useState<'loading' | 'allowed' | 'unauthenticated' | 'not_enrolled' | 'ended' | 'not_found'>('loading')

  // Classroom media states
  const [micOn, setMicOn] = useState(true)
  const [camOn, setCamOn] = useState(true)
  const [presenting, setPresenting] = useState(false)
  const [speakerMuted, setSpeakerMuted] = useState(false)
  const [needsAudioTap, setNeedsAudioTap] = useState(false)
  const [handRaised, setHandRaised] = useState(false)
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false)
  const [hasRemoteCamPip, setHasRemoteCamPip] = useState(false)
  const [immersiveFull, setImmersiveFull] = useState(false)
  const [faceCorner, setFaceCorner] = useState<FaceCorner>('tr')
  const [dockOrientation, setDockOrientation] = useState<DockOrientation>('auto')
  const [isLandscape, setIsLandscape] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth > window.innerHeight : true,
  )

  // Built-in Live Class Recording states
  const [isRecording, setIsRecording] = useState(false)
  const [recPaused, setRecPaused] = useState(false)
  const [recSeconds, setRecSeconds] = useState(0)
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [pendingEndAfterSave, setPendingEndAfterSave] = useState(false)

  // Save Recording Modal form state
  const [saveCourseId, setSaveCourseId] = useState('')
  const [saveUnitId, setSaveUnitId] = useState('')
  const [newUnitTitle, setNewUnitTitle] = useState('')
  const [saveLectureTitle, setSaveLectureTitle] = useState('')
  const [externalVideoUrl, setExternalVideoUrl] = useState('')
  const [savingRecording, setSavingRecording] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [savedNotice, setSavedNotice] = useState('')

  // UI Panels & Chat
  const [sidePanel, setSidePanel] = useState<'none' | 'people' | 'chat'>('none')
  const [showReactions, setShowReactions] = useState(false)
  const [participants, setParticipants] = useState<ParticipantInfo[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [unreadChat, setUnreadChat] = useState(0)
  const [chatInput, setChatInput] = useState('')
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([])
  const [clockText, setClockText] = useState(formatClock)
  const [mediaNotice, setMediaNotice] = useState('')

  // Refs (keeping dynamic flags in refs prevents effect re-initialization on button toggles!)
  const roomContainerRef = useRef<HTMLDivElement>(null)
  const channelRef = useRef<RealtimeChannel | null>(null)
  const localCamVideoRef = useRef<HTMLVideoElement>(null)
  const localScreenVideoRef = useRef<HTMLVideoElement>(null)
  const remoteVideoRef = useRef<HTMLVideoElement>(null)
  const remoteCamVideoRef = useRef<HTMLVideoElement>(null)
  const recCanvasRef = useRef<HTMLCanvasElement>(null)

  const camStreamRef = useRef<MediaStream | null>(null)
  const screenStreamRef = useRef<MediaStream | null>(null)
  const micStreamRef = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null)
  const micGainRef = useRef<GainNode | null>(null)
  const sysGainRef = useRef<GainNode | null>(null)
  const sysSourceRef = useRef<MediaStreamAudioSourceNode | null>(null)

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const recChunksRef = useRef<Blob[]>([])
  const recDrawWorkerRef = useRef<Worker | null>(null)
  const recDrawTimerRef = useRef<number | null>(null)

  const hostPeersRef = useRef<Map<string, {
    pc: RTCPeerConnection
    audioSender: RTCRtpSender
    mainVideoSender: RTCRtpSender
    camPipSender: RTCRtpSender
  }>>(new Map())
  const hostIceQueuesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map())
  const viewerPcRef = useRef<RTCPeerConnection | null>(null)
  const viewerHostIdRef = useRef<string | null>(null)
  const viewerIceQueueRef = useRef<RTCIceCandidateInit[]>([])

  const mediaStateRef = useRef({ micOn, camOn, presenting, handRaised })
  useEffect(() => {
    mediaStateRef.current = { micOn, camOn, presenting, handRaised }
  }, [micOn, camOn, presenting, handRaised])

  const sidePanelRef = useRef(sidePanel)
  useEffect(() => {
    sidePanelRef.current = sidePanel
  }, [sidePanel])

  useEffect(() => {
    const t = window.setInterval(() => setClockText(formatClock()), 15000)
    return () => window.clearInterval(t)
  }, [])

  useEffect(() => {
    const onResize = () => setIsLandscape(window.innerWidth > window.innerHeight)
    const onFsChange = () => {
      if (!document.fullscreenElement) setImmersiveFull(false)
    }
    window.addEventListener('resize', onResize)
    document.addEventListener('fullscreenchange', onFsChange)
    return () => {
      window.removeEventListener('resize', onResize)
      document.removeEventListener('fullscreenchange', onFsChange)
    }
  }, [])

  useEffect(() => {
    if (!isHost || accessState !== 'allowed') return
    const vid = localCamVideoRef.current
    if (vid && camStreamRef.current && camOn) {
      if (vid.srcObject !== camStreamRef.current) {
        vid.srcObject = camStreamRef.current
      }
      void vid.play().catch(() => undefined)
    }
  }, [accessState, camOn, isHost, presenting])

  useEffect(() => {
    if (!isRecording || recPaused) return
    const t = window.setInterval(() => setRecSeconds(s => s + 1), 1000)
    return () => window.clearInterval(t)
  }, [isRecording, recPaused])

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  const stopRecDrawLoop = useCallback(() => {
    if (recDrawWorkerRef.current) {
      recDrawWorkerRef.current.terminate()
      recDrawWorkerRef.current = null
    }
    if (recDrawTimerRef.current !== null) {
      window.clearInterval(recDrawTimerRef.current)
      recDrawTimerRef.current = null
    }
  }, [])

  // 1. Load session & verify course enrollment
  useEffect(() => {
    if (authLoading) return
    if (!isAuthenticated) {
      setAccessState('unauthenticated')
      return
    }
    if (!supabase || !sessionId) {
      setAccessState('not_found')
      return
    }

    let active = true
    void (async () => {
      const db = supabase
      if (!db) return
      const { data, error } = await db
        .from('online_classes')
        .select('id,course_id,title,subject,subject_code,instructor,status')
        .eq('id', sessionId)
        .maybeSingle()

      if (!active) return
      if (error || !data) {
        setAccessState('not_found')
        return
      }
      const cls = data as ClassDetail
      setSession(cls)
      setSaveCourseId(cls.course_id || '')
      setSaveLectureTitle(cls.title)

      if (cls.status === 'Completed' && !isHost) {
        setAccessState('ended')
        return
      }

      if (cls.status === 'Scheduled' && isHost) {
        const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        const todayStr = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`
        await db.from('online_classes').update({
          status: 'Live Now',
          class_date: todayStr,
          class_time: `Started ${nowTime}`,
        }).eq('id', cls.id)
        void refreshLiveClasses()
      }

      if (!isHost && cls.course_id) {
        const enrolledInContext = enrollments.some(e => e.courseId === cls.course_id)
        if (!enrolledInContext) {
          const { data: enrollmentRow } = await db
            .from('enrollments')
            .select('id')
            .eq('student_id', user.id)
            .eq('course_id', cls.course_id)
            .in('status', ['active', 'completed'])
            .maybeSingle()

          if (!active) return
          if (!enrollmentRow) {
            setAccessState('not_enrolled')
            return
          }
        }
      }

      setAccessState('allowed')

      if (!isAdminAccount && cls.status === 'Live Now') {
        void recordClassActivity({
          studentId: user.id,
          activityType: 'live_class',
          targetId: cls.id,
          targetTitle: cls.title,
          attended: true,
          progressPercent: 100,
        })
      }
    })()

    return () => { active = false }
  }, [authLoading, enrollments, isAdminAccount, isAuthenticated, isHost, refreshLiveClasses, sessionId, user.id])

  const cleanupMediaAndPeers = useCallback(() => {
    stopRecDrawLoop()
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
    hostPeersRef.current.forEach(({ pc }) => pc.close())
    hostPeersRef.current.clear()
    hostIceQueuesRef.current.clear()

    if (viewerPcRef.current) {
      viewerPcRef.current.close()
      viewerPcRef.current = null
    }
    viewerIceQueueRef.current = []

    screenStreamRef.current?.getTracks().forEach(t => { t.onended = null; t.stop() })
    screenStreamRef.current = null
    camStreamRef.current?.getTracks().forEach(t => t.stop())
    camStreamRef.current = null
    micStreamRef.current?.getTracks().forEach(t => t.stop())
    micStreamRef.current = null
    if (sysSourceRef.current) {
      sysSourceRef.current.disconnect()
      sysSourceRef.current = null
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close()
      audioCtxRef.current = null
    }
    if (localCamVideoRef.current) localCamVideoRef.current.srcObject = null
    if (localScreenVideoRef.current) localScreenVideoRef.current.srcObject = null
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null
    if (remoteCamVideoRef.current) remoteCamVideoRef.current.srcObject = null
  }, [stopRecDrawLoop])

  // Static presence sync reading mediaStateRef so channel effect never re-runs on toggles
  const trackPresence = useCallback((overrides?: Partial<ParticipantInfo>) => {
    const ch = channelRef.current
    if (!ch) return
    const cur = mediaStateRef.current
    void ch.track({
      peerId: myPeerId,
      userId: user.id,
      name: user.name || 'User',
      isHost,
      handRaised: cur.handRaised,
      camOn: cur.camOn,
      micOn: cur.micOn,
      presenting: cur.presenting,
      ...overrides,
    })
  }, [isHost, myPeerId, user.id, user.name])

  const getActiveHostTracks = useCallback((): {
    mainTrack: MediaStreamTrack | null
    camPipTrack: MediaStreamTrack | null
  } => {
    const cur = mediaStateRef.current
    const camTrack = cur.camOn && camStreamRef.current ? camStreamRef.current.getVideoTracks()[0] || null : null
    const screenTrack = cur.presenting && screenStreamRef.current ? screenStreamRef.current.getVideoTracks()[0] || null : null
    if (screenTrack) {
      return { mainTrack: screenTrack, camPipTrack: camTrack }
    }
    return { mainTrack: camTrack, camPipTrack: null }
  }, [])

  const syncHostVideoTracksToPeers = useCallback(async (mainTrack: MediaStreamTrack | null, camPipTrack: MediaStreamTrack | null) => {
    const ops = Array.from(hostPeersRef.current.values()).flatMap(({ mainVideoSender, camPipSender }) => [
      mainVideoSender.replaceTrack(mainTrack).catch(() => undefined),
      camPipSender.replaceTrack(camPipTrack).catch(() => undefined),
    ])
    await Promise.all(ops)
  }, [])

  const connectToViewer = useCallback(async (viewerPeerId: string) => {
    const ch = channelRef.current
    if (!ch) return

    const existing = hostPeersRef.current.get(viewerPeerId)
    if (existing) existing.pc.close()

    const pc = new RTCPeerConnection(RTC_CONFIG)
    const audioTransceiver = pc.addTransceiver('audio', { direction: 'sendonly' })
    const mainVideoTransceiver = pc.addTransceiver('video', { direction: 'sendonly' })
    const camPipTransceiver = pc.addTransceiver('video', { direction: 'sendonly' })
    const audioSender = audioTransceiver.sender
    const mainVideoSender = mainVideoTransceiver.sender
    const camPipSender = camPipTransceiver.sender

    const audioTrack = audioDestRef.current?.stream.getAudioTracks()[0] || null
    const { mainTrack, camPipTrack } = getActiveHostTracks()
    if (audioTrack) await audioSender.replaceTrack(audioTrack).catch(() => undefined)
    if (mainTrack) await mainVideoSender.replaceTrack(mainTrack).catch(() => undefined)
    if (camPipTrack) await camPipSender.replaceTrack(camPipTrack).catch(() => undefined)

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        void ch.send({
          type: 'broadcast',
          event: 'webrtc-ice',
          payload: { to: viewerPeerId, from: myPeerId, candidate: e.candidate.toJSON() },
        })
      }
    }

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        hostPeersRef.current.delete(viewerPeerId)
      }
    }

    hostPeersRef.current.set(viewerPeerId, { pc, audioSender, mainVideoSender, camPipSender })
    hostIceQueuesRef.current.set(viewerPeerId, [])

    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    void ch.send({
      type: 'broadcast',
      event: 'webrtc-offer',
      payload: { to: viewerPeerId, from: myPeerId, sdp: offer },
    })
  }, [getActiveHostTracks, myPeerId])

  // 2. Setup Media (Host) & Realtime Channel (Host + Students)
  // Depends ONLY on [accessState, isHost, myPeerId, sessionId] so screen/mic/cam toggles stay live!
  useEffect(() => {
    if (accessState !== 'allowed' || !supabase || !sessionId) return
    const db = supabase
    let active = true
    let retryTimer: number | null = null

    const init = async () => {
      if (isHost) {
        const notices: string[] = []
        let camStream: MediaStream | null = null
        let micStream: MediaStream | null = null

        if (navigator.mediaDevices) {
          try {
            camStream = await navigator.mediaDevices.getUserMedia({
              video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
              audio: false,
            })
            if (!active) { camStream.getTracks().forEach(t => t.stop()); return }
            camStreamRef.current = camStream
            if (localCamVideoRef.current) {
              localCamVideoRef.current.srcObject = camStream
              void localCamVideoRef.current.play().catch(() => undefined)
            }
          } catch {
            setCamOn(false)
            notices.push('Camera unavailable — you can still share your screen.')
          }

          try {
            micStream = await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
              video: false,
            })
            if (!active) { micStream.getTracks().forEach(t => t.stop()); return }
            micStreamRef.current = micStream
          } catch {
            setMicOn(false)
            notices.push('Microphone blocked — check browser mic permissions.')
          }
        }

        const audioCtx = new AudioContext()
        if (audioCtx.state === 'suspended') await audioCtx.resume()
        const dest = audioCtx.createMediaStreamDestination()
        const micGain = audioCtx.createGain()
        micGain.gain.value = micStream ? 1 : 0
        const sysGain = audioCtx.createGain()
        sysGain.gain.value = 1
        sysGain.connect(dest)

        if (micStream && micStream.getAudioTracks().length > 0) {
          audioCtx.createMediaStreamSource(micStream).connect(micGain).connect(dest)
        }
        audioCtxRef.current = audioCtx
        audioDestRef.current = dest
        micGainRef.current = micGain
        sysGainRef.current = sysGain

        if (notices.length > 0) setMediaNotice(notices.join(' '))
      }

      const channel = db.channel(`basics-live:${sessionId}`, {
        config: { presence: { key: myPeerId } },
      })
      channelRef.current = channel

      channel.on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<ParticipantInfo>()
        const list: ParticipantInfo[] = []
        Object.values(state).forEach(arr => {
          if (arr[0]) list.push(arr[0])
        })
        list.sort((a, b) => Number(b.isHost) - Number(a.isHost))
        setParticipants(list)
      })

      channel.on('broadcast', { event: 'chat' }, ({ payload }) => {
        const msg = payload as ChatMessage
        setMessages(prev => [...prev, msg])
        if (sidePanelRef.current !== 'chat') setUnreadChat(c => c + 1)
      })

      channel.on('broadcast', { event: 'reaction' }, ({ payload }) => {
        const item = payload as FloatingReaction
        setFloatingReactions(prev => [...prev, item])
        window.setTimeout(() => {
          setFloatingReactions(prev => prev.filter(r => r.id !== item.id))
        }, 3200)
      })

      channel.on('broadcast', { event: 'session-ended' }, () => {
        if (!isHost) {
          cleanupMediaAndPeers()
          setAccessState('ended')
        }
      })

      if (isHost) {
        channel.on('broadcast', { event: 'viewer-join' }, ({ payload }) => {
          const { viewerId } = payload as { viewerId: string }
          if (viewerId && viewerId !== myPeerId) {
            void connectToViewer(viewerId)
          }
        })

        channel.on('broadcast', { event: 'webrtc-answer' }, async ({ payload }) => {
          const { to, from, sdp } = payload as { to: string; from: string; sdp: RTCSessionDescriptionInit }
          if (to !== myPeerId) return
          const entry = hostPeersRef.current.get(from)
          if (!entry) return
          await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp))
          const queued = hostIceQueuesRef.current.get(from) || []
          for (const cand of queued) {
            await entry.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined)
          }
          hostIceQueuesRef.current.set(from, [])
        })

        channel.on('broadcast', { event: 'webrtc-ice' }, async ({ payload }) => {
          const { to, from, candidate } = payload as { to: string; from: string; candidate: RTCIceCandidateInit }
          if (to !== myPeerId) return
          const entry = hostPeersRef.current.get(from)
          if (!entry) return
          if (entry.pc.remoteDescription) {
            await entry.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => undefined)
          } else {
            const q = hostIceQueuesRef.current.get(from) || []
            q.push(candidate)
            hostIceQueuesRef.current.set(from, q)
          }
        })
      } else {
        channel.on('broadcast', { event: 'host-ready' }, () => {
          void channel.send({
            type: 'broadcast',
            event: 'viewer-join',
            payload: { viewerId: myPeerId },
          })
        })

        channel.on('broadcast', { event: 'webrtc-offer' }, async ({ payload }) => {
          const { to, from, sdp } = payload as { to: string; from: string; sdp: RTCSessionDescriptionInit }
          if (to !== myPeerId) return

          viewerHostIdRef.current = from
          if (viewerPcRef.current) viewerPcRef.current.close()

          const pc = new RTCPeerConnection(RTC_CONFIG)
          viewerPcRef.current = pc
          viewerIceQueueRef.current = []

          const mainStream = new MediaStream()
          const camPipStream = new MediaStream()
          let videoTrackCount = 0

          pc.ontrack = (event) => {
            if (event.track.kind === 'audio') {
              mainStream.addTrack(event.track)
              const vid = remoteVideoRef.current
              if (vid) {
                vid.srcObject = mainStream
                vid.play().catch(() => {
                  vid.muted = true
                  setSpeakerMuted(true)
                  setNeedsAudioTap(true)
                  void vid.play().catch(() => undefined)
                })
              }
              return
            }

            const isCamPip = event.transceiver?.mid === '2' || (!event.transceiver?.mid && videoTrackCount > 0)
            videoTrackCount += 1

            if (isCamPip) {
              camPipStream.addTrack(event.track)
              setHasRemoteCamPip(true)
              if (remoteCamVideoRef.current) {
                remoteCamVideoRef.current.srcObject = camPipStream
                void remoteCamVideoRef.current.play().catch(() => undefined)
              }
            } else {
              mainStream.addTrack(event.track)
              setHasRemoteVideo(true)
              const vid = remoteVideoRef.current
              if (vid) {
                vid.srcObject = mainStream
                vid.play().catch(() => {
                  vid.muted = true
                  setSpeakerMuted(true)
                  setNeedsAudioTap(true)
                  void vid.play().catch(() => undefined)
                })
              }
            }
          }

          pc.onicecandidate = (e) => {
            if (e.candidate && viewerHostIdRef.current) {
              void channel.send({
                type: 'broadcast',
                event: 'webrtc-ice',
                payload: { to: viewerHostIdRef.current, from: myPeerId, candidate: e.candidate.toJSON() },
              })
            }
          }

          await pc.setRemoteDescription(new RTCSessionDescription(sdp))
          const answer = await pc.createAnswer()
          await pc.setLocalDescription(answer)

          for (const cand of viewerIceQueueRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined)
          }
          viewerIceQueueRef.current = []

          void channel.send({
            type: 'broadcast',
            event: 'webrtc-answer',
            payload: { to: from, from: myPeerId, sdp: answer },
          })
        })

        channel.on('broadcast', { event: 'webrtc-ice' }, async ({ payload }) => {
          const { to, candidate } = payload as { to: string; candidate: RTCIceCandidateInit }
          if (to !== myPeerId) return
          const pc = viewerPcRef.current
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => undefined)
          } else {
            viewerIceQueueRef.current.push(candidate)
          }
        })
      }

      channel.subscribe((status) => {
        if (status !== 'SUBSCRIBED') return
        trackPresence()
        if (isHost) {
          void channel.send({
            type: 'broadcast',
            event: 'host-ready',
            payload: { hostId: myPeerId },
          })
        } else {
          const sendJoin = () => {
            if (viewerPcRef.current?.connectionState === 'connected') return
            void channel.send({
              type: 'broadcast',
              event: 'viewer-join',
              payload: { viewerId: myPeerId },
            })
          }
          sendJoin()
          retryTimer = window.setInterval(sendJoin, 4000)
        }
      })
    }

    void init()

    return () => {
      active = false
      if (retryTimer !== null) window.clearInterval(retryTimer)
      if (channelRef.current) {
        void db.removeChannel(channelRef.current)
        channelRef.current = null
      }
      cleanupMediaAndPeers()
    }
  }, [accessState, cleanupMediaAndPeers, connectToViewer, isHost, myPeerId, sessionId, trackPresence])

  // Google Meet Controls (Host)
  const toggleMic = () => {
    const next = !micOn
    setMicOn(next)
    if (micGainRef.current) micGainRef.current.gain.value = next ? 1 : 0
    micStreamRef.current?.getAudioTracks().forEach(t => { t.enabled = next })
    trackPresence({ micOn: next })
  }

  const toggleCam = async () => {
    const next = !camOn
    if (!next) {
      camStreamRef.current?.getTracks().forEach(t => { t.enabled = false })
      setCamOn(false)
      if (presenting && screenStreamRef.current) {
        await syncHostVideoTracksToPeers(screenStreamRef.current.getVideoTracks()[0] || null, null)
      } else {
        await syncHostVideoTracksToPeers(null, null)
      }
      trackPresence({ camOn: false })
      return
    }

    if (camStreamRef.current && camStreamRef.current.getVideoTracks().length > 0) {
      camStreamRef.current.getTracks().forEach(t => { t.enabled = true })
    } else if (navigator.mediaDevices) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
          audio: false,
        })
        camStreamRef.current = stream
      } catch {
        setMediaNotice('Could not turn on camera — check browser camera permission.')
        return
      }
    }

    setCamOn(true)
    if (localCamVideoRef.current && camStreamRef.current) {
      localCamVideoRef.current.srcObject = camStreamRef.current
      void localCamVideoRef.current.play().catch(() => undefined)
    }
    const camTrack = camStreamRef.current?.getVideoTracks()[0] || null
    if (presenting && screenStreamRef.current) {
      await syncHostVideoTracksToPeers(screenStreamRef.current.getVideoTracks()[0] || null, camTrack)
    } else {
      await syncHostVideoTracksToPeers(camTrack, null)
    }
    trackPresence({ camOn: true })
  }

  const stopScreenShare = useCallback(async () => {
    screenStreamRef.current?.getTracks().forEach(t => { t.onended = null; t.stop() })
    screenStreamRef.current = null
    if (sysSourceRef.current) {
      sysSourceRef.current.disconnect()
      sysSourceRef.current = null
    }
    if (localScreenVideoRef.current) {
      localScreenVideoRef.current.srcObject = null
    }
    setPresenting(false)
    if (mediaStateRef.current.camOn && camStreamRef.current) {
      await syncHostVideoTracksToPeers(camStreamRef.current.getVideoTracks()[0] || null, null)
    } else {
      await syncHostVideoTracksToPeers(null, null)
    }
    trackPresence({ presenting: false })
  }, [syncHostVideoTracksToPeers, trackPresence])

  const toggleScreenShare = async () => {
    if (presenting) {
      await stopScreenShare()
      return
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      setMediaNotice('Screen sharing is not supported in this browser.')
      return
    }
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
        audio: true,
      })
      screenStreamRef.current = screenStream
      setPresenting(true)

      if (localScreenVideoRef.current) {
        localScreenVideoRef.current.srcObject = screenStream
        void localScreenVideoRef.current.play().catch(() => undefined)
      }

      if (audioCtxRef.current && sysGainRef.current && screenStream.getAudioTracks().length > 0) {
        if (sysSourceRef.current) sysSourceRef.current.disconnect()
        const src = audioCtxRef.current.createMediaStreamSource(screenStream)
        src.connect(sysGainRef.current)
        sysSourceRef.current = src
      }

      const screenTrack = screenStream.getVideoTracks()[0] || null
      const camTrack = mediaStateRef.current.camOn && camStreamRef.current
        ? camStreamRef.current.getVideoTracks()[0] || null
        : null
      await syncHostVideoTracksToPeers(screenTrack, camTrack)
      if (screenTrack) screenTrack.onended = () => { void stopScreenShare() }
      trackPresence({ presenting: true })
    } catch {
      // Cancelled screen picker
    }
  }

  // Built-in Live Class Recording (Composites Screen + Corner Cam + Top-Right basicS. Watermark + Mixed Audio)
  const drawRecordingFrame = useCallback(() => {
    const canvas = recCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const W = canvas.width
    const H = canvas.height
    const cur = mediaStateRef.current
    const screenVid = localScreenVideoRef.current
    const camVid = localCamVideoRef.current

    ctx.fillStyle = '#0f172a'
    ctx.fillRect(0, 0, W, H)

    const screenReady = cur.presenting && screenVid && screenVid.readyState >= 2 && screenVid.videoWidth > 0
    const camReady = cur.camOn && camVid && camVid.readyState >= 2 && camVid.videoWidth > 0

    if (screenReady) {
      const scale = Math.min(W / screenVid.videoWidth, H / screenVid.videoHeight)
      const dw = screenVid.videoWidth * scale
      const dh = screenVid.videoHeight * scale
      ctx.drawImage(screenVid, (W - dw) / 2, (H - dh) / 2, dw, dh)

      // Small rounded instructor facecam PiP in bottom-right when presenting
      if (camReady) {
        const pipW = Math.round(W * 0.19)
        const pipH = Math.round(pipW * 0.62)
        const px = W - pipW - 22
        const py = H - pipH - 22

        ctx.save()
        ctx.shadowColor = 'rgba(0,0,0,0.45)'
        ctx.shadowBlur = 16
        ctx.beginPath()
        ctx.roundRect(px, py, pipW, pipH, 14)
        ctx.fillStyle = '#0f172a'
        ctx.fill()
        ctx.clip()

        const cScale = Math.max(pipW / camVid.videoWidth, pipH / camVid.videoHeight)
        const cdw = camVid.videoWidth * cScale
        const cdh = camVid.videoHeight * cScale
        ctx.save()
        ctx.translate(px + pipW / 2, py + pipH / 2)
        ctx.scale(-1, 1)
        ctx.drawImage(camVid, -cdw / 2, -cdh / 2, cdw, cdh)
        ctx.restore()
        ctx.restore()

        ctx.save()
        ctx.beginPath()
        ctx.roundRect(px, py, pipW, pipH, 14)
        ctx.lineWidth = 2.5
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'
        ctx.stroke()
        ctx.restore()
      }
    } else if (camReady) {
      const scale = Math.max(W / camVid.videoWidth, H / camVid.videoHeight)
      const dw = camVid.videoWidth * scale
      const dh = camVid.videoHeight * scale
      ctx.save()
      ctx.translate(W, 0)
      ctx.scale(-1, 1)
      ctx.drawImage(camVid, (W - dw) / 2, (H - dh) / 2, dw, dh)
      ctx.restore()
    } else {
      ctx.fillStyle = '#e2e8f0'
      ctx.font = '700 28px system-ui, -apple-system, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(session?.title || 'Live Class', W / 2, H / 2)
    }

    // Top-right corner basicS. watermark
    ctx.save()
    const wmMargin = 20
    const badgeH = 38
    const badgeW = 136
    const bx = W - badgeW - wmMargin
    const by = wmMargin

    ctx.beginPath()
    ctx.roundRect(bx, by, badgeW, badgeH, 10)
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)'
    ctx.fill()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = 'rgba(20, 184, 166, 0.65)'
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(bx + 17, by + badgeH / 2, 5, 0, Math.PI * 2)
    ctx.fillStyle = '#14b8a6'
    ctx.fill()

    ctx.fillStyle = '#ffffff'
    ctx.font = '700 19px system-ui, -apple-system, sans-serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText('basicS.', bx + 29, by + badgeH / 2 + 1)
    ctx.restore()
  }, [session?.title])

  const startLiveRecording = () => {
    const canvas = recCanvasRef.current
    if (!canvas) return
    canvas.width = 1280
    canvas.height = 720
    setSaveError('')
    setSavedNotice('')

    stopRecDrawLoop()
    drawRecordingFrame()
    try {
      const blob = new Blob(['setInterval(() => postMessage(1), 33);'], { type: 'application/javascript' })
      const url = URL.createObjectURL(blob)
      const worker = new Worker(url)
      URL.revokeObjectURL(url)
      worker.onmessage = () => drawRecordingFrame()
      recDrawWorkerRef.current = worker
    } catch {
      recDrawTimerRef.current = window.setInterval(drawRecordingFrame, 1000 / 30)
    }

    const canvasStream = canvas.captureStream(30)
    const audioTracks = audioDestRef.current?.stream.getAudioTracks() || []
    const combined = new MediaStream([...canvasStream.getVideoTracks(), ...audioTracks])

    const preferredTypes = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    const mimeType = preferredTypes.find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || ''
    const recorder = mimeType
      ? new MediaRecorder(combined, { mimeType, videoBitsPerSecond: 2_200_000 })
      : new MediaRecorder(combined, { videoBitsPerSecond: 2_200_000 })

    recChunksRef.current = []
    recorder.ondataavailable = e => {
      if (e.data.size > 0) recChunksRef.current.push(e.data)
    }
    recorder.onstop = () => {
      stopRecDrawLoop()
      const outBlob = new Blob(recChunksRef.current, { type: recorder.mimeType || 'video/webm' })
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      setRecordedBlob(outBlob)
      setPreviewUrl(URL.createObjectURL(outBlob))
      setIsRecording(false)
      setRecPaused(false)
    }

    mediaRecorderRef.current = recorder
    setRecSeconds(0)
    setRecPaused(false)
    setIsRecording(true)
    recorder.start(1000)
  }

  const toggleRecordingPause = () => {
    const rec = mediaRecorderRef.current
    if (!rec) return
    if (rec.state === 'recording') {
      rec.pause()
      setRecPaused(true)
    } else if (rec.state === 'paused') {
      rec.resume()
      setRecPaused(false)
    }
  }

  const stopLiveRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
  }

  // Student controls
  const toggleSpeaker = () => {
    const nextMuted = !speakerMuted
    setSpeakerMuted(nextMuted)
    setNeedsAudioTap(false)
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = nextMuted
      if (!nextMuted) void remoteVideoRef.current.play().catch(() => undefined)
    }
  }

  const enableAudioOnTap = () => {
    setNeedsAudioTap(false)
    setSpeakerMuted(false)
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = false
      void remoteVideoRef.current.play().catch(() => undefined)
    }
  }

  const toggleHandRaise = () => {
    const next = !handRaised
    setHandRaised(next)
    trackPresence({ handRaised: next })
  }

  const sendReaction = (emoji: string) => {
    setShowReactions(false)
    const payload: FloatingReaction = {
      id: crypto.randomUUID(),
      emoji,
      senderName: user.name || 'Student',
    }
    setFloatingReactions(prev => [...prev, payload])
    window.setTimeout(() => {
      setFloatingReactions(prev => prev.filter(r => r.id !== payload.id))
    }, 3200)
    void channelRef.current?.send({ type: 'broadcast', event: 'reaction', payload })
  }

  const sendChat = (e: FormEvent) => {
    e.preventDefault()
    if (!chatInput.trim()) return
    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      senderName: user.name || 'User',
      isHost,
      text: chatInput.trim(),
      time: formatClock(),
    }
    setMessages(prev => [...prev, msg])
    setChatInput('')
    void channelRef.current?.send({ type: 'broadcast', event: 'chat', payload: msg })
  }

  const finalizeHostExit = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined)
    }
    if (supabase && session) {
      await channelRef.current?.send({ type: 'broadcast', event: 'session-ended', payload: {} })
      await supabase.from('online_classes').update({ status: 'Completed' }).eq('id', session.id)
      await refreshLiveClasses()
    }
    cleanupMediaAndPeers()
    navigate('/online-class')
  }

  const toggleImmersiveFullscreen = async () => {
    const next = !immersiveFull
    setImmersiveFull(next)
    if (next) {
      setSidePanel('none')
      setShowReactions(false)
      try {
        if (!document.fullscreenElement && roomContainerRef.current?.requestFullscreen) {
          await roomContainerRef.current.requestFullscreen()
        }
      } catch {
        // Fallback: immersiveFull still hides all HUD bars & padding on browsers without Fullscreen API (e.g. iOS Safari)
      }
    } else if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined)
    }
  }

  const cycleFaceCorner = () => {
    setFaceCorner(prev => {
      const idx = FACE_CORNER_ORDER.indexOf(prev)
      return FACE_CORNER_ORDER[(idx + 1) % FACE_CORNER_ORDER.length]
    })
  }

  const toggleDockAxis = () => {
    setDockOrientation(prev => {
      const curIsSide = prev === 'side' || (prev === 'auto' && isLandscape)
      return curIsSide ? 'top-bottom' : 'side'
    })
  }

  const handleEndOrLeave = async () => {
    if (isHost && isRecording) {
      setPendingEndAfterSave(true)
      stopLiveRecording()
      return
    }
    if (isHost) {
      await finalizeHostExit()
      return
    }
    cleanupMediaAndPeers()
    navigate('/online-class')
  }

  const handleSaveRecording = async (e: FormEvent) => {
    e.preventDefault()
    const targetCourse = catalogCourses.find(c => c.id === saveCourseId)
    if (!targetCourse) {
      setSaveError('Select which course this recording belongs to.')
      return
    }
    if (!saveLectureTitle.trim()) {
      setSaveError('Enter a lecture title.')
      return
    }

    setSavingRecording(true)
    setSaveError('')
    const res = await publishLectureRecording({
      course: targetCourse,
      existingUnitId: saveUnitId || undefined,
      newUnitTitle: saveUnitId ? undefined : newUnitTitle,
      lectureTitle: saveLectureTitle,
      durationSeconds: recSeconds,
      recordedBlob,
      externalVideoUrl,
    })

    setSavingRecording(false)
    if (res.error) {
      setSaveError(res.error)
      return
    }

    await refreshCatalog()
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setRecordedBlob(null)
    setPreviewUrl(null)
    setExternalVideoUrl('')
    setNewUnitTitle('')
    setSavedNotice(`Saved to ${targetCourse.code} · ${saveLectureTitle.trim()}!`)

    if (pendingEndAfterSave) {
      await finalizeHostExit()
    }
  }

  const discardRecordedModal = async () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setRecordedBlob(null)
    setPreviewUrl(null)
    setExternalVideoUrl('')
    setSaveError('')
    if (pendingEndAfterSave) {
      await finalizeHostExit()
    }
  }

  // Gate views
  if (accessState === 'loading') {
    return <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124] text-sm text-slate-300">Entering Live on basicS…</div>
  }
  if (accessState === 'unauthenticated') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124] p-4">
        <div className="max-w-md rounded-2xl border border-slate-700 bg-[#292a2d] p-8 text-center text-white space-y-4">
          <Lock className="mx-auto h-10 w-10 text-teal" />
          <h1 className="text-xl font-bold">Sign in to join Live on basicS</h1>
          <p className="text-xs text-slate-300">Sign in with your enrolled student account to join this live class.</p>
          <Link to="/login" state={{ from: `/live/${sessionId}` }} className={`${BUTTON_STYLES.primary} px-5 py-2.5 text-xs`}>
            Sign In
          </Link>
        </div>
      </div>
    )
  }
  if (accessState === 'not_enrolled' && session) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124] p-4">
        <div className="max-w-md rounded-2xl border border-slate-700 bg-[#292a2d] p-8 text-center text-white space-y-4">
          <Lock className="mx-auto h-10 w-10 text-amber-400" />
          <h1 className="text-xl font-bold">Enrolled Students Only</h1>
          <p className="text-xs text-slate-300">
            This live class (<strong>{session.title}</strong>) is only for students enrolled in <strong>{session.subject_code} · {session.subject}</strong>.
          </p>
          <div className="flex justify-center gap-3">
            {session.course_id && (
              <Link to={`/courses/${session.course_id}`} className={`${BUTTON_STYLES.primary} px-4 py-2 text-xs`}>
                Open Course &amp; Enroll
              </Link>
            )}
            <Link to="/online-class" className="rounded-lg border border-slate-600 px-4 py-2 text-xs font-semibold text-slate-200">
              Back
            </Link>
          </div>
        </div>
      </div>
    )
  }
  if (accessState === 'ended') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124] p-4">
        <div className="max-w-md rounded-2xl border border-slate-700 bg-[#292a2d] p-8 text-center text-white space-y-4">
          <Radio className="mx-auto h-10 w-10 text-slate-400" />
          <h1 className="text-xl font-bold">Live Class Ended</h1>
          <p className="text-xs text-slate-300">
            {session ? `"${session.title}" has ended.` : 'This live session has ended.'}
          </p>
          <Link to="/online-class" className={`${BUTTON_STYLES.primary} px-5 py-2.5 text-xs`}>
            Back to Classes &amp; Recordings
          </Link>
        </div>
      </div>
    )
  }
  if (accessState === 'not_found' || !session) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124] p-4">
        <div className="max-w-md rounded-2xl border border-slate-700 bg-[#292a2d] p-8 text-center text-white space-y-4">
          <h1 className="text-xl font-bold">Live Room Not Found</h1>
          <Link to="/online-class" className={`${BUTTON_STYLES.primary} px-5 py-2.5 text-xs`}>
            Go to Live Classes
          </Link>
        </div>
      </div>
    )
  }

  const raisedHands = participants.filter(p => p.handRaised)
  const hostParticipant = participants.find(p => p.isHost)
  const hostOnline = Boolean(hostParticipant)
  const studentShouldShowRemoteVideo = hasRemoteVideo && (hostParticipant ? (hostParticipant.camOn || hostParticipant.presenting) : true)
  const selectedSaveCourse = catalogCourses.find(c => c.id === saveCourseId)

  // Non-overlapping Split Layout: 3 sides full Shared Screen + 1 reserved edge for Instructor Facecam
  const showSplitFaceCam = isHost
    ? (presenting && camOn)
    : Boolean(hasRemoteCamPip && hostParticipant?.presenting && hostParticipant?.camOn)
  const useSideDock = dockOrientation === 'side' || (dockOrientation === 'auto' && isLandscape)
  const faceFirstInOrder = useSideDock
    ? (faceCorner === 'tl' || faceCorner === 'bl')
    : (faceCorner === 'tr' || faceCorner === 'tl')

  return (
    <div ref={roomContainerRef} className="fixed inset-0 z-50 flex flex-col bg-black text-white select-none">
      {/* Offscreen compositing canvas used when Host clicks Record */}
      <canvas ref={recCanvasRef} className="pointer-events-none fixed -left-[9999px] top-0 opacity-0" aria-hidden="true" />

      {/* Slim Header Bar OUTSIDE video stage (hidden in tap-to-fullscreen immersive mode) */}
      {!immersiveFull && (
        <header className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#18191b] px-3 py-1.5 text-[11px] shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-bold text-white">
              <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
              <span>Live on basicS</span>
            </span>
            <span className="rounded bg-teal/20 px-2 py-0.5 font-bold text-teal-light">
              {session.subject_code}
            </span>
            <span className="hidden sm:inline truncate text-slate-300 max-w-xs">{session.title}</span>
            {presenting && isHost && (
              <span className="rounded bg-blue-600/85 px-2 py-0.5 font-bold">Presenting</span>
            )}
            {isRecording && (
              <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-bold ${recPaused ? 'bg-amber-500 text-slate-950' : 'bg-rose-600 text-white'}`}>
                {recPaused ? `PAUSED ${formatDurationTimer(recSeconds)}` : `REC ${formatDurationTimer(recSeconds)}`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {raisedHands.map(p => (
              <span key={p.peerId} className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950">
                <Hand className="h-3 w-3" /> {p.name}
              </span>
            ))}
            {showSplitFaceCam && (
              <button
                type="button"
                onClick={toggleDockAxis}
                title="Switch facecam edge (Side column vs Top/Bottom row)"
                className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#292a2d] px-2 py-1 text-[10px] font-semibold text-slate-200 hover:border-teal cursor-pointer"
              >
                <LayoutTemplate className="h-3 w-3 text-teal" />
                <span>{useSideDock ? 'Side Edge' : 'Top/Bottom'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void toggleImmersiveFullscreen()}
              title="Full screen"
              className="inline-flex items-center gap-1 rounded border border-white/15 bg-[#292a2d] px-2 py-1 text-[10px] font-semibold text-slate-200 hover:border-teal cursor-pointer"
            >
              <Maximize2 className="h-3 w-3 text-teal" />
              <span className="hidden sm:inline">Full Screen</span>
            </button>
          </div>
        </header>
      )}

      {/* Main Area: Edge-to-Edge Split Stage + Optional Side Drawer */}
      <div className={`relative flex flex-1 min-h-0 ${immersiveFull ? 'p-0' : 'p-0 sm:p-2'} gap-2`}>
        {/* Non-overlapping Split Container: Shared Screen takes 3 edges; Facecam occupies 1 clean strip */}
        <div
          onClick={() => void toggleImmersiveFullscreen()}
          title={immersiveFull ? 'Tap screen to show controls' : 'Tap screen for Full Screen'}
          className={`relative flex flex-1 min-w-0 min-h-0 overflow-hidden bg-black cursor-pointer ${
            immersiveFull ? 'rounded-none' : 'sm:rounded-xl sm:border sm:border-white/10'
          } ${showSplitFaceCam ? (useSideDock ? 'flex-row' : 'flex-col') : 'items-center justify-center'}`}
        >
          {/* Main Stage Video (Shared Screen or Full-Screen Camera) */}
          <div className="relative flex-1 min-w-0 min-h-0 flex items-center justify-center bg-black">
            {isHost ? (
              <>
                <video
                  ref={localScreenVideoRef}
                  muted
                  playsInline
                  autoPlay
                  className={`h-full w-full object-contain ${presenting ? 'block' : 'hidden'}`}
                />
                {!presenting && (
                  <video
                    ref={localCamVideoRef}
                    muted
                    playsInline
                    autoPlay
                    className={`h-full w-full object-cover scale-x-[-1] ${camOn ? 'block' : 'hidden'}`}
                  />
                )}
                {!presenting && !camOn && (
                  <div className="flex flex-col items-center gap-3 text-center">
                    <div className="flex h-20 w-20 items-center justify-center rounded-full bg-teal text-2xl font-bold text-white">
                      {(user.name || 'I').charAt(0).toUpperCase()}
                    </div>
                    <p className="text-sm text-slate-300">Camera is off</p>
                  </div>
                )}
              </>
            ) : (
              <>
                <video
                  ref={remoteVideoRef}
                  playsInline
                  autoPlay
                  className={`h-full w-full object-contain ${studentShouldShowRemoteVideo ? 'block' : 'hidden'}`}
                />
                {!studentShouldShowRemoteVideo && (
                  <div className="flex flex-col items-center gap-3 text-center px-4">
                    <div className="flex h-20 w-20 items-center justify-center rounded-full bg-teal text-2xl font-bold text-white">
                      {session.instructor.charAt(0).toUpperCase()}
                    </div>
                    <p className="text-sm font-semibold">{session.instructor}</p>
                    <p className="text-xs text-slate-400">
                      {hostOnline ? 'Instructor camera is off' : 'Waiting for instructor to join…'}
                    </p>
                  </div>
                )}
                {needsAudioTap && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); enableAudioOnTap() }}
                    className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-2 rounded-full bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-lg hover:bg-blue-700 cursor-pointer"
                  >
                    <Volume2 className="h-4 w-4" /> Tap to Unmute Audio
                  </button>
                )}
              </>
            )}

            {mediaNotice && !immersiveFull && (
              <div className="absolute top-2 left-2 z-20 rounded bg-amber-500/90 px-2.5 py-1 text-[11px] font-semibold text-slate-950">
                {mediaNotice}
              </div>
            )}

            {savedNotice && (
              <div className="absolute top-2 right-2 z-20 inline-flex items-center gap-1 rounded bg-teal px-2.5 py-1 text-[11px] font-bold text-white shadow">
                <CheckCircle2 className="h-3.5 w-3.5" /> {savedNotice}
              </div>
            )}

            {/* Floating Live Reactions */}
            <div className="pointer-events-none absolute bottom-4 right-4 z-20 flex flex-col items-end gap-1.5">
              {floatingReactions.map(r => (
                <div key={r.id} className="inline-flex items-center gap-1.5 rounded-full bg-[#292a2d]/90 px-3 py-1 text-sm shadow animate-bounce">
                  <span>{r.emoji}</span>
                  <span className="text-[11px] text-slate-300">{r.senderName}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Dedicated Non-Overlapping Edge Strip for Instructor Facecam (tap tile to move corner) */}
          <div
            onClick={(e) => { e.stopPropagation(); cycleFaceCorner() }}
            title="Tap to move corner (Top-Right / Bottom-Right / Bottom-Left / Top-Left)"
            className={
              showSplitFaceCam
                ? `shrink-0 bg-[#111315] flex p-1 sm:p-1.5 ${
                    faceFirstInOrder ? 'order-first' : 'order-last'
                  } ${
                    useSideDock
                      ? `w-24 sm:w-40 md:w-48 h-full flex-col border-white/10 ${faceFirstInOrder ? 'border-r' : 'border-l'} ${
                          faceCorner === 'tr' || faceCorner === 'tl' ? 'justify-start' : 'justify-end'
                        }`
                      : `w-full h-20 sm:h-28 flex-row items-center border-white/10 ${faceFirstInOrder ? 'border-b' : 'border-t'} ${
                          faceCorner === 'tr' || faceCorner === 'br' ? 'justify-end' : 'justify-start'
                        }`
                  }`
                : 'hidden'
            }
          >
            <div
              className={`relative overflow-hidden rounded-lg border border-white/25 bg-black shadow-lg ${
                useSideDock ? 'w-full aspect-video' : 'h-full aspect-video'
              }`}
            >
              <video
                ref={isHost ? localCamVideoRef : remoteCamVideoRef}
                muted
                playsInline
                autoPlay
                className="h-full w-full object-cover scale-x-[-1]"
              />
              <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                {isHost ? 'You' : session.instructor}
              </span>
            </div>
          </div>
        </div>

        {/* Google Meet Right Drawer: People or In-Call Messages (overlay on mobile, side panel on desktop) */}
        {sidePanel !== 'none' && !immersiveFull && (
          <aside className="absolute inset-y-0 right-0 z-40 sm:relative flex w-full max-w-xs sm:w-80 shrink-0 flex-col sm:rounded-2xl bg-white text-navy shadow-xl overflow-hidden dark:bg-[#292a2d] dark:text-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-white/10">
              <h2 className="text-sm font-bold">
                {sidePanel === 'people' ? `People (${participants.length})` : 'In-call messages'}
              </h2>
              <button
                type="button"
                aria-label="Close panel"
                onClick={() => setSidePanel('none')}
                className="rounded-full p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {sidePanel === 'people' ? (
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {participants.map(p => (
                  <div key={p.peerId} className="flex items-center justify-between rounded-xl px-3 py-2 bg-slate-50 dark:bg-white/5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal text-xs font-bold text-white">
                        {p.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">
                          {p.name} {p.peerId === myPeerId ? '(You)' : ''}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {p.isHost ? 'Instructor · Host' : 'Enrolled Student'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {p.handRaised && <Hand className="h-3.5 w-3.5 text-amber-500" />}
                      {p.isHost && (p.micOn ? <Mic className="h-3.5 w-3.5 text-teal" /> : <MicOff className="h-3.5 w-3.5 text-rose-500" />)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                  {messages.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-400">
                      Messages are visible only to people in this live class.
                    </p>
                  ) : (
                    messages.map(m => (
                      <div key={m.id} className="rounded-xl bg-slate-100 px-3 py-2 text-xs dark:bg-white/5">
                        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                          <span className="font-bold text-teal">
                            {m.senderName} {m.isHost ? '· Host' : ''}
                          </span>
                          <span>{m.time}</span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-navy dark:text-white">{m.text}</p>
                      </div>
                    ))
                  )}
                </div>
                <form onSubmit={sendChat} className="border-t border-slate-200 p-3 flex items-center gap-2 dark:border-white/10">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={e => setChatInput(e.target.value)}
                    placeholder="Send a message to everyone…"
                    className="flex-1 rounded-full bg-slate-100 px-3.5 py-2 text-xs text-navy focus:outline-none dark:bg-white/10 dark:text-white"
                  />
                  <button
                    type="submit"
                    aria-label="Send message"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-teal text-white hover:bg-teal-dark cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </form>
              </>
            )}
          </aside>
        )}
      </div>

      {/* Compact Google Meet-style Bottom Control Bar (auto-hidden in immersive fullscreen) */}
      {!immersiveFull && (
        <footer className="relative flex flex-wrap items-center justify-between gap-2 bg-[#18191b] border-t border-white/10 px-3 py-2 sm:px-6 sm:py-3">
        <div className="hidden sm:flex items-center gap-2.5 text-sm min-w-0 max-w-xs">
          <span className="font-semibold text-slate-200">{clockText}</span>
          <span className="text-slate-500">|</span>
          <span className="truncate font-medium text-slate-200" title={`${session.subject_code} · ${session.title}`}>
            {session.subject_code} · {session.title}
          </span>
        </div>

        <div className="relative flex items-center justify-center gap-2.5 mx-auto sm:mx-0">
          {showReactions && (
            <div className="absolute -top-14 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-[#3c4043] px-3 py-1.5 shadow-xl border border-white/10">
              {QUICK_REACTIONS.map(emoji => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => sendReaction(emoji)}
                  className="text-lg hover:scale-125 transition-transform px-1 cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {isHost ? (
            <>
              <button
                type="button"
                title={micOn ? 'Turn off microphone' : 'Turn on microphone'}
                onClick={toggleMic}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors cursor-pointer ${
                  micOn ? 'bg-[#3c4043] hover:bg-[#4d5156] text-white' : 'bg-[#ea4335] hover:bg-[#d93025] text-white'
                }`}
              >
                {micOn ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
              </button>

              <button
                type="button"
                title={camOn ? 'Turn off camera' : 'Turn on camera'}
                onClick={() => void toggleCam()}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors cursor-pointer ${
                  camOn ? 'bg-[#3c4043] hover:bg-[#4d5156] text-white' : 'bg-[#ea4335] hover:bg-[#d93025] text-white'
                }`}
              >
                {camOn ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
              </button>

              <button
                type="button"
                title={presenting ? 'Stop presenting screen' : 'Present screen'}
                onClick={() => void toggleScreenShare()}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors cursor-pointer ${
                  presenting ? 'bg-[#8ab4f8] text-[#202124]' : 'bg-[#3c4043] hover:bg-[#4d5156] text-white'
                }`}
              >
                {presenting ? <MonitorOff className="h-5 w-5" /> : <Monitor className="h-5 w-5" />}
              </button>

              {!isRecording ? (
                <button
                  type="button"
                  title="Record this live lecture"
                  onClick={startLiveRecording}
                  className="flex h-11 items-center gap-1.5 rounded-full bg-[#3c4043] hover:bg-[#4d5156] px-4 text-xs font-bold text-white cursor-pointer"
                >
                  <CircleDot className="h-4 w-4 text-rose-400" />
                  <span className="hidden md:inline">Record</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    title={recPaused ? 'Resume recording' : 'Pause recording'}
                    onClick={toggleRecordingPause}
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-500 hover:bg-amber-600 text-slate-950 cursor-pointer"
                  >
                    {recPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    title="Stop recording & save to course"
                    onClick={stopLiveRecording}
                    className="flex h-11 items-center gap-1.5 rounded-full bg-rose-600 hover:bg-rose-700 px-3.5 text-xs font-bold text-white cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">Stop Rec</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                title={speakerMuted ? 'Unmute audio' : 'Mute audio'}
                onClick={toggleSpeaker}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors cursor-pointer ${
                  speakerMuted ? 'bg-[#ea4335] text-white' : 'bg-[#3c4043] hover:bg-[#4d5156] text-white'
                }`}
              >
                {speakerMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>

              <button
                type="button"
                title={handRaised ? 'Lower hand' : 'Raise hand'}
                onClick={toggleHandRaise}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors cursor-pointer ${
                  handRaised ? 'bg-[#8ab4f8] text-[#202124]' : 'bg-[#3c4043] hover:bg-[#4d5156] text-white'
                }`}
              >
                <Hand className="h-5 w-5" />
              </button>
            </>
          )}

          <button
            type="button"
            title="Send reaction"
            onClick={() => setShowReactions(v => !v)}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-[#3c4043] hover:bg-[#4d5156] text-white cursor-pointer"
          >
            <Smile className="h-5 w-5" />
          </button>

          <button
            type="button"
            title={isHost ? 'End live class for everyone' : 'Leave class'}
            onClick={() => void handleEndOrLeave()}
            className="flex h-11 items-center gap-2 rounded-full bg-[#ea4335] hover:bg-[#d93025] px-5 text-xs font-bold text-white cursor-pointer"
          >
            <PhoneOff className="h-5 w-5" />
            <span className="hidden sm:inline">{isHost ? 'End Class' : 'Leave'}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            title={immersiveFull ? 'Exit full screen' : 'Full screen'}
            onClick={() => void toggleImmersiveFullscreen()}
            className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#3c4043] text-slate-200 cursor-pointer"
          >
            {immersiveFull ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            title="Show everyone"
            onClick={() => setSidePanel(p => (p === 'people' ? 'none' : 'people'))}
            className={`relative flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-semibold cursor-pointer ${
              sidePanel === 'people' ? 'bg-[#8ab4f8] text-[#202124]' : 'hover:bg-[#3c4043] text-slate-200'
            }`}
          >
            <Users className="h-4 w-4" />
            <span>{participants.length}</span>
          </button>

          <button
            type="button"
            title="Chat with everyone"
            onClick={() => {
              setSidePanel(p => (p === 'chat' ? 'none' : 'chat'))
              setUnreadChat(0)
            }}
            className={`relative flex h-10 w-10 items-center justify-center rounded-full cursor-pointer ${
              sidePanel === 'chat' ? 'bg-[#8ab4f8] text-[#202124]' : 'hover:bg-[#3c4043] text-slate-200'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            {unreadChat > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-teal px-1 text-[10px] font-bold text-white">
                {unreadChat}
              </span>
            )}
          </button>
        </div>
      </footer>
      )}

      {/* Post-Class / Recording Preview & Upload to Exact Course + Unit/Chapter + Lecture */}
      {isHost && recordedBlob && previewUrl && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 p-4 overflow-y-auto">
          <form
            onSubmit={(e) => void handleSaveRecording(e)}
            className="w-full max-w-2xl rounded-2xl border border-white/15 bg-[#292a2d] p-5 text-white space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">Preview &amp; Save Live Recording</h2>
                <p className="text-xs text-slate-300">
                  Duration: {formatDurationTimer(recSeconds)} &bull; Size: {formatBytes(recordedBlob.size)}
                </p>
              </div>
              <a
                href={previewUrl}
                download={`basicS-live-${session.subject_code}.${getMediaFileExtension(recordedBlob)}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-1.5 text-xs font-semibold hover:border-teal"
              >
                <Download className="h-3.5 w-3.5 text-teal" /> Download Copy
              </a>
            </div>

            <video controls src={previewUrl} className="aspect-video w-full rounded-xl bg-black" />

            {saveError && (
              <div role="alert" className="rounded-lg border border-rose-400/50 bg-rose-950/60 p-3 text-xs text-rose-200">
                {saveError}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-200">
                Course *
                <select
                  required
                  value={saveCourseId}
                  onChange={e => { setSaveCourseId(e.target.value); setSaveUnitId('') }}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#202124] px-3 py-2 text-xs text-white"
                >
                  <option value="">Choose course…</option>
                  {catalogCourses.map(c => (
                    <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold text-slate-200">
                Unit / Chapter
                <select
                  value={saveUnitId}
                  onChange={e => setSaveUnitId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#202124] px-3 py-2 text-xs text-white"
                >
                  <option value="">+ Create New Unit / Chapter</option>
                  {(selectedSaveCourse?.units || []).map(u => (
                    <option key={u.id} value={u.id}>
                      Unit {u.unitNumber}: {u.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {!saveUnitId && (
              <label className="block text-xs font-semibold text-slate-200">
                New Unit / Chapter Name
                <input
                  type="text"
                  placeholder="e.g. Stress Transformation & Mohr Circle"
                  value={newUnitTitle}
                  onChange={e => setNewUnitTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#202124] px-3 py-2 text-xs text-white"
                />
              </label>
            )}

            <label className="block text-xs font-semibold text-slate-200">
              Lecture Title *
              <input
                type="text"
                required
                value={saveLectureTitle}
                onChange={e => setSaveLectureTitle(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-[#202124] px-3 py-2 text-xs text-white"
              />
            </label>

            {recordedBlob.size > 48 * 1024 * 1024 && (
              <label className="block text-xs font-semibold text-amber-300">
                Over ~50 MB Free Plan Limit — optionally paste YouTube/Drive URL after downloading:
                <input
                  type="url"
                  placeholder="https://youtube.com/... or https://drive.google.com/..."
                  value={externalVideoUrl}
                  onChange={e => setExternalVideoUrl(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#202124] px-3 py-2 text-xs text-white"
                />
              </label>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => void discardRecordedModal()}
                className="rounded-lg border border-white/20 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                {pendingEndAfterSave ? 'Discard & End Class' : 'Discard'}
              </button>
              <button
                type="submit"
                disabled={savingRecording}
                className={`${BUTTON_STYLES.primary} px-5 py-2 text-xs font-bold disabled:opacity-50`}
              >
                {savingRecording ? 'Saving Recording…' : 'Save Recording to Course'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
