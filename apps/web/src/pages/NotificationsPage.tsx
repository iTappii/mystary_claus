import { Link } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';

export function NotificationsPage() {
  const { notifications, unreadCount, markRead, markAllRead } = useNotifications();

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-festive-gold" />
          <h1 className="text-xl font-extrabold text-white">
            Уведомления {unreadCount > 0 ? `(${unreadCount})` : ''}
          </h1>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void markAllRead()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-winter-800/80 px-3 py-1.5 text-xs font-semibold text-festive-gold hover:bg-winter-700"
          >
            <CheckCheck className="h-4 w-4" />
            <span>Прочитать все</span>
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="glass-card rounded-3xl p-8 text-center">
          <p className="text-3xl">🔔</p>
          <p className="mt-2 text-sm text-slate-300">Пока уведомлений нет</p>
          <p className="mt-1 text-xs text-slate-400">
            Сюда придут сообщения о жеребьёвке, чатах с Тайным Сантой и доставке подарков.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {notifications.map((n) => {
            const card = (
              <div
                onClick={() => {
                  if (!n.isRead) void markRead(n.id);
                }}
                className={`glass-card rounded-2xl p-4 transition hover:border-festive-gold/40 ${
                  n.isRead ? 'opacity-75' : 'border-festive-gold/45 bg-winter-800/90'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-white">{n.title}</p>
                  {!n.isRead && (
                    <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-festive-red" />
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-300">{n.body}</p>
                <p className="mt-2 text-[10px] text-slate-400">
                  {new Date(n.createdAt).toLocaleString('ru-RU')}
                </p>
              </div>
            );

            return n.linkUrl ? (
              <Link key={n.id} to={n.linkUrl} className="block">
                {card}
              </Link>
            ) : (
              <div key={n.id}>{card}</div>
            );
          })}
        </div>
      )}
    </div>
  );
}
