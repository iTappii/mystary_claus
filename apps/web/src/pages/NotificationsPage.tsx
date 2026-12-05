import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bell, CheckCheck } from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';
import { NotificationsSkeleton } from '../components/Skeleton';
import { getDateLocale } from '../lib/i18n';
import { triggerHaptic } from '../lib/telegram';

export function NotificationsPage() {
  const { t, i18n } = useTranslation();
  const { notifications, unreadCount, loading, markRead, markAllRead } = useNotifications();
  const dateLocale = getDateLocale(i18n.language);

  if (loading && notifications.length === 0) {
    return <NotificationsSkeleton />;
  }

  const handleMarkRead = (id: string, isRead: boolean) => {
    if (!isRead) {
      triggerHaptic('selection');
      void markRead(id);
    }
  };

  const handleMarkAllRead = () => {
    triggerHaptic('success');
    void markAllRead();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-festive-gold" />
          <h1 className="text-xl font-extrabold text-white">
            {t('notifications.title')} {unreadCount > 0 ? `(${unreadCount})` : ''}
          </h1>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-winter-800/80 px-3 py-1.5 text-xs font-semibold text-festive-gold transition hover:bg-winter-700"
          >
            <CheckCheck className="h-4 w-4" />
            <span>{t('notifications.markAllRead')}</span>
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="glass-card rounded-3xl p-8 text-center">
          <p aria-hidden="true" className="text-3xl">
            🔔
          </p>
          <p className="mt-2 text-sm text-slate-300">{t('notifications.emptyTitle')}</p>
          <p className="mt-1 text-xs text-slate-400">{t('notifications.emptyDesc')}</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {notifications.map((n) => {
            const cardClasses = `glass-card block w-full rounded-2xl p-4 text-left transition hover:border-festive-gold/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-festive-gold/60 ${
              n.isRead ? 'opacity-75' : 'border-festive-gold/45 bg-winter-800/90'
            }`;

            const content = (
              <>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-white">{n.title}</p>
                  {!n.isRead && (
                    <span
                      aria-hidden="true"
                      className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-festive-red"
                    />
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-300">{n.body}</p>
                <p className="mt-2 text-[10px] text-slate-400">
                  {new Date(n.createdAt).toLocaleString(dateLocale)}
                </p>
              </>
            );

            return n.linkUrl ? (
              <Link
                key={n.id}
                to={n.linkUrl}
                onClick={() => handleMarkRead(n.id, n.isRead)}
                className={cardClasses}
              >
                {content}
              </Link>
            ) : (
              <button
                key={n.id}
                type="button"
                onClick={() => handleMarkRead(n.id, n.isRead)}
                className={cardClasses}
              >
                {content}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
