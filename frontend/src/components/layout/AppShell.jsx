import {
  Award,
  Bell,
  BriefcaseMedical,
  CalendarCheck2,
  CheckCheck,
  ClipboardCheck,
  ClipboardList,
  LogOut,
  MessageSquare,
  Scale,
  Search,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import { useWebSocket } from '../../context/useWebSocket';
import { formatDhakaChatTime } from '../../utils/dhakaTime';
import { BrandLogo } from '../ui/BrandLogo';
import { ConnectionBanner } from '../ui/ConnectionBanner';
import { StatusBadge } from '../ui/StatusBadge';

const MAX_NOTIFICATION_HISTORY = 30;
const MAX_VISIBLE_TOASTS = 3;
const TOAST_AUTO_DISMISS_MS = 8000;

function safeDecodePathname(pathname) {
  try {
    return decodeURIComponent(pathname || '');
  } catch {
    return pathname || '';
  }
}

const NAV_BY_ROLE = {
  CUSTOMER: [
    { to: '/customer/feed', label: 'Feed', Icon: Search },
    { to: '/customer/chats', label: 'Chats', Icon: MessageSquare },
    { to: '/customer/hires', label: 'My Hires', Icon: BriefcaseMedical },
    { to: '/customer/profile', label: 'Profile', Icon: UserCircle2 },
  ],
  CARETAKER: [
    { to: '/caretaker/requests', label: 'Requests', Icon: ClipboardList },
    { to: '/caretaker/chats', label: 'Chats', Icon: MessageSquare },
    { to: '/caretaker/bookings', label: 'Bookings', Icon: CalendarCheck2 },
    { to: '/caretaker/profile', label: 'Profile', Icon: UserCircle2 },
  ],
  ADMIN: [
    { to: '/admin/applications', label: 'Applications', Icon: ClipboardCheck },
    { to: '/admin/certifications', label: 'Certifications', Icon: Award },
    { to: '/admin/disputes', label: 'Disputes', Icon: Scale },
    { to: '/admin/users', label: 'Users', Icon: Users },
  ],
};

export function AppShell() {
  const { user, logout, refreshUser } = useAuth();
  const { subscribe } = useWebSocket();
  const location = useLocation();
  const userId = user?.id ?? null;
  const userRole = user?.role ?? null;
  const navItems = NAV_BY_ROLE[userRole] || [];

  const [toasts, setToasts] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const pathnameRef = useRef(location.pathname);
  const bellContainerRef = useRef(null);
  const nextNotifIdRef = useRef(1);
  const toastTimersRef = useRef(new Map());
  const baseTitleRef = useRef(
    typeof document !== 'undefined' && document.title ? document.title : 'CareBridge'
  );

  useEffect(() => {
    pathnameRef.current = location.pathname;
    const decodedPath = safeDecodePathname(location.pathname);

    // Automatically mark notifications for the room/dispute the user just opened as read
    setNotifications((prev) => {
      let changed = false;
      const next = prev.map((item) => {
        if (item.read) {
          return item;
        }
        const matchesRoom =
          item.roomId &&
          (decodedPath.endsWith(`/${item.roomId}`) ||
            location.pathname.includes(encodeURIComponent(item.roomId)));
        const matchesDispute =
          item.contractId &&
          item.isDispute &&
          decodedPath.endsWith(`/disputes/${item.contractId}`);
        if (matchesRoom || matchesDispute) {
          changed = true;
          return { ...item, read: true };
        }
        return item;
      });
      return changed ? next : prev;
    });
  }, [location.pathname]);

  const dismissToast = useCallback((toastId) => {
    const timer = toastTimersRef.current.get(toastId);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(toastId);
    }
    setToasts((prev) => prev.filter((item) => item.id !== toastId));
  }, []);

  const pushNotification = useCallback(
    (item) => {
      const id = `${Date.now()}-${nextNotifIdRef.current++}`;
      const record = {
        id,
        createdAt: item.createdAt || new Date().toISOString(),
        read: false,
        ...item,
      };

      setNotifications((prev) => [record, ...prev].slice(0, MAX_NOTIFICATION_HISTORY));
      setToasts((prev) => [record, ...prev].slice(0, MAX_VISIBLE_TOASTS));

      const timer = setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, TOAST_AUTO_DISMISS_MS);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // Reset notifications when switching accounts or logging out
  useEffect(() => {
    setNotifications([]);
    setToasts([]);
    setDrawerOpen(false);
  }, [userId]);

  useEffect(() => {
    if (!userId || !userRole) {
      return undefined;
    }

    const cleanups = [];

    // Private per-user notifications (new chat messages, contact unlocks, hire & dispute updates)
    cleanups.push(
      subscribe('/user/queue/notifications', (event) => {
        if (!event?.title) {
          return;
        }
        if (event.eventType === 'APPLICATION_APPROVED') {
          refreshUser().catch(() => {});
        }

        const currentPath = pathnameRef.current || '';
        const decodedPath = safeDecodePathname(currentPath);
        const isTabVisible =
          typeof document === 'undefined' || document.visibilityState === 'visible';

        // Suppress chat toast ONLY when the user is actively viewing that exact room in a visible tab
        const inSameChatRoom =
          event.eventType === 'NEW_CHAT_MESSAGE' &&
          event.roomId &&
          (decodedPath.endsWith(`/${event.roomId}`) ||
            currentPath.includes(encodeURIComponent(event.roomId)));

        if (inSameChatRoom && isTabVisible) {
          return;
        }

        // Suppress dispute chat toast ONLY when actively viewing that exact dispute room in a visible tab
        const inSameDisputeRoom =
          event.eventType === 'DISPUTE_NEW_MESSAGE' &&
          event.contractId &&
          decodedPath.endsWith(`/disputes/${event.contractId}`);

        if (inSameDisputeRoom && isTabVisible) {
          return;
        }

        const isDisputeEvent = [
          'PAYMENT_DISPUTED',
          'DISPUTE_ADMIN_JOINED',
          'DISPUTE_RESOLVED',
          'DISPUTE_NEW_MESSAGE',
        ].includes(event.eventType);

        let actionTo = null;
        let actionLabel = 'View';
        if (event.roomId) {
          const base = userRole === 'CUSTOMER' ? '/customer/chats' : '/caretaker/chats';
          actionTo = `${base}/${encodeURIComponent(event.roomId)}`;
          actionLabel = 'Open Chat';
        } else if (event.contractId && isDisputeEvent) {
          const base =
            userRole === 'ADMIN'
              ? '/admin/disputes'
              : userRole === 'CARETAKER'
                ? '/caretaker/disputes'
                : '/customer/disputes';
          actionTo = `${base}/${event.contractId}`;
          actionLabel = 'Open Dispute';
        } else if (event.contractId) {
          if (userRole === 'CUSTOMER') {
            actionTo = '/customer/hires';
            actionLabel =
              event.eventType === 'CONTRACT_COMPLETED_FEEDBACK_READY'
                ? 'Leave Feedback'
                : 'View Hires';
          } else if (event.eventType === 'HIRE_REQUESTED') {
            actionTo = '/caretaker/requests';
            actionLabel = 'Review Request';
          } else {
            actionTo = '/caretaker/bookings';
            actionLabel =
              event.eventType === 'CONTRACT_COMPLETED_FEEDBACK_READY'
                ? 'Leave Feedback'
                : 'View Bookings';
          }
        } else if (
          event.eventType === 'APPLICATION_APPROVED' ||
          event.eventType === 'CERTIFICATION_APPROVED'
        ) {
          actionTo = '/caretaker/profile';
        }

        pushNotification({
          eventType: event.eventType,
          roomId: event.roomId || null,
          contractId: event.contractId || null,
          isDispute: isDisputeEvent,
          isChat:
            event.eventType === 'NEW_CHAT_MESSAGE' || event.eventType === 'CONTACT_UNLOCKED',
          title: event.title,
          message: event.message,
          actionTo,
          actionLabel,
          createdAt: event.createdAt,
        });
      })
    );

    // Live Admin queue alerts across every Admin tab
    if (userRole === 'ADMIN') {
      cleanups.push(
        subscribe('/topic/admin/alerts', (event) => {
          if (!event?.title) {
            return;
          }
          const isCert = event.eventType === 'NEW_CERTIFICATION';
          const isDispute = event.eventType === 'PAYMENT_DISPUTE';
          pushNotification({
            eventType: event.eventType,
            contractId: isDispute ? event.entityId || null : null,
            isDispute,
            isChat: false,
            title: event.title,
            message: event.message,
            actionTo: isDispute
              ? event.entityId
                ? `/admin/disputes/${event.entityId}`
                : '/admin/disputes'
              : isCert
                ? '/admin/certifications'
                : '/admin/applications',
            actionLabel: isDispute ? 'Open Dispute' : isCert ? 'Review Cert' : 'Review App',
            createdAt: event.createdAt,
          });
        })
      );
    }

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [userId, userRole, subscribe, refreshUser, pushNotification]);

  const unreadCount = useMemo(
    () => notifications.reduce((count, item) => (item.read ? count : count + 1), 0),
    [notifications]
  );

  const unreadChatCount = useMemo(
    () =>
      notifications.reduce(
        (count, item) => (!item.read && item.isChat ? count + 1 : count),
        0
      ),
    [notifications]
  );

  // Reflect unread notifications in browser tab title for background tab awareness
  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const base = baseTitleRef.current;
    document.title = unreadCount > 0 ? `(${unreadCount}) ${base}` : base;
    return () => {
      document.title = base;
    };
  }, [unreadCount]);

  // Close notification popover on outside click or Escape key
  useEffect(() => {
    if (!drawerOpen) {
      return undefined;
    }
    function handlePointerDown(event) {
      if (bellContainerRef.current && !bellContainerRef.current.contains(event.target)) {
        setDrawerOpen(false);
      }
    }
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
      }
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [drawerOpen]);

  const markNotificationRead = useCallback((id) => {
    setNotifications((prev) =>
      prev.map((item) => (item.id === id ? { ...item, read: true } : item))
    );
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((item) => (item.read ? item : { ...item, read: true })));
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <BrandLogo />

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const NavIcon = item.Icon;
              const showChatBadge = item.label === 'Chats' && unreadChatCount > 0;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `relative inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors ${
                      isActive
                        ? 'bg-teal-50 text-teal-800'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`
                  }
                >
                  <NavIcon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                  {showChatBadge && (
                    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white">
                      {unreadChatCount > 9 ? '9+' : unreadChatCount}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <div className="hidden sm:block">
              <StatusBadge status={user?.role} />
            </div>

            <div className="relative" ref={bellContainerRef}>
              <button
                type="button"
                onClick={() => setDrawerOpen((prev) => !prev)}
                aria-label={
                  unreadCount > 0
                    ? `Notifications (${unreadCount} unread)`
                    : 'Notifications'
                }
                aria-expanded={drawerOpen}
                className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-200 text-slate-700 transition-colors hover:bg-slate-100"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {drawerOpen && (
                <div
                  role="dialog"
                  aria-label="Recent notifications"
                  className="fixed inset-x-3 top-16 z-50 max-h-[70dvh] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-13 sm:w-96"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold text-slate-900">Notifications</h2>
                      {unreadCount > 0 && (
                        <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-bold text-teal-800">
                          {unreadCount} new
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={markAllRead}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-teal-700 hover:bg-teal-50"
                        >
                          <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Read all</span>
                        </button>
                      )}
                      {notifications.length > 0 && (
                        <button
                          type="button"
                          onClick={clearNotifications}
                          className="inline-flex min-h-[36px] items-center rounded-lg px-2 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="max-h-[55dvh] divide-y divide-slate-100 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-slate-500">
                        No notifications yet. New messages, hire requests, and alerts will appear
                        here in real time.
                      </div>
                    ) : (
                      notifications.map((item) => (
                        <div
                          key={item.id}
                          className={`flex items-start justify-between gap-3 px-4 py-3 text-sm transition-colors ${
                            item.read ? 'bg-white' : 'bg-teal-50/60'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              {!item.read && (
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full bg-teal-600"
                                  aria-hidden="true"
                                />
                              )}
                              <p className="truncate text-xs font-bold text-slate-900">
                                {item.title}
                              </p>
                            </div>
                            {item.message && (
                              <p className="line-clamp-2 text-xs text-slate-600">{item.message}</p>
                            )}
                            <p className="text-[10px] font-medium text-slate-400">
                              {formatDhakaChatTime(item.createdAt)}
                            </p>
                          </div>

                          {item.actionTo && (
                            <Link
                              to={item.actionTo}
                              onClick={() => {
                                markNotificationRead(item.id);
                                dismissToast(item.id);
                                setDrawerOpen(false);
                              }}
                              className="inline-flex min-h-[36px] shrink-0 items-center rounded-lg bg-teal-700 px-2.5 text-xs font-bold text-white hover:bg-teal-800"
                            >
                              {item.actionLabel}
                            </Link>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={logout}
              aria-label="Log out"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Log out</span>
            </button>
          </div>
        </div>
        <ConnectionBanner />
      </header>

      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed inset-x-3 top-18 z-50 flex flex-col gap-2 sm:inset-x-auto sm:right-4 sm:w-96"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role="status"
              className="pointer-events-auto flex items-start justify-between gap-3 rounded-2xl border border-teal-300 bg-white px-4 py-3 text-sm text-slate-900 shadow-lg ring-1 ring-teal-700/10"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-100 text-teal-800">
                  <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-bold text-slate-900">{toast.title}</p>
                  {toast.message && (
                    <p className="line-clamp-2 text-xs text-slate-600">{toast.message}</p>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {toast.actionTo && (
                  <Link
                    to={toast.actionTo}
                    onClick={() => {
                      markNotificationRead(toast.id);
                      dismissToast(toast.id);
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-lg bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
                  >
                    {toast.actionLabel}
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-24 pt-5 md:pb-10">
        <Outlet />
      </main>

      <nav
        aria-label="Mobile navigation"
        className="safe-bottom-nav fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur md:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4 gap-1 px-2 pt-1.5">
          {navItems.map((item) => {
            const NavIcon = item.Icon;
            const showChatBadge = item.label === 'Chats' && unreadChatCount > 0;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-semibold transition-colors ${
                    isActive ? 'bg-teal-50 text-teal-800' : 'text-slate-500 hover:text-slate-800'
                  }`
                }
              >
                <span className="relative">
                  <NavIcon className="h-5 w-5" aria-hidden="true" />
                  {showChatBadge && (
                    <span className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                      {unreadChatCount > 9 ? '9+' : unreadChatCount}
                    </span>
                  )}
                </span>
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
