import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  type ReactNode,
} from 'react'
import type {
  UserRole,
  UserProfile,
  OnlineClassItem,
  CalendarEventItem,
  NotificationItem,
  EnrollmentItem,
} from '../types/dashboard'
import { type Subject } from '../data/curriculum'
import {
  supabase,
  isSupabaseConfigured,
  fetchOrProvisionStudentProfile,
  getCourseCatalog,
  getMyEnrollments,
  enrollInCourse,
  signOutUser,
  updateOwnProfile,
} from '../services/supabaseClient'

interface DashboardContextType {
  role: UserRole
  setRole: (role: UserRole) => void
  canSwitchRole: boolean
  isAdminAccount: boolean
  user: UserProfile
  isAuthenticated: boolean
  authLoading: boolean
  authError?: string
  supabaseConfigured: boolean
  signOut: () => Promise<void>
  applyAuthenticatedProfile: (profile: UserProfile) => Promise<void>
  updateProfile: (profile: { name: string; institution: string; avatarUrl?: string | null }) => Promise<{ ok: boolean; error?: string }>
  catalogCourses: Subject[]
  catalogSource: 'supabase' | 'empty'
  catalogLoading: boolean
  catalogError?: string
  refreshCatalog: () => Promise<void>
  enrollments: EnrollmentItem[]
  enrollmentsLoading: boolean
  enrollmentsError?: string
  refreshEnrollments: () => Promise<void>
  enrollInCourseAction: (courseId: string) => Promise<{
    ok: boolean
    alreadyEnrolled?: boolean
    error?: string
  }>
  sidebarCollapsed: boolean
  toggleSidebar: () => void
  selectedDate: string
  setSelectedDate: (date: string) => void
  liveClasses: OnlineClassItem[]
  refreshLiveClasses: () => Promise<void>
  events: CalendarEventItem[]
  addEvent: (event: Omit<CalendarEventItem, 'id'>) => void
  updateEvent: (id: string, updated: Partial<CalendarEventItem>) => void
  deleteEvent: (id: string) => void
  toggleTaskComplete: (id: string) => void
  notifications: NotificationItem[]
  markNotificationsAsRead: () => void
  searchQuery: string
  setSearchQuery: (query: string) => void
}

const GUEST_USER: UserProfile = {
  id: 'guest',
  name: 'Guest',
  email: '',
  role: 'student',
  avatar: 'G',
  title: 'Not signed in',
}

const DashboardContext = createContext<DashboardContextType | undefined>(undefined)

