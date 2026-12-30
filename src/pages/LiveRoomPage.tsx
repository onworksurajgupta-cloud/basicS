import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Monitor,
  MonitorOff,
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
} from 'lucide-react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useDashboard } from '../context/DashboardContext'
import { supabase, recordClassActivity } from '../services/supabaseClient'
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
  const { user, role, isAuthenticated, isAdminAccount, authLoading, enrollments } = useDashboard()

  const isHost = role === 'admin'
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
  const [connectionLabel, setConnectionLabel] = useState('Connecting…')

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

  // Identity & WebRTC Refs
  const [myPeerId] = useState<string>(() => crypto.randomUUID())
  const channelRef = useRef<RealtimeChannel | null>(null)

  const localVideoRef = useRef<HTMLVideoElement>(null)
  const remoteVideoRef = useRef<HTMLVideoElement>(null)

  const camStreamRef = useRef<MediaStream | null>(null)
  const screenStreamRef = useRef<MediaStream | null>(null)
  const micStreamRef = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null)
  const micGainRef = useRef<GainNode | null>(null)
  const sysGainRef = useRef<GainNode | null>(null)
  const sysSourceRef = useRef<MediaStreamAudioSourceNode | null>(null)

  // Host holds one peer connection per connected student
  const hostPeersRef = useRef<Map<string, { pc: RTCPeerConnection; audioSender: RTCRtpSender; videoSender: RTCRtpSender }>>(new Map())
  const hostIceQueuesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map())

  // Student holds single peer connection to instructor
  const viewerPcRef = useRef<RTCPeerConnection | null>(null)
  const viewerHostIdRef = useRef<string | null>(null)
  const viewerIceQueueRef = useRef<RTCIceCandidateInit[]>([])
  const remoteStreamRef = useRef<MediaStream | null>(null)

  const sidePanelRef = useRef(sidePanel)
  useEffect(() => {
    sidePanelRef.current = sidePanel
  }, [sidePanel])

  useEffect(() => {
    const t = window.setInterval(() => setClockText(formatClock()), 15000)
    return () => window.clearInterval(t)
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

      if (cls.status === 'Completed' && !isHost) {
        setAccessState('ended')
        return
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

      // Mark attendance for enrolled student joining Live on basicS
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
  }, [authLoading, enrollments, isAdminAccount, isAuthenticated, isHost, sessionId, user.id])

  const cleanupMediaAndPeers = useCallback(() => {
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
    if (localVideoRef.current) localVideoRef.current.srcObject = null
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null
  }, [])

  // Sync local presence state (mic, cam, presenting, handRaised)
  const trackPresence = useCallback((overrides?: Partial<ParticipantInfo>) => {
    const ch = channelRef.current
    if (!ch) return
    void ch.track({
      peerId: myPeerId,
      userId: user.id,
      name: user.name || 'User',
      isHost,
      handRaised,
      camOn,
      micOn,
      presenting,
      ...overrides,
    })
  }, [camOn, handRaised, isHost, micOn, myPeerId, presenting, user.id, user.name])

  // Helper: get current outbound video track for Host (Screen takes spotlight over Camera)
  const getActiveHostVideoTrack = useCallback((): MediaStreamTrack | null => {
    if (presenting && screenStreamRef.current) {
      return screenStreamRef.current.getVideoTracks()[0] || null
    }
    if (camOn && camStreamRef.current) {
      return camStreamRef.current.getVideoTracks()[0] || null
    }
    return null
  }, [camOn, presenting])

  const replaceVideoForAllPeers = useCallback(async (track: MediaStreamTrack | null) => {
    const ops = Array.from(hostPeersRef.current.values()).map(({ videoSender }) =>
      videoSender.replaceTrack(track).catch(() => undefined),
    )
    await Promise.all(ops)
  }, [])

  // Host: create RTCPeerConnection and send offer to joining student
  const connectToViewer = useCallback(async (viewerPeerId: string) => {
    const ch = channelRef.current
    if (!ch) return

    const existing = hostPeersRef.current.get(viewerPeerId)
    if (existing) existing.pc.close()

    const pc = new RTCPeerConnection(RTC_CONFIG)
    const audioTransceiver = pc.addTransceiver('audio', { direction: 'sendonly' })
    const videoTransceiver = pc.addTransceiver('video', { direction: 'sendonly' })
    const audioSender = audioTransceiver.sender
    const videoSender = videoTransceiver.sender

    const audioTrack = audioDestRef.current?.stream.getAudioTracks()[0] || null
    const videoTrack = getActiveHostVideoTrack()
    if (audioTrack) await audioSender.replaceTrack(audioTrack).catch(() => undefined)
    if (videoTrack) await videoSender.replaceTrack(videoTrack).catch(() => undefined)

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

    hostPeersRef.current.set(viewerPeerId, { pc, audioSender, videoSender })
    hostIceQueuesRef.current.set(viewerPeerId, [])

    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    void ch.send({
      type: 'broadcast',
      event: 'webrtc-offer',
      payload: { to: viewerPeerId, from: myPeerId, sdp: offer },
    })
  }, [getActiveHostVideoTrack, myPeerId])

  // 2. Setup Media (Host) & Realtime Channel (Host + Students)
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
            if (localVideoRef.current) {
              localVideoRef.current.srcObject = camStream
              void localVideoRef.current.play().catch(() => undefined)
            }
          } catch {
            setCamOn(false)
            notices.push('Camera unavailable or blocked — you can still share your screen.')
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

        if (micStream && micStream.getAudioTracks().length > 0) {
          audioCtx.createMediaStreamSource(micStream).connect(micGain).connect(dest)
        }
        audioCtxRef.current = audioCtx
        audioDestRef.current = dest
        micGainRef.current = micGain
        sysGainRef.current = sysGain

        if (notices.length > 0) setMediaNotice(notices.join(' '))
        setConnectionLabel('Live on basicS')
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
        // Student Viewer signaling listeners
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

          const remoteStream = new MediaStream()
          remoteStreamRef.current = remoteStream

          pc.ontrack = (event) => {
            remoteStream.addTrack(event.track)
            if (event.track.kind === 'video') {
              setHasRemoteVideo(true)
              event.track.onmute = () => {
                // Keep UI responsive when instructor stops camera/screen
              }
            }
            const vid = remoteVideoRef.current
            if (vid) {
              vid.srcObject = remoteStream
              vid.play().catch(() => {
                // Browser blocked unmuted autoplay -> fallback muted + ask 1 tap for audio
                vid.muted = true
                setNeedsAudioTap(true)
                void vid.play().catch(() => undefined)
              })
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

          pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'connected') setConnectionLabel('Connected live')
            else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
              setConnectionLabel('Reconnecting…')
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
      if (!presenting) {
        await replaceVideoForAllPeers(null)
        if (localVideoRef.current) localVideoRef.current.srcObject = null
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
    if (!presenting && camStreamRef.current) {
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = camStreamRef.current
        void localVideoRef.current.play().catch(() => undefined)
      }
      await replaceVideoForAllPeers(camStreamRef.current.getVideoTracks()[0] || null)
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
    setPresenting(false)
    if (camOn && camStreamRef.current) {
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = camStreamRef.current
        void localVideoRef.current.play().catch(() => undefined)
      }
      await replaceVideoForAllPeers(camStreamRef.current.getVideoTracks()[0] || null)
    } else {
      if (localVideoRef.current) localVideoRef.current.srcObject = null
      await replaceVideoForAllPeers(null)
    }
    trackPresence({ presenting: false })
  }, [camOn, replaceVideoForAllPeers, trackPresence])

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

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = screenStream
        void localVideoRef.current.play().catch(() => undefined)
      }

      if (audioCtxRef.current && audioDestRef.current && sysGainRef.current && screenStream.getAudioTracks().length > 0) {
        if (sysSourceRef.current) sysSourceRef.current.disconnect()
        const src = audioCtxRef.current.createMediaStreamSource(screenStream)
        src.connect(sysGainRef.current)
        sysGainRef.current.connect(audioDestRef.current)
        sysSourceRef.current = src
      }

      await replaceVideoForAllPeers(screenStream.getVideoTracks()[0] || null)
      const track = screenStream.getVideoTracks()[0]
      if (track) track.onended = () => { void stopScreenShare() }
      trackPresence({ presenting: true })
    } catch {
      // Cancelled screen picker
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

  const handleEndOrLeave = async () => {
    if (isHost && supabase && session) {
      await channelRef.current?.send({ type: 'broadcast', event: 'session-ended', payload: {} })
      await supabase.from('online_classes').update({ status: 'Completed' }).eq('id', session.id)
      cleanupMediaAndPeers()
      navigate('/go-live')
      return
    }
    cleanupMediaAndPeers()
    navigate('/online-class')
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
            Back to Classes &amp; History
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
  const hostOnline = participants.some(p => p.isHost)

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#202124] text-white select-none">
      {/* Main Area: Stage + Optional Right Drawer */}
      <div className="flex flex-1 min-h-0 p-3 sm:p-4 gap-4">
        {/* Video Stage (Google Meet dark tile) */}
        <div className="relative flex-1 overflow-hidden rounded-2xl bg-[#18191b] border border-white/10 flex items-center justify-center">
          {/* Top-left Live on basicS badge */}
          <div className="absolute top-4 left-4 z-10 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#202124]/85 border border-white/15 px-3 py-1 text-xs font-bold">
              <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
              <span>Live on basicS</span>
            </span>
            <span className="rounded-full bg-[#202124]/85 border border-teal/40 px-3 py-1 text-xs font-semibold text-teal-light">
              {session.subject_code}
            </span>
            {presenting && (
              <span className="rounded-full bg-blue-600/90 px-3 py-1 text-xs font-bold">
                Presenting your screen
              </span>
            )}
          </div>

          {/* Top-right Hand Raised Toast / Connection status */}
          <div className="absolute top-4 right-4 z-10 flex flex-col items-end gap-2">
            {!isHost && (
              <span className="rounded-full bg-[#202124]/85 border border-white/10 px-3 py-1 text-[11px] text-slate-300">
                {hostOnline ? connectionLabel : 'Waiting for instructor…'}
              </span>
            )}
            {raisedHands.map(p => (
              <span key={p.peerId} className="inline-flex items-center gap-1.5 rounded-full bg-amber-500 px-3 py-1 text-xs font-bold text-slate-950 shadow">
                <Hand className="h-3.5 w-3.5" /> {p.name} raised hand
              </span>
            ))}
          </div>

          {mediaNotice && (
            <div className="absolute top-16 left-4 z-10 rounded-lg bg-amber-500/90 px-3 py-1.5 text-xs font-semibold text-slate-950">
              {mediaNotice}
            </div>
          )}

          {/* Video feed */}
          {isHost ? (
            <>
              <video
                ref={localVideoRef}
                muted
                playsInline
                autoPlay
                className={`h-full w-full ${presenting ? 'object-contain' : 'object-cover scale-x-[-1]'} ${(camOn || presenting) ? 'block' : 'hidden'}`}
              />
              {!camOn && !presenting && (
                <div className="flex flex-col items-center gap-3 text-center">
                  <div className="flex h-24 w-24 items-center justify-center rounded-full bg-teal text-3xl font-bold text-white">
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
                className={`h-full w-full object-contain ${hasRemoteVideo ? 'block' : 'hidden'}`}
              />
              {!hasRemoteVideo && (
                <div className="flex flex-col items-center gap-3 text-center px-4">
                  <div className="flex h-24 w-24 items-center justify-center rounded-full bg-teal text-3xl font-bold text-white">
                    {session.instructor.charAt(0).toUpperCase()}
                  </div>
                  <p className="text-sm font-semibold">{session.instructor}</p>
                  <p className="text-xs text-slate-400">
                    {hostOnline ? 'Connected — waiting for video/screen share…' : 'Waiting for instructor to join the room…'}
                  </p>
                </div>
              )}
              {needsAudioTap && (
                <button
                  type="button"
                  onClick={enableAudioOnTap}
                  className="absolute bottom-6 left-1/2 -translate-x-1/2 inline-flex items-center gap-2 rounded-full bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-lg hover:bg-blue-700 cursor-pointer"
                >
                  <Volume2 className="h-4 w-4" /> Tap to Unmute Instructor Audio
                </button>
              )}
            </>
          )}

          {/* Speaker Name Plate Bottom-Left inside Tile */}
          <div className="absolute bottom-4 left-4 rounded-lg bg-black/55 px-3 py-1 text-xs font-medium backdrop-blur-xs">
            {isHost ? `${user.name} (You · Host)` : session.instructor}
          </div>

          {/* Floating Live Reactions */}
          <div className="pointer-events-none absolute bottom-16 right-6 z-20 flex flex-col items-end gap-1.5">
            {floatingReactions.map(r => (
              <div key={r.id} className="inline-flex items-center gap-1.5 rounded-full bg-[#292a2d]/90 px-3 py-1 text-sm shadow animate-bounce">
                <span>{r.emoji}</span>
                <span className="text-[11px] text-slate-300">{r.senderName}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Google Meet Right Drawer: People or In-Call Messages */}
        {sidePanel !== 'none' && (
          <aside className="flex w-80 shrink-0 flex-col rounded-2xl bg-white text-navy shadow-xl overflow-hidden dark:bg-[#292a2d] dark:text-white">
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

      {/* Google Meet-style Bottom Control Bar */}
      <footer className="relative flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
        {/* Left: Time + Title + Course */}
        <div className="hidden sm:flex items-center gap-2.5 text-sm min-w-0 max-w-xs">
          <span className="font-semibold text-slate-200">{clockText}</span>
          <span className="text-slate-500">|</span>
          <span className="truncate font-medium text-slate-200" title={`${session.subject_code} · ${session.title}`}>
            {session.subject_code} · {session.title}
          </span>
        </div>

        {/* Center: Circular Meet Controls */}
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

        {/* Right: People + Chat toggles */}
        <div className="flex items-center gap-2">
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
    </div>
  )
}
