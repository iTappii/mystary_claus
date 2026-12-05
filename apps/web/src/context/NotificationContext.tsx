import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';
import { connectSocket, disconnectSocket } from '../lib/socket';
import { useAuth } from './AuthContext';

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

export type AppNotification = NotificationItem;

interface NotificationContextValue {
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  socket: Socket | null;
  lastNotification: NotificationItem | null;
  activeToast: NotificationItem | null;
  dismissToast: () => void;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [lastNotification, setLastNotification] = useState<NotificationItem | null>(null);
  const [activeToast, setActiveToast] = useState<NotificationItem | null>(null);

  const seenIdsRef = useRef<Set<string>>(new Set());
  const notificationsRef = useRef<NotificationItem[]>([]);
  const toastTimerRef = useRef<number | null>(null);
  const lastRefreshAtRef = useRef<number>(0);

  useEffect(() => {
    notificationsRef.current = notifications;
  }, [notifications]);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback(() => {
    clearToastTimer();
    setActiveToast(null);
  }, [clearToastTimer]);

  const refresh = useCallback(async () => {
    if (!user) {
      seenIdsRef.current.clear();
      notificationsRef.current = [];
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return;
    }

    lastRefreshAtRef.current = Date.now();
    setLoading(true);
    try {
      const res = await apiRequest<{
        unreadCount: number;
        notifications: NotificationItem[];
      }>('/api/notifications');
      seenIdsRef.current = new Set(res.notifications.map((n) => n.id));
      notificationsRef.current = res.notifications;
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // Ignore transient errors
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      clearToastTimer();
      disconnectSocket();
      seenIdsRef.current.clear();
      notificationsRef.current = [];
      setSocket(null);
      setNotifications([]);
      setUnreadCount(0);
      setLastNotification(null);
      setActiveToast(null);
      setLoading(false);
      return;
    }

    void refresh();
    const sock = connectSocket();
    setSocket(sock);

    const handleConnect = () => {
      // Resync missed notifications after reconnect (or if initial fetch failed while offline)
      if (Date.now() - lastRefreshAtRef.current > 2000) {
        void refresh();
      }
    };

    const handleNewNotification = (item: NotificationItem) => {
      const alreadySeen = seenIdsRef.current.has(item.id);
      seenIdsRef.current.add(item.id);

      notificationsRef.current = [
        item,
        ...notificationsRef.current.filter((n) => n.id !== item.id),
      ];
      setNotifications((prev) => [item, ...prev.filter((n) => n.id !== item.id)]);
      if (!alreadySeen && !item.isRead) {
        setUnreadCount((c) => c + 1);
      }

      setLastNotification(item);
      clearToastTimer();
      setActiveToast(item);
      toastTimerRef.current = window.setTimeout(() => {
        toastTimerRef.current = null;
        setActiveToast((curr) => (curr?.id === item.id ? null : curr));
      }, 6000);
    };

    sock.on('connect', handleConnect);
    sock.on('notification:new', handleNewNotification);
    return () => {
      sock.off('connect', handleConnect);
      sock.off('notification:new', handleNewNotification);
      clearToastTimer();
    };
  }, [user, refresh, clearToastTimer]);

  const markRead = useCallback(async (id: string) => {
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
      const wasUnread = notificationsRef.current.some((n) => n.id === id && !n.isRead);
      notificationsRef.current = notificationsRef.current.map((n) =>
        n.id === id ? { ...n, isRead: true } : n,
      );
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      if (wasUnread) {
        setUnreadCount((c) => Math.max(0, c - 1));
      }
    } catch {
      // Never propagate unhandled rejection from read status sync
    }
  }, []);

  const markAllRead = useCallback(async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'PATCH' });
      notificationsRef.current = notificationsRef.current.map((n) => ({ ...n, isRead: true }));
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // Never propagate unhandled rejection from read status sync
    }
  }, []);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        loading,
        socket,
        lastNotification,
        activeToast,
        dismissToast,
        refresh,
        markRead,
        markAllRead,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used inside NotificationProvider');
  return ctx;
}