const getTodayString = () => {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function DashboardProvider({ children }: { children: ReactNode }) {
  const [adminView, setAdminView] = useState<UserRole>('student')
  const [authProfile, setAuthProfile] = useState<UserProfile | null>(null)
  const [authLoading, setAuthLoading] = useState<boolean>(Boolean(supabase))
  const [authError, setAuthError] = useState<string | undefined>(undefined)

  const [catalogCourses, setCatalogCourses] = useState<Subject[]>([])
  const [catalogSource, setCatalogSource] = useState<'supabase' | 'empty'>(isSupabaseConfigured ? 'supabase' : 'empty')
  const [catalogLoading, setCatalogLoading] = useState<boolean>(Boolean(supabase))
  const [catalogError, setCatalogError] = useState<string | undefined>(undefined)

  const [enrollments, setEnrollments] = useState<EnrollmentItem[]>([])
  const [enrollmentsLoading, setEnrollmentsLoading] = useState<boolean>(false)
  const [enrollmentsError, setEnrollmentsError] = useState<string | undefined>(undefined)

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [selectedDate, setSelectedDate] = useState<string>(getTodayString)
  const [liveClasses, setLiveClasses] = useState<OnlineClassItem[]>([])
  const [localEvents, setLocalEvents] = useState<CalendarEventItem[]>(() => {
    try {
      // Drop the old bundled demo schedule once and start the user's calendar empty.
      localStorage.removeItem('basics_calendar_events')
      const saved = localStorage.getItem('basics_calendar_events_v2')
      if (saved) return JSON.parse(saved)
    } catch (err) {
      console.error('Failed to load events from localStorage', err)
    }
    return []
  })
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [searchQuery, setSearchQuery] = useState('')

  const refreshCatalog = useCallback(async () => {
    setCatalogLoading(true)
    const result = await getCourseCatalog()
    setCatalogCourses(result.courses)
    setCatalogSource(result.source)
    setCatalogError(result.error)
    setCatalogLoading(false)
  }, [])

  const loadEnrollmentsForUser = useCallback(async (studentId: string) => {
    setEnrollmentsLoading(true)
    const result = await getMyEnrollments(studentId)
    setEnrollments(result.enrollments)
    setEnrollmentsError(result.error)
    setEnrollmentsLoading(false)
  }, [])

  const refreshEnrollments = useCallback(async () => {
    if (!authProfile || authProfile.role !== 'student') {
      setEnrollments([])
      return
    }
    await loadEnrollmentsForUser(authProfile.id)
  }, [authProfile, loadEnrollmentsForUser])

  const refreshLiveClasses = useCallback(async () => {
    if (!supabase) return
    const { data, error } = await supabase
      .from('online_classes')
      .select('id,course_id,title,subject,subject_code,instructor,class_date,class_time,status,google_meet_url')
      .in('status', ['Live Now', 'Scheduled'])
      .order('class_date', { ascending: true })
    if (error || !data) return
    setLiveClasses(
      (data as {
        id: string
        course_id: string | null
        title: string
        subject: string
        subject_code: string
        instructor: string
        class_date: string
        class_time: string
        status: 'Live Now' | 'Scheduled' | 'Completed'
        google_meet_url: string | null
      }[]).map((row) => ({
        id: row.id,
        courseId: row.course_id,
        title: row.title,
        subject: row.subject,
        subjectCode: row.subject_code,
        instructor: row.instructor,
        classDate: row.class_date,
        classTime: row.class_time,
        status: row.status,
        roomUrl: row.google_meet_url,
      })),
    )
  }, [])

  // Load public course catalog & live/scheduled classes on mount
  useEffect(() => {
    const client = supabase
    if (!client) return

    let mounted = true
    void getCourseCatalog().then((result) => {
      if (!mounted) return
      setCatalogCourses(result.courses)
      setCatalogSource(result.source)
      setCatalogError(result.error)
      setCatalogLoading(false)
    })

    void refreshLiveClasses()

    return () => {
      mounted = false
    }
  }, [refreshLiveClasses])

  // Bootstrap and subscribe to Supabase Auth session
  useEffect(() => {
    const client = supabase
    if (!client) return

    let mounted = true

    const syncSession = async () => {
      const { data, error } = await client.auth.getSession()
      if (!mounted) return

      if (error) {
        setAuthError(error.message)
      }

      const sessionUser = data.session?.user
      if (sessionUser) {
        const { profile, error: profileError } = await fetchOrProvisionStudentProfile(sessionUser)
        if (!mounted) return
        setAuthProfile(profile)
        if (profile) setAdminView(profile.role)
        setAuthError(profileError)
        if (profile?.role === 'student') {
          await loadEnrollmentsForUser(profile.id)
        } else {
          setEnrollments([])
        }
      } else {
        setAuthProfile(null)
        setEnrollments([])
      }
      if (mounted) setAuthLoading(false)
    }

    void syncSession()

    const { data: listener } = client.auth.onAuthStateChange((event, session) => {
      if (!mounted || event === 'INITIAL_SESSION') return
      const sessionUser = session?.user
      if (!sessionUser) {
        setAuthProfile(null)
        setAuthError(undefined)
        setEnrollments([])
        setAuthLoading(false)
        return
      }

      void (async () => {
        const { profile, error: profileError } = await fetchOrProvisionStudentProfile(sessionUser)
        if (!mounted) return
        setAuthProfile(profile)
        if (profile) setAdminView(profile.role)
        setAuthError(profileError)
        if (profile?.role === 'student') {
          await loadEnrollmentsForUser(profile.id)
        } else {
          setEnrollments([])
        }
        if (mounted) setAuthLoading(false)
      })()
    })

    return () => {
      mounted = false
      listener.subscription.unsubscribe()
    }
  }, [loadEnrollmentsForUser])

  // Sync personal local events to localStorage on change
  useEffect(() => {
    try {
      localStorage.setItem('basics_calendar_events_v2', JSON.stringify(localEvents))
    } catch (err) {
      console.error('Failed to persist events to localStorage', err)
    }
  }, [localEvents])

  const isAuthenticated = Boolean(authProfile)
  const canSwitchRole = authProfile?.role === 'admin'
  const isAdminAccount = authProfile?.role === 'admin'
  const role: UserRole = authProfile?.role === 'admin' ? adminView : 'student'

  const user: UserProfile = authProfile ?? GUEST_USER

  const setRole = (newRole: UserRole) => {
    // Only verified admin accounts can switch between the admin and student views.
    if (isSupabaseConfigured && (!authProfile || authProfile.role !== 'admin')) {
      return
    }
    if (authProfile && authProfile.role !== 'admin') {
      return
    }
    if (!authProfile || authProfile.role !== 'admin') return
    setAdminView(newRole)
  }

  const applyAuthenticatedProfile = async (profile: UserProfile) => {
    setAuthError(undefined)
    setAuthProfile(profile)
    setAdminView(profile.role)
    setEnrollments([])
    if (profile.role === 'student') await loadEnrollmentsForUser(profile.id)
  }

  const signOut = async () => {
    await signOutUser()
    setAuthProfile(null)
    setAdminView('student')
    setAuthError(undefined)
    setEnrollments([])
  }

  const updateProfile = async (profile: { name: string; institution: string; avatarUrl?: string | null }): Promise<{ ok: boolean; error?: string }> => {
    if (!authProfile) {
      return { ok: false, error: 'Sign in with Supabase to save profile updates.' }
    }
    const { profile: updatedProfile, error } = await updateOwnProfile(authProfile.id, profile)
    if (error || !updatedProfile) {
      return { ok: false, error: error || 'Failed to update profile.' }
    }
    setAuthProfile(updatedProfile)
    return { ok: true }
  }

  const enrollInCourseAction = async (
    courseId: string
  ): Promise<{ ok: boolean; alreadyEnrolled?: boolean; error?: string }> => {
    if (authProfile?.role !== 'student') {
      return { ok: false, error: 'Admins can preview courses but cannot enroll as a student.' }
    }
    if (!isSupabaseConfigured) {
      return {
        ok: false,
        error: 'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.',
      }
    }
    if (!authProfile) {
      return {
        ok: false,
        error: 'Please sign in as a student to enroll in this course.',
      }
    }

    const result = await enrollInCourse(authProfile.id, courseId)
    if (result.error) {
      return { ok: false, error: result.error }
    }

    if (result.enrollment) {
      setEnrollments((prev) => {
        const exists = prev.some((e) => e.courseId === result.enrollment!.courseId)
        return exists
          ? prev.map((e) => (e.courseId === result.enrollment!.courseId ? result.enrollment! : e))
          : [result.enrollment!, ...prev]
      })
    }

    return { ok: true, alreadyEnrolled: result.alreadyEnrolled }
  }

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => !prev)
  }

  const addEvent = (eventData: Omit<CalendarEventItem, 'id'>) => {
    const newEvent: CalendarEventItem = {
      ...eventData,
      id: `evt-${Date.now()}`,
      source: 'local',
    }
    setLocalEvents((prev) => [newEvent, ...prev])
  }

  const updateEvent = (id: string, updated: Partial<CalendarEventItem>) => {
    setLocalEvents((prev) =>
      prev.map((e) => (e.id === id ? { ...e, ...updated } : e))
    )
  }

  const deleteEvent = (id: string) => {
    setLocalEvents((prev) => prev.filter((e) => e.id !== id))
  }

  const toggleTaskComplete = (id: string) => {
    setLocalEvents((prev) =>
      prev.map((e) => (e.id === id ? { ...e, completed: !e.completed } : e))
    )
  }

  const visibleLiveClasses = useMemo(() => {
    if (isAdminAccount && role === 'admin') return liveClasses
    if (!isAuthenticated) return []
    const enrolledSet = new Set(enrollments.map((e) => e.courseId))
    return liveClasses.filter((c) => !c.courseId || enrolledSet.has(c.courseId))
  }, [enrollments, isAdminAccount, isAuthenticated, liveClasses, role])

  const events = useMemo<CalendarEventItem[]>(() => {
    const remoteClassEvents: CalendarEventItem[] = visibleLiveClasses.map((cls) => ({
      id: cls.id,
      title: cls.status === 'Live Now' ? `LIVE NOW: ${cls.title}` : cls.title,
      date: cls.classDate,
      time: cls.classTime,
      type: 'class',
      subjectCode: cls.subjectCode,
      courseId: cls.courseId || undefined,
      locationOrUrl: cls.roomUrl || `/live/${cls.id}`,
      description: `Instructor: ${cls.instructor} (${cls.subject})`,
      source: 'live_class',
      classStatus: cls.status === 'Live Now' ? 'Live Now' : 'Scheduled',
    }))
    const remoteSignatures = new Set(remoteClassEvents.map((e) => `${e.date}::${e.subjectCode || ''}::${e.title.replace(/^LIVE NOW:\s*/, '')}`))
    const filteredLocal = localEvents.filter(
      (e) => e.type !== 'class' || !remoteSignatures.has(`${e.date}::${e.subjectCode || ''}::${e.title}`),
    )
    return [...remoteClassEvents, ...filteredLocal]
  }, [localEvents, visibleLiveClasses])

  const markNotificationsAsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
  }

  return (
    <DashboardContext.Provider
      value={{
        role,
        setRole,
        canSwitchRole,
        isAdminAccount,
        user,
        isAuthenticated,
        authLoading,
        authError,
        supabaseConfigured: isSupabaseConfigured,
        signOut,
        applyAuthenticatedProfile,
        updateProfile,
        catalogCourses,
        catalogSource,
        catalogLoading,
        catalogError,
        refreshCatalog,
        enrollments,
        enrollmentsLoading,
        enrollmentsError,
        refreshEnrollments,
        enrollInCourseAction,
        sidebarCollapsed,
        toggleSidebar,
        selectedDate,
        setSelectedDate,
        liveClasses: visibleLiveClasses,
        refreshLiveClasses,
        events,
        addEvent,
        updateEvent,
        deleteEvent,
        toggleTaskComplete,
        notifications,
        markNotificationsAsRead,
        searchQuery,
        setSearchQuery,
      }}
    >
      {children}
    </DashboardContext.Provider>
  )
}

export function useDashboard() {
  const context = useContext(DashboardContext)
  if (!context) {
    throw new Error('useDashboard must be used within a DashboardProvider')
  }
  return context
}
