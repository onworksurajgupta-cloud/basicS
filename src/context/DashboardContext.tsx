import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from 'react'
import type {
  UserRole,
  UserProfile,
  CalendarEventItem,
  NotificationItem,
  EnrollmentItem,
} from '../types/dashboard'
import { COURSES, type Subject } from '../data/curriculum'
import { INITIAL_CALENDAR_EVENTS } from '../data/eventsData'
import {
  supabase,
  isSupabaseConfigured,
  fetchOrProvisionStudentProfile,
  getCourseCatalog,
  getMyEnrollments,
  enrollInCourse,
  signOutUser,
  updateOwnProfileName,
} from '../services/supabaseClient'

interface DashboardContextType {
  role: UserRole
  setRole: (role: UserRole) => void
  canSwitchRole: boolean
  user: UserProfile
  isAuthenticated: boolean
  authLoading: boolean
  authError?: string
  supabaseConfigured: boolean
  signOut: () => Promise<void>
  applyAuthenticatedProfile: (profile: UserProfile) => Promise<void>
  updateProfileName: (name: string) => Promise<{ ok: boolean; error?: string }>
  catalogCourses: Subject[]
  catalogSource: 'supabase' | 'demo'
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

const ADMIN_USER: UserProfile = {
  id: 'usr-admin',
  name: 'Suraj',
  email: 'suraj@basics-lms.edu',
  role: 'admin',
  avatar: 'SG',
  title: 'Lead Academic Director',
  institution: 'basicS Academic Institute',
}

const STUDENT_USER: UserProfile = {
  id: 'usr-student',
  name: 'Alex Mercer',
  email: 'alex.mercer@basics.edu',
  role: 'student',
  avatar: 'AM',
  title: 'Mechanical Engineering Student',
  studentId: 'ME-2026-084',
}

const GUEST_USER: UserProfile = {
  id: 'guest',
  name: 'Guest',
  email: '',
  role: 'student',
  avatar: 'G',
  title: 'Not signed in',
}

const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'notif-1',
    title: 'Live Class Starting Soon',
    message: 'Mohr’s Circle Construction Live Workshop starts at 5:00 PM on Google Meet.',
    time: '15m ago',
    read: false,
    type: 'class',
  },
  {
    id: 'notif-2',
    title: 'New Test Result Available',
    message: 'Stress & Failure Diagnostic Exam evaluated. Score: 45 / 50 (90%).',
    time: '2h ago',
    read: false,
    type: 'test',
  },
  {
    id: 'notif-3',
    title: 'Assignment Reminder',
    message: 'Mohr’s Circle Plotting assignment is due on Nov 22 at 11:59 PM.',
    time: '1d ago',
    read: true,
    type: 'assignment',
  },
]

const DashboardContext = createContext<DashboardContextType | undefined>(undefined)

