import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  Cross,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Search,
  UserCog,
  X,
  CheckCheck,
  ExternalLink,
  AlertTriangle,
  PackageX,
  CalendarClock,
  HeartPulse,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS, fmtDateTime } from '../utils/format';
import api from '../api/client';
import { navForRole } from '../config/navigation';
import HighPriorityAlertModal from './HighPriorityAlertModal';
import NotificationDetailModal from './NotificationDetailModal';
import { Badge } from './ui';

const ICON_MAP = {
  low_stock: AlertTriangle,
  out_of_stock: PackageX,
  near_expiry: CalendarClock,
  expired: CalendarClock,
  exchange: HeartPulse,
  request: HeartPulse,
};

const SIDEBAR_STORAGE_KEY = 'medstock_sidebar_collapsed';

function readSidebarPreference() {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function getViewportMode() {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  if (w < 768) return 'mobile';
  if (w < 1200) return 'tablet';
  return 'desktop';
}

function useViewportMode() {
  const [mode, setMode] = useState(getViewportMode);
  useEffect(() => {
    const onResize = () => setMode(getViewportMode());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return mode;
}

function useCanHover() {
  const [canHover, setCanHover] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(hover: hover) and (pointer: fine)').matches
      : false
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const onChange = (e) => setCanHover(e.matches);
    setCanHover(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return canHover;
}

function SidebarTooltip({ tooltip }) {
  if (!tooltip || typeof document === 'undefined') return null;
  return createPortal(
    <div
      role="tooltip"
      className="pointer-events-none fixed z-[80] -translate-y-1/2 whitespace-nowrap rounded-lg bg-ink-900 px-2.5 py-1.5 text-xs font-semibold text-white shadow-dropdown anim-pop"
      style={{ top: tooltip.top, left: tooltip.left }}
    >
      <span className="inline-flex items-center gap-1.5">
        {tooltip.label}
        {tooltip.badge && (
          <span className="rounded bg-blossom-300/25 px-1.5 py-0.5 text-[9.5px] font-bold leading-none text-blossom-100">
            {tooltip.badge}
          </span>
        )}
      </span>
    </div>,
    document.body
  );
}

function Sidebar({
  collapsed = false,
  hoverExpanded = false,
  pinnedCollapsed = false,
  isMobile = false,
  onTogglePin,
  onNavigate,
  onClose,
}) {
  const { role, user } = useAuth();
  const groups = navForRole(role);
  const [tooltip, setTooltip] = useState(null);

  useEffect(() => {
    if (!collapsed) setTooltip(null);
  }, [collapsed]);

  const showTooltip = (e, item) => {
    if (!collapsed) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setTooltip({
      label: item.label,
      badge: item.badge,
      top: rect.top + rect.height / 2,
      left: rect.right + 12,
    });
  };

  const hideTooltip = () => setTooltip(null);

  const toggleLabel = pinnedCollapsed
    ? hoverExpanded
      ? 'Pin sidebar open'
      : 'Expand sidebar'
    : 'Collapse sidebar';

  return (
    <div className="relative flex h-full flex-col border-r border-ink-200 bg-gradient-to-b from-white via-[#FCFBFD] to-[#F5F2FD] text-ink-700">
      {/* Sidebar Header — aligned to h-16 (64px) topbar */}
      <div
        className={`flex h-16 shrink-0 items-center border-b border-ink-200/80 transition-all duration-[250ms] ease-in-out ${
          collapsed ? 'justify-center px-3' : 'justify-between px-4'
        }`}
      >
        <div className={`flex items-center min-w-0 ${collapsed ? 'gap-0' : 'gap-2.5'}`}>
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-grad-fusion text-white shadow-sm shrink-0 ring-1 ring-inset ring-white/50">
            <Cross className="h-4 w-4 drop-shadow-sm" strokeWidth={3} />
          </div>
          <div
            className={`sidebar-label-fade overflow-hidden whitespace-nowrap leading-tight ${
              collapsed ? 'max-w-0 opacity-0 pointer-events-none' : 'max-w-[164px] opacity-100'
            }`}
            aria-hidden={collapsed}
          >
            <p className="text-[16px] font-bold tracking-tight text-ink-900">
              MedStock <span className="text-brand-600">AI</span>
            </p>
            <p className="max-w-[152px] truncate text-[11px] text-ink-500">
              {user?.hospital?.name || 'Platform Administration'}
            </p>
          </div>
        </div>

        {/* Desktop expand / collapse / pin control inside expanded header */}
        {!isMobile && !collapsed && (
          <button
            type="button"
            onClick={onTogglePin}
            aria-label={toggleLabel}
            aria-pressed={!pinnedCollapsed}
            title={toggleLabel}
            className={`shrink-0 rounded-lg p-1.5 transition duration-150 ${
              hoverExpanded
                ? 'bg-lavender-50 text-brand-700 ring-1 ring-inset ring-lavender-200 hover:bg-lavender-100'
                : 'text-ink-400 hover:bg-lavender-50 hover:text-brand-700'
            }`}
          >
            {hoverExpanded ? (
              <Pin className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        )}

        {/* Mobile drawer close button */}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="rounded-lg p-1.5 text-ink-500 hover:bg-lavender-50 hover:text-ink-900 md:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Edge pill toggle button visible when collapsed for quick click-to-expand */}
      {!isMobile && collapsed && (
        <button
          type="button"
          onClick={onTogglePin}
          aria-label="Expand sidebar"
          aria-pressed={false}
          title="Expand sidebar"
          className="absolute -right-3 top-[52px] z-40 flex h-6 w-6 items-center justify-center rounded-full border border-lavender-200 bg-white text-brand-600 shadow-sm transition duration-150 hover:border-brand-300 hover:bg-lavender-50 hover:text-brand-800"
        >
          <PanelLeftOpen className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Navigation Groups */}
      <nav
        aria-label="Sidebar navigation"
        className="flex-1 overflow-x-hidden overflow-y-auto px-3 py-3"
      >
        {groups.map((group, gi) => (
          <div
            key={group.title}
            className={gi > 0 ? 'mt-3 border-t border-ink-100 pt-3' : ''}
          >
            <p
              aria-hidden={collapsed}
              className={`sidebar-label-fade h-5 mb-1 overflow-hidden whitespace-nowrap px-3 text-[10.5px] font-semibold uppercase tracking-wider text-ink-400 ${
                collapsed ? 'opacity-0 select-none' : 'opacity-100'
              }`}
            >
              {group.title}
            </p>
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end ?? true}
                onClick={onNavigate}
                aria-label={item.label}
                title={collapsed ? item.label : undefined}
                onMouseEnter={(e) => showTooltip(e, item)}
                onMouseLeave={hideTooltip}
                onFocus={(e) => showTooltip(e, item)}
                onBlur={hideTooltip}
                className={({ isActive }) =>
                  `group relative mb-0.5 flex h-10 items-center rounded-lg text-[13.5px] font-medium transition-colors duration-150 ${
                    collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                  } ${
                    isActive
                      ? 'bg-grad-lavender-soft text-brand-800 font-semibold ring-1 ring-inset ring-lavender-200 shadow-sm'
                      : 'text-ink-600 hover:bg-lavender-50/70 hover:text-ink-900'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <span
                        className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-grad-lavender"
                        aria-hidden="true"
                      />
                    )}
                    <item.icon
                      className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                        isActive ? 'text-brand-600' : 'text-ink-400 group-hover:text-brand-500'
                      }`}
                    />
                    <span
                      className={`sidebar-label-fade overflow-hidden whitespace-nowrap ${
                        collapsed ? 'max-w-0 opacity-0' : 'flex-1 max-w-[165px] opacity-100 truncate'
                      }`}
                    >
                      {item.label}
                    </span>
                    {item.badge && !collapsed && (
                      <span className="shrink-0 rounded-md bg-blossom-50 px-1.5 py-0.5 text-[10px] font-bold leading-none text-blossom-700 ring-1 ring-inset ring-blossom-200">
                        {item.badge}
                      </span>
                    )}
                    {item.badge && collapsed && (
                      <span
                        className="absolute right-2 top-2 h-2 w-2 rounded-full bg-blossom-400 ring-2 ring-white"
                        aria-hidden="true"
                      />
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      {/* Sidebar Footer */}
      <div
        className={`flex h-12 shrink-0 items-center border-t border-ink-200/80 bg-white/70 text-[11px] font-medium text-ink-500 transition-all duration-[250ms] ease-in-out ${
          collapsed ? 'justify-center px-3' : 'justify-between px-4'
        }`}
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full bg-grad-fusion" />
          <span
            className={`sidebar-label-fade overflow-hidden whitespace-nowrap ${
              collapsed ? 'max-w-0 opacity-0' : 'max-w-[160px] truncate opacity-100'
            }`}
          >
            {ROLE_LABELS[role] || 'Staff'} workspace
          </span>
        </span>
        {!isMobile && !collapsed && (
          <button
            type="button"
            onClick={onTogglePin}
            className="shrink-0 text-[10.5px] font-semibold text-brand-600 hover:text-brand-800"
            title={hoverExpanded ? 'Keep sidebar open' : 'Collapse to icons'}
          >
            {hoverExpanded ? 'Pin' : 'Hide'}
          </button>
        )}
      </div>

      {/* Portal Tooltip so overflow-y-auto never clips collapsed labels */}
      {!isMobile && collapsed && <SidebarTooltip tooltip={tooltip} />}
    </div>
  );
}

function Topbar({ onMenu }) {
  const { user, logout, role, isSuper } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();

  const [unread, setUnread] = useState(0);
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [recentNotifs, setRecentNotifs] = useState([]);
  const [selectedNotif, setSelectedNotif] = useState(null);

  // Poll the unread-notification count and quick panel list
  const loadUnread = () => {
    if (isSuper) return;
    api
      .get('/notifications/unread-count')
      .then((r) => setUnread(r.data.data.unread))
      .catch(() => {});
  };

  const loadPanelItems = () => {
    if (isSuper) return;
    api
      .get('/notifications?limit=8')
      .then((r) => setRecentNotifs(r.data.data.items || []))
      .catch(() => {});
  };

  useEffect(() => {
    loadUnread();
    const t = setInterval(loadUnread, 30000);
    return () => clearInterval(t);
  }, [loc.pathname, isSuper]);

  const togglePanel = () => {
    if (!panelOpen) {
      loadPanelItems();
    }
    setPanelOpen((p) => !p);
  };

  const search = (e) => {
    e.preventDefault();
    navigate(`/medicines?search=${encodeURIComponent(q.trim())}`);
    setQ('');
  };

  const markAllRead = async () => {
    try {
      await api.patch('/notifications/read-all');
      setUnread(0);
      setRecentNotifs((list) => list.map((n) => ({ ...n, isRead: true })));
    } catch {
      // ignore
    }
  };

  const initials = (user?.name || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 sm:gap-3 border-b border-ink-200 bg-white/92 px-3 sm:px-6 backdrop-blur lg:px-8">
      {mobileSearchOpen ? (
        <form onSubmit={(e) => { search(e); setMobileSearchOpen(false); }} className="flex flex-1 items-center gap-2 sm:hidden animate-in fade-in">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search medicines, generic names…"
              className="input bg-ink-50 pl-9 py-1.5 text-sm w-full"
              aria-label="Search medicines"
            />
          </div>
          <button type="button" onClick={() => setMobileSearchOpen(false)} className="btn btn-ghost !p-2" aria-label="Close search">
            <X className="h-5 w-5 text-ink-600" />
          </button>
        </form>
      ) : (
        <>
          <button className="btn btn-ghost !p-2 md:hidden" onClick={onMenu} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>

          {role === 'pharmacist' || role === 'hospital_admin' ? (
            <>
              <form onSubmit={search} className="relative hidden max-w-md flex-1 sm:block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search medicines, generic names, barcodes…"
                  className="input h-9 min-h-[36px] bg-ink-50/75 pl-9 text-[13px] focus:bg-white"
                  aria-label="Search medicines"
                />
              </form>
              <button
                type="button"
                onClick={() => setMobileSearchOpen(true)}
                className="btn btn-ghost !p-2 sm:hidden text-ink-600 hover:text-ink-900"
                aria-label="Search medicines"
              >
                <Search className="h-5 w-5" />
              </button>
            </>
          ) : (
            <div className="flex-1" />
          )}

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <p className="mr-2 hidden text-[13px] font-medium text-ink-500 xl:block whitespace-nowrap">
              {new Date().toLocaleDateString('en-IN', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
              })}
            </p>

            {/* Notifications Icon & Dropdown Panel */}
            {!isSuper && (
              <div className="relative">
            <button
                onClick={togglePanel}
                className={`btn btn-ghost relative !p-2 hover:bg-ice-50 hover:text-info-700 ${panelOpen ? 'bg-lavender-50 text-brand-700' : ''}`}
                aria-label="Notifications Panel"
              >
                <Bell className="h-[18px] w-[18px]" />
                {unread > 0 && (
                  <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-danger-500 px-1 text-[10px] font-bold text-white ring-2 ring-white tabular-nums">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </button>

                {/* Notification Dropdown Panel */}
                {panelOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setPanelOpen(false)} />
                    <div className="fixed left-3 right-3 top-16 z-30 mt-2 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:w-96 rounded-xl border border-ink-200/80 bg-white p-0 shadow-dropdown animate-in fade-in zoom-in-95">
                  <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <p className="font-bold text-ink-900">Notifications</p>
                      {unread > 0 && <Badge tone="red">{unread} unread</Badge>}
                    </div>
                    {unread > 0 && (
                      <button
                        onClick={markAllRead}
                        className="text-xs font-semibold text-brand-600 hover:text-brand-800 flex items-center gap-1"
                      >
                        <CheckCheck className="h-3.5 w-3.5" /> Mark read
                      </button>
                    )}
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-ink-100">
                    {recentNotifs.length === 0 ? (
                      <p className="p-6 text-center text-xs text-ink-500">No notifications found.</p>
                    ) : (
                      recentNotifs.map((n) => {
                        const Icon = ICON_MAP[n.type] || Bell;
                        return (
                          <div
                            key={n._id}
                            onClick={() => {
                              setSelectedNotif(n);
                              setPanelOpen(false);
                            }}
                            className={`flex cursor-pointer items-start gap-3 p-3 transition hover:bg-ink-50 ${
                              n.isRead ? '' : 'bg-brand-50/40'
                            }`}
                          >
                            <div
                              className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                n.severity === 'critical'
                                  ? 'bg-red-100 text-red-600'
                                  : n.severity === 'warning'
                                  ? 'bg-amber-100 text-amber-700'
                                  : 'bg-brand-50 text-brand-600'
                              }`}
                            >
                              <Icon className="h-4 w-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p
                                className={`text-xs ${
                                  n.isRead ? 'font-medium text-ink-700' : 'font-bold text-ink-950'
                                } truncate`}
                              >
                                {n.title}
                              </p>
                              <p className="line-clamp-2 text-[11px] text-ink-500">{n.message}</p>
                              <span className="mt-1 block text-[10px] text-ink-400">
                                {fmtDateTime(n.createdAt)}
                              </span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="border-t border-ink-100 bg-ink-50/50 p-2 text-center">
                    <button
                      onClick={() => {
                        setPanelOpen(false);
                        navigate('/notifications');
                      }}
                      className="text-xs font-semibold text-brand-700 hover:underline inline-flex items-center gap-1"
                    >
                      View all notifications in tab <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* User Account Menu */}
        <div className="relative border-l border-ink-200 pl-1.5 sm:pl-2.5 ml-0.5">
          <button
            onClick={() => setMenu((m) => !m)}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition hover:bg-lavender-50/80"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-grad-fusion-soft text-xs font-bold text-brand-800 ring-1 ring-inset ring-lavender-200">
              {initials}
            </span>
            <span className="hidden text-left leading-tight sm:block">
              <span className="block max-w-[132px] truncate text-[13px] font-semibold text-ink-900">{user.name}</span>
              <span className="block text-[11px] text-ink-500">{ROLE_LABELS[role]}</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-ink-400" />
          </button>
          {menu && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
              <div className="absolute right-0 z-20 mt-2 w-60 max-w-[calc(100vw-2rem)] rounded-xl border border-lavender-200/80 bg-white p-1.5 shadow-dropdown animate-in fade-in zoom-in-95">
                <div className="mb-1 border-b border-ink-100 px-3 py-2">
                  <p className="truncate text-[13px] font-semibold text-ink-900">{user.name}</p>
                  <p className="truncate text-[11.5px] text-ink-500">{user.email}</p>
                  {user?.hospital?.name && (
                    <p className="mt-0.5 truncate text-[11px] font-medium text-brand-600">{user.hospital.name}</p>
                  )}
                </div>
                <button
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-medium text-ink-700 transition hover:bg-lavender-50 hover:text-brand-800"
                  onClick={() => {
                    setMenu(false);
                    navigate('/profile');
                  }}
                >
                  <UserCog className="h-4 w-4 text-brand-500" /> Profile &amp; settings
                </button>
                <button
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-medium text-danger-600 transition hover:bg-danger-50"
                  onClick={() => {
                    logout();
                    navigate('/login');
                  }}
                >
                  <LogOut className="h-4 w-4" /> Log out
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      </>
      )}

      {/* Centered Notification Details Modal Overlay when clicked from Panel */}
      {selectedNotif && (
        <NotificationDetailModal
          notification={selectedNotif}
          open={!!selectedNotif}
          onClose={() => setSelectedNotif(null)}
          onMarkRead={async (notif) => {
            try {
              await api.patch(`/notifications/${notif._id}/read`);
              setUnread((u) => Math.max(0, u - 1));
              setRecentNotifs((list) =>
                list.map((item) => (item._id === notif._id ? { ...item, isRead: true } : item))
              );
            } catch {
              // ignore
            }
            setSelectedNotif(null);
          }}
        />
      )}
    </header>
  );
}

export default function Layout() {
  const viewportMode = useViewportMode();
  const canHover = useCanHover();
  const [open, setOpen] = useState(false);

  // Desktop (>=1200px): user preference persisted in localStorage
  const [desktopPinnedCollapsed, setDesktopPinnedCollapsed] = useState(readSidebarPreference);
  // Tablet (768px-1199px): defaults to collapsed icon-only navigation; allow manual expand
  const [tabletExpanded, setTabletExpanded] = useState(false);

  const [isHovered, setIsHovered] = useState(false);
  const [suppressHover, setSuppressHover] = useState(false);

  // Close mobile drawer automatically when resizing to tablet/desktop
  useEffect(() => {
    if (viewportMode !== 'mobile' && open) {
      setOpen(false);
    }
    if (viewportMode === 'mobile') {
      setIsHovered(false);
      setSuppressHover(false);
    }
  }, [viewportMode, open]);

  // Reset tablet expansion back to collapsed default when transitioning into tablet range
  useEffect(() => {
    if (viewportMode === 'tablet') {
      setTabletExpanded(false);
      setIsHovered(false);
      setSuppressHover(false);
    }
  }, [viewportMode]);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const pinnedCollapsed =
    viewportMode === 'tablet' ? !tabletExpanded : desktopPinnedCollapsed;
  const allowHoverExpand =
    viewportMode !== 'mobile' && canHover && pinnedCollapsed && !suppressHover;
  const hoverExpanded = allowHoverExpand && isHovered;
  const visuallyCollapsed = pinnedCollapsed && !hoverExpanded;

  const togglePin = useCallback(() => {
    if (viewportMode === 'tablet') {
      setTabletExpanded((prev) => {
        const next = !prev;
        setIsHovered(false);
        setSuppressHover(!next);
        return next;
      });
      return;
    }

    setDesktopPinnedCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      if (next) {
        // Explicitly collapsed — retract immediately even while cursor stays inside aside
        setIsHovered(false);
        setSuppressHover(true);
      } else {
        // Explicitly pinned open
        setIsHovered(false);
        setSuppressHover(false);
      }
      return next;
    });
  }, [viewportMode]);

  const handleMouseEnter = () => {
    if (viewportMode !== 'mobile' && canHover && pinnedCollapsed && !suppressHover) {
      setIsHovered(true);
    }
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    setSuppressHover(false);
  };

  const sidebarWidth = visuallyCollapsed
    ? 'var(--sidebar-width-collapsed)'
    : 'var(--sidebar-width-expanded)';

  return (
    <div className="flex min-h-screen w-full overflow-x-clip">
      {/* Desktop (>=1200px) & Tablet (768px-1199px) Push Sidebar — stays in flex flow, NEVER overlaps content */}
      <aside
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        style={{ width: sidebarWidth, minWidth: sidebarWidth }}
        className="sidebar-shell sticky top-0 z-40 hidden h-screen shrink-0 md:block"
      >
        <Sidebar
          collapsed={visuallyCollapsed}
          hoverExpanded={hoverExpanded}
          pinnedCollapsed={pinnedCollapsed}
          onTogglePin={togglePin}
        />
      </aside>

      {/* Mobile (<768px) Slide-out Drawer — never uses desktop hover or icon-only collapse */}
      {open && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="fixed inset-0 bg-[#28283D]/35 backdrop-blur-[2px] animate-in fade-in"
            onClick={() => setOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 flex h-full w-[250px] max-w-[85vw] flex-col shadow-pop animate-in slide-in-from-left">
            <Sidebar
              isMobile
              collapsed={false}
              onNavigate={() => setOpen(false)}
              onClose={() => setOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main content flex column — automatically resizes to fill remaining width */}
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onMenu={() => setOpen(true)} />
        <main className="mx-auto w-full max-w-[1400px] min-w-0 flex-1 px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
          <Outlet />
        </main>
      </div>

      {/* Global High Priority & Critical Emergency Alert Popup Overlay */}
      <HighPriorityAlertModal />
    </div>
  );
}
