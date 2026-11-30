import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  Cross,
  LogOut,
  Menu,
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

function Sidebar({ onNavigate, onClose }) {
  const { role, user, settings } = useAuth();
  const groups = navForRole(role);
  return (
    <div className="flex h-full flex-col bg-ink-950 text-ink-300">
      <div className="flex items-center justify-between px-5 py-5 border-b border-white/5 lg:border-none">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white shrink-0">
            <Cross className="h-5 w-5" strokeWidth={3} />
          </div>
          <div className="leading-tight">
            <p className="text-[17px] font-extrabold tracking-tight text-white">
              MedStock <span className="text-teal-400">AI</span>
            </p>
            <p className="max-w-[150px] truncate text-[11px] text-ink-400">
              {user?.hospital?.name || 'All hospitals'}
            </p>
          </div>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Close navigation"
            className="rounded-lg p-1.5 text-ink-400 hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 pb-6 pt-2">
        {groups.map((group) => (
          <div key={group.title}>
            <p className="mb-1.5 px-3 text-[11px] font-semibold text-ink-500">{group.title}</p>
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end ?? true}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `group mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive ? 'bg-brand-600 text-white shadow-sm' : 'hover:bg-white/5 hover:text-white'
                  }`
                }
              >
                <item.icon className="h-[18px] w-[18px] shrink-0" />
                <span className="flex-1">{item.label}</span>
                {item.badge && (
                  <span className="rounded bg-teal-400/20 px-1.5 text-[10px] font-bold text-teal-300">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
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

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 sm:gap-3 border-b border-ink-100 bg-white/90 px-3 sm:px-6 backdrop-blur lg:px-8">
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
          <button className="btn btn-ghost !p-2 lg:hidden" onClick={onMenu} aria-label="Open menu">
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
                  className="input bg-ink-50 pl-9"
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
            <p className="mr-2 hidden text-sm font-medium text-ink-500 md:block">
              {new Date().toLocaleDateString('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
            </p>

            {/* Notifications Icon & Dropdown Panel */}
            {!isSuper && (
              <div className="relative">
                <button
                  onClick={togglePanel}
                  className={`btn btn-ghost relative !p-2 ${panelOpen ? 'bg-ink-100' : ''}`}
                  aria-label="Notifications Panel"
                >
                  <Bell className="h-5 w-5 text-ink-700" />
                  {unread > 0 && (
                    <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                      {unread > 99 ? '99+' : unread}
                    </span>
                  )}
                </button>

                {/* Notification Dropdown Panel */}
                {panelOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setPanelOpen(false)} />
                    <div className="fixed left-3 right-3 top-16 z-30 mt-2 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:w-96 rounded-2xl border border-ink-100 bg-white p-0 shadow-pop animate-in fade-in zoom-in-95">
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
        <div className="relative">
          <button
            onClick={() => setMenu((m) => !m)}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-ink-100"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-100 text-sm font-bold text-teal-700">
              {user.name.slice(0, 1)}
            </span>
            <span className="hidden text-left leading-tight sm:block">
              <span className="block text-sm font-semibold text-ink-800">{user.name}</span>
              <span className="block text-[11px] text-ink-500">{ROLE_LABELS[role]}</span>
            </span>
            <ChevronDown className="h-4 w-4 text-ink-400" />
          </button>
          {menu && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
              <div className="absolute right-0 z-20 mt-2 w-52 max-w-[calc(100vw-2rem)] rounded-xl border border-ink-100 bg-white p-1.5 shadow-pop animate-in fade-in">
                <button
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-ink-50"
                  onClick={() => {
                    setMenu(false);
                    navigate('/profile');
                  }}
                >
                  <UserCog className="h-4 w-4" /> Profile & settings
                </button>
                <button
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50"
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
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">
        <Sidebar />
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="fixed inset-0 bg-ink-950/60 backdrop-blur-xs transition-opacity" onClick={() => setOpen(false)} />
          <div className="fixed inset-y-0 left-0 flex h-full w-72 max-w-[85vw] flex-col shadow-2xl animate-in slide-in-from-left duration-200">
            <Sidebar onNavigate={() => setOpen(false)} onClose={() => setOpen(false)} />
          </div>
        </div>
      )}
      <div className="lg:pl-64">
        <Topbar onMenu={() => setOpen(true)} />
        <main className="mx-auto max-w-[1400px] px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
          <Outlet />
        </main>
      </div>

      {/* Global High Priority & Critical Emergency Alert Popup Overlay */}
      <HighPriorityAlertModal />
    </div>
  );
}