const getTodayString = () => {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function DashboardProvider({ children }: { children: ReactNode }) {
  const [demoRole, setDemoRole] = useState<UserRole>('student')
  const [authProfile, setAuthProfile] = useState<UserProfile | null>(null)
  const [authLoading, setAuthLoading] = useState<boolean>(Boolean(supabase))
  const [authError, setAuthError] = useState<string | undefined>(undefined)

  const [catalogCourses, setCatalogCourses] = useState<Subject[]>(isSupabaseConfigured ? [] : COURSES)
  const [catalogSource, setCatalogSource] = useState<'supabase' | 'demo'>(isSupabaseConfigured ? 'supabase' : 'demo')
  const [catalogLoading, setCatalogLoading] = useState<boolean>(Boolean(supabase))
  const [catalogError, setCatalogError] = useState<string | undefined>(undefined)

  const [enrollments, setEnrollments] = useState<EnrollmentItem[]>([])
  const [enrollmentsLoading, setEnrollmentsLoading] = useState<boolean>(false)
  const [enrollmentsError, setEnrollmentsError] = useState<string | undefined>(undefined)

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [selectedDate, setSelectedDate] = useState<string>(getTodayString)
  const [events, setEvents] = useState<CalendarEventItem[]>(() => {
    try {
      const saved = localStorage.getItem('basics_calendar_events')
      if (saved) return JSON.parse(saved)
    } catch (err) {
      console.error('Failed to load events from localStorage', err)
    }
    return INITIAL_CALENDAR_EVENTS
  })
  const [notifications, setNotifications] = useState<NotificationItem[]>(INITIAL_NOTIFICATIONS)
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
    if (!authProfile) {
      setEnrollments([])
      return
    }
    await loadEnrollmentsForUser(authProfile.id)
  }, [authProfile, loadEnrollmentsForUser])

  // Load public course catalog on mount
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

    return () => {
      mounted = false
    }
  }, [])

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
        setAuthError(profileError)
        if (profile) {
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
        setAuthError(profileError)
        if (profile) {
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

  // Sync events to localStorage on change
  useEffect(() => {
    try {
      localStorage.setItem('basics_calendar_events', JSON.stringify(events))
    } catch (err) {
      console.error('Failed to persist events to localStorage', err)
    }
  }, [events])

  const isAuthenticated = Boolean(authProfile)
  const canSwitchRole = (!isSupabaseConfigured && !isAuthenticated) || authProfile?.role === 'admin'
  const role: UserRole = authProfile
    ? authProfile.role === 'admin'
      ? demoRole
      : 'student'
    : isSupabaseConfigured
    ? 'student'
    : demoRole

  const user: UserProfile = authProfile ?? (isSupabaseConfigured
    ? GUEST_USER
    : role === 'admin' ? ADMIN_USER : STUDENT_USER)

  const setRole = (newRole: UserRole) => {
    // Only allow role switching in unconfigured demo mode or for verified admin accounts.
    if (isSupabaseConfigured && (!authProfile || authProfile.role !== 'admin')) {
      return
    }
    if (authProfile && authProfile.role !== 'admin') {
      return
    }
    setDemoRole(newRole)
  }

  const applyAuthenticatedProfile = async (profile: UserProfile) => {
    setAuthError(undefined)
    setAuthProfile(profile)
    setDemoRole(profile.role)
    await loadEnrollmentsForUser(profile.id)
  }

  const signOut = async () => {
    await signOutUser()
    setAuthProfile(null)
    setAuthError(undefined)
    setEnrollments([])
    setDemoRole('student')
  }

  const updateProfileName = async (name: string): Promise<{ ok: boolean; error?: string }> => {
    if (!authProfile) {
      return { ok: false, error: 'Sign in with Supabase to save profile updates.' }
    }
    const { profile, error } = await updateOwnProfileName(authProfile.id, name)
    if (error || !profile) {
      return { ok: false, error: error || 'Failed to update profile.' }
    }
    setAuthProfile(profile)
    return { ok: true }
  }

  const enrollInCourseAction = async (
    courseId: string
  ): Promise<{ ok: boolean; alreadyEnrolled?: boolean; error?: string }> => {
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
    }
    setEvents((prev) => [newEvent, ...prev])
  }

  const updateEvent = (id: string, updated: Partial<CalendarEventItem>) => {
    setEvents((prev) =>
      prev.map((e) => (e.id === id ? { ...e, ...updated } : e))
    )
  }

  const deleteEvent = (id: string) => {
    setEvents((prev) => prev.filter((e) => e.id !== id))
  }

  const toggleTaskComplete = (id: string) => {
    setEvents((prev) =>
      prev.map((e) => (e.id === id ? { ...e, completed: !e.completed } : e))
    )
  }

  const markNotificationsAsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
  }

  return (
    <DashboardContext.Provider
      value={{
        role,
        setRole,
        canSwitchRole,
        user,
        isAuthenticated,
        authLoading,
        authError,
        supabaseConfigured: isSupabaseConfigured,
        signOut,
        applyAuthenticatedProfile,
        updateProfileName,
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
