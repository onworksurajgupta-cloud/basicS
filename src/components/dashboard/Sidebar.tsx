import { Link, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  Users,
  BookOpen,
  Video,
  FileCheck2,
  FileText,
  Award,
  Calendar,
  Bell,
  Settings,
  LogOut,
  LogIn,
  ChevronLeft,
  ChevronRight,
  User,
  History,
  FolderPlus,
  BookMarked,
  Radio,
  type LucideIcon,
} from 'lucide-react'
import { useDashboard } from '../../context/DashboardContext'
import { UserAvatar } from '../UserAvatar'

interface SidebarProps {
  mobileOpen: boolean
  onCloseMobile: () => void
}

interface NavItem {
  name: string
  path: string
  icon: LucideIcon
  hint?: string
  badge?: string
}

interface NavSection {
  title: string
  items: NavItem[]
}

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const {
    role,
    setRole,
    canSwitchRole,
    isAdminAccount,
    user,
    isAuthenticated,
    supabaseConfigured,
    signOut,
    sidebarCollapsed,
    toggleSidebar,
  } = useDashboard()
  const location = useLocation()
  const displayName = !isAuthenticated && supabaseConfigured ? 'Guest' : user.name
  const displayAvatar = !isAuthenticated && supabaseConfigured ? 'G' : user.avatar
  const displayTitle = !isAuthenticated && supabaseConfigured ? 'Not signed in' : `${user.role} • ${user.title}`

  const adminSections: NavSection[] = [
    {
      title: 'Admin Actions',
      items: [
        { name: 'Admin Dashboard', path: '/', icon: LayoutDashboard, hint: 'Overview & tasks' },
        { name: 'Add / Remove Content', path: '/admin', icon: FolderPlus, hint: 'Add or delete items', badge: 'Manage' },
      ],
    },
    {
      title: 'Courses & Delivery',
      items: [
        { name: 'Go Live', path: '/go-live', icon: Radio, hint: 'Start live class now', badge: 'Live' },
        { name: 'Record a Lecture', path: '/record-lecture', icon: Video, hint: 'Record & post to course' },
        { name: 'Students Enrolled', path: '/students', icon: Users, hint: 'View enrolled roster' },
        { name: 'Courses Offered', path: '/courses', icon: BookOpen, hint: 'Add or remove courses' },
        { name: 'History', path: '/online-class', icon: History, hint: 'Past & live classes' },
        { name: 'Tests to Give', path: '/take-tests', icon: FileCheck2, hint: 'Create or publish' },
        { name: 'Assignments to be given', path: '/assignments', icon: FileText, hint: 'Assign & track' },
        { name: 'Study materials to be given', path: '/study-materials', icon: BookMarked, hint: 'Upload or remove PDFs' },
      ],
    },
    {
      title: 'Reports & Schedule',
      items: [
        { name: 'Results', path: '/results', icon: Award, hint: 'Review scores' },
        { name: 'Calendar', path: '/calendar', icon: Calendar, hint: 'Schedule dates' },
        { name: 'Notifications', path: '/notifications', icon: Bell },
        { name: 'Admin Settings', path: '/settings', icon: Settings },
      ],
    },
  ]

  const studentSections: NavSection[] = [
    {
      title: 'My Learning',
      items: [
        { name: 'My Dashboard', path: '/', icon: LayoutDashboard },
        { name: 'My Courses', path: '/courses', icon: BookOpen },
        { name: 'My Study Materials', path: '/study-materials', icon: BookMarked },
        { name: 'Live & Recorded Classes', path: '/online-class', icon: Video, badge: 'Live' },
      ],
    },
    {
      title: 'Tests & Schedule',
      items: [
        { name: 'Take Tests', path: '/take-tests', icon: FileCheck2 },
        { name: 'My Assignments', path: '/assignments', icon: FileText },
        { name: 'My Results', path: '/results', icon: Award },
        { name: 'My Calendar', path: '/calendar', icon: Calendar },
      ],
    },
    {
      title: 'Account',
      items: [
        { name: 'Notifications', path: '/notifications', icon: Bell },
        { name: 'My Profile', path: '/settings', icon: User },
      ],
    },
  ]

  const sections = role === 'admin' ? adminSections : studentSections
  const isAdminView = role === 'admin'

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/'
    return location.pathname.startsWith(path)
  }

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-navy/60 backdrop-blur-xs lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      {/* Main Sidebar */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 lg:z-20 bg-white dark:bg-navy border-r transition-all duration-300 flex flex-col justify-between ${
          isAdminView
            ? 'border-gold/40 dark:border-gold/30'
            : 'border-slate-200 dark:border-navy-light/60'
        } ${sidebarCollapsed ? 'w-20' : 'w-64'} ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Top Header & Branding */}
        <div className="flex flex-col min-h-0 flex-1">
          <div className="h-20 flex items-center justify-between px-5 border-b border-slate-100 dark:border-navy-light/40 shrink-0">
            <Link
              to="/"
              onClick={onCloseMobile}
              className="flex items-center gap-3 overflow-hidden"
            >
              {!sidebarCollapsed && (
                <div className="flex min-w-0 flex-col leading-tight">
                  <div className="flex items-baseline text-xl font-black tracking-tight text-navy dark:text-canvas">
                    basic<span className="text-teal">S</span><span className="text-gold">.</span>
                  </div>
                  <span className="whitespace-nowrap text-[9px] font-bold tracking-wide text-slate-500 dark:text-slate-400">
                    {isAdminView ? 'Admin Control Panel' : 'Student Learning Portal'}
                  </span>
                </div>
              )}
            </Link>

            {/* Collapse toggle button on desktop */}
            <button
              type="button"
              onClick={toggleSidebar}
              className="hidden lg:flex w-7 h-7 rounded-lg border border-slate-200 dark:border-navy-light items-center justify-center text-slate-400 hover:text-teal transition-colors"
              aria-label="Toggle sidebar collapse"
            >
              {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          </div>

          {/* Role Indicator Banner */}
          {!sidebarCollapsed && (
            <div
              className={`mx-3 mt-3 p-2.5 rounded-xl border flex items-center justify-between gap-2 shrink-0 ${
                isAdminView
                  ? 'bg-amber-500/10 dark:bg-gold/10 border-gold/40'
                  : 'bg-slate-50 dark:bg-navy-card/50 border-slate-200/80 dark:border-navy-light/40'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${isAdminView ? 'bg-gold' : 'bg-teal'}`} />
                  <span className="text-xs font-bold text-navy dark:text-canvas truncate">
                    {isAdminAccount
                      ? isAdminView
                        ? 'Admin Panel'
                        : 'Student Preview'
                      : 'Student Portal'}
                  </span>
                </div>
                {isAdminView && (
                  <p className="text-[10px] font-medium text-amber-700 dark:text-gold-light pl-3.5">
                    Add &bull; Edit &bull; Remove
                  </p>
                )}
              </div>
              {canSwitchRole && (
                <button
                  type="button"
                  onClick={() => setRole(role === 'admin' ? 'student' : 'admin')}
                  className="text-[10px] font-bold text-teal hover:underline cursor-pointer shrink-0"
                >
                  {role === 'admin' ? 'Student View' : 'Admin Panel'}
                </button>
              )}
            </div>
          )}

          {/* Navigation Links List */}
          <nav className="p-3 space-y-4 overflow-y-auto flex-1">
            {sections.map((section) => (
              <div key={section.title} className="space-y-1">
                {!sidebarCollapsed && (
                  <div
                    className={`px-3 pb-1 text-[10px] font-extrabold uppercase tracking-wider ${
                      isAdminView
                        ? 'text-amber-700/80 dark:text-gold-light/80'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {section.title}
                  </div>
                )}

                {section.items.map((link) => {
                  const active = isActive(link.path)
                  const Icon = link.icon

                  const activeClasses = isAdminView
                    ? 'bg-navy text-white dark:bg-gold dark:text-navy shadow-xs font-bold border-l-4 border-gold dark:border-navy'
                    : 'bg-teal text-white shadow-xs font-bold'

                  const inactiveClasses =
                    'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-navy-card/80 hover:text-navy dark:hover:text-canvas'

                  return (
                    <Link
                      key={link.path + link.name}
                      to={link.path}
                      onClick={onCloseMobile}
                      title={sidebarCollapsed ? link.name : undefined}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                        active ? activeClasses : inactiveClasses
                      } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active && isAdminView ? 'text-gold dark:text-navy' : ''
                        }`}
                      />
                      {!sidebarCollapsed && (
                        <div className="flex-1 min-w-0">
                          <div className="leading-snug">{link.name}</div>
                          {link.hint && (
                            <div
                              className={`text-[10px] font-normal leading-tight mt-0.5 ${
                                active
                                  ? isAdminView
                                    ? 'text-slate-300 dark:text-navy/80'
                                    : 'text-white/80'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {link.hint}
                            </div>
                          )}
                        </div>
                      )}
                      {!sidebarCollapsed && link.badge && (
                        <span
                          className={`px-1.5 py-0.5 text-[9px] font-bold rounded-full shrink-0 ${
                            link.badge === 'Live'
                              ? 'bg-rose-500 text-white'
                              : active
                              ? 'bg-gold text-navy dark:bg-navy dark:text-gold'
                              : 'bg-gold/15 text-amber-700 dark:text-gold border border-gold/30'
                          }`}
                        >
                          {link.badge}
                        </span>
                      )}
                    </Link>
                  )
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* Bottom User Area & Logout */}
        <div className="p-3 border-t border-slate-100 dark:border-navy-light/40 space-y-2 shrink-0">
          {!sidebarCollapsed ? (
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-navy-card/60 border border-slate-200 dark:border-navy-light/40 flex items-center justify-between">
              <div className="flex items-center gap-2.5 overflow-hidden">
                <UserAvatar
                  name={displayName}
                  avatar={displayAvatar}
                  avatarUrl={!isAuthenticated && supabaseConfigured ? undefined : user.avatarUrl}
                  size="sm"
                />
                <div className="overflow-hidden">
                  <div className="text-xs font-bold text-navy dark:text-canvas truncate">
                    {displayName}
                  </div>
                  <div className="text-[10px] text-slate-400 capitalize truncate">
                    {displayTitle}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <UserAvatar
              name={displayName}
              avatar={displayAvatar}
              avatarUrl={!isAuthenticated && supabaseConfigured ? undefined : user.avatarUrl}
              size="sm"
              className="mx-auto"
            />
          )}

          {isAuthenticated ? (
            <button
              type="button"
              onClick={() => {
                void signOut()
                onCloseMobile()
              }}
              className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 transition-colors cursor-pointer ${
                sidebarCollapsed ? 'justify-center px-0' : ''
              }`}
            >
              <LogOut className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span>Sign Out</span>}
            </button>
          ) : (
            <Link
              to="/login"
              onClick={onCloseMobile}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-teal hover:bg-teal/10 transition-colors ${
                sidebarCollapsed ? 'justify-center px-0' : ''
              }`}
            >
              <LogIn className="w-4 h-4 shrink-0" />
              {!sidebarCollapsed && <span>Sign In / Sign Up</span>}
            </Link>
          )}
        </div>
      </aside>
    </>
  )
}
