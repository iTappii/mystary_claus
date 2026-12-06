import { FormEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Gift, Loader2, Send, ShieldCheck } from 'lucide-react';
import { apiRequest, getLocalizedErrorMessage } from '../lib/api';
import { getDateLocale } from '../lib/i18n';
import { triggerHaptic } from '../lib/telegram';
import { useNotifications } from '../context/NotificationContext';
import { Avatar } from './Avatar';
import { ChatSkeleton } from './Skeleton';

interface ChatMessageDto {
  id: string;
  isMine: boolean;
  senderRole: 'GIVER' | 'RECEIVER';
  text: string;
  createdAt: string;
}

interface ChatPeerDto {
  displayName: string;
  avatarUrl: string | null;
  isAnonymous: boolean;
}

export interface ChatUnreadCounts {
  recipient: number;
  santa: number;
  total: number;
}

interface AnonymousChatTabProps {
  groupId: string;
  initialChannel?: 'recipient' | 'santa';
  singleChannel?: 'recipient' | 'santa';
  recipientName?: string | null;
  onUnreadChange?: (counts: ChatUnreadCounts) => void;
  onMessageSent?: () => void;
}

function appendUniqueMessage(prev: ChatMessageDto[], next: ChatMessageDto): ChatMessageDto[] {
  if (prev.some((m) => m.id === next.id)) {
    return prev;
  }
  return [...prev, next];
}

export function AnonymousChatTab({
  groupId,
  initialChannel = 'recipient',
  singleChannel,
  recipientName,
  onUnreadChange,
  onMessageSent,
}: AnonymousChatTabProps) {
  const { t, i18n } = useTranslation();
  const { socket } = useNotifications();
  const dateLocale = getDateLocale(i18n.language);

  const [channel, setChannel] = useState<'recipient' | 'santa'>(singleChannel ?? initialChannel);
  const [peer, setPeer] = useState<ChatPeerDto | null>(null);
  const [knownRecipientName, setKnownRecipientName] = useState<string | null>(
    recipientName ?? null,
  );
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [santaQuota, setSantaQuota] = useState<{
    allowed: number;
    used: number;
    remaining: number;
  } | null>(null);
  const [unread, setUnread] = useState<ChatUnreadCounts>({ recipient: 0, santa: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const onUnreadChangeRef = useRef(onUnreadChange);
  const hasUnreadUpdateRef = useRef(false);

  useEffect(() => {
    onUnreadChangeRef.current = onUnreadChange;
  }, [onUnreadChange]);

  useEffect(() => {
    if (!hasUnreadUpdateRef.current) return;
    onUnreadChangeRef.current?.(unread);
  }, [unread]);

  useEffect(() => {
    if (recipientName) {
      setKnownRecipientName(recipientName);
    }
  }, [recipientName]);

  // Sync channel when initialChannel or singleChannel prop changes
  useEffect(() => {
    setChannel(singleChannel ?? initialChannel);
  }, [initialChannel, singleChannel]);

  const loadUnread = useCallback(async () => {
    try {
      const res = await apiRequest<{
        recipient?: number;
        santa?: number;
        total?: number;
        unread?: { recipient?: number; santa?: number; total?: number };
      }>(`/api/groups/${groupId}/chat/unread`);
      const data = res?.unread ?? res;
      const recipient = Number(data?.recipient ?? 0) || 0;
      const santa = Number(data?.santa ?? 0) || 0;
      const next: ChatUnreadCounts = {
        recipient,
        santa,
        total: Number(data?.total ?? recipient + santa) || 0,
      };
      hasUnreadUpdateRef.current = true;
      setUnread(next);
    } catch {
      // Unread endpoint is optional / best-effort
    }
  }, [groupId]);

  const loadMessages = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await apiRequest<{
          peer: ChatPeerDto;
          messages: ChatMessageDto[];
          santaQuota?: { allowed: number; used: number; remaining: number };
        }>(`/api/groups/${groupId}/chat/${channel}`);
        setPeer(res.peer);
        setSantaQuota(channel === 'santa' ? (res.santaQuota ?? null) : null);
        if (channel === 'recipient' && res.peer?.displayName) {
          setKnownRecipientName(res.peer.displayName);
        }
        setMessages(res.messages);
        await loadUnread();
      } catch (err) {
        setError(getLocalizedErrorMessage(err, t, 'chat.loadError'));
      } finally {
        if (!opts?.silent) {
          setLoading(false);
        }
      }
    },
    [groupId, channel, loadUnread, t],
  );

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  // Reactive Socket.IO listener for live chat messages & reconnect resync
  useEffect(() => {
    if (!socket) return;

    const handleIncoming = (payload: {
      groupId: string;
      channel: 'recipient' | 'santa';
      message: ChatMessageDto;
    }) => {
      if (payload.groupId !== groupId) return;

      if (payload.channel === channel) {
        setMessages((prev) => appendUniqueMessage(prev, payload.message));
        if (!payload.message.isMine) {
          void apiRequest(`/api/groups/${groupId}/chat/${channel}/read`, {
            method: 'POST',
          }).catch(() => {});
        }
      } else {
        hasUnreadUpdateRef.current = true;
        setUnread((prev) => ({
          recipient: prev.recipient + (payload.channel === 'recipient' ? 1 : 0),
          santa: prev.santa + (payload.channel === 'santa' ? 1 : 0),
          total: prev.total + 1,
        }));
      }
    };

    const handleReconnect = () => {
      void loadMessages({ silent: true });
    };

    socket.on('chat:message', handleIncoming);
    socket.on('connect', handleReconnect);
    return () => {
      socket.off('chat:message', handleIncoming);
      socket.off('connect', handleReconnect);
    };
  }, [socket, groupId, channel, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const sendMessage = async () => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setError(null);
    triggerHaptic('light');
    try {
      const res = await apiRequest<{ message: ChatMessageDto }>(
        `/api/groups/${groupId}/chat/${channel}`,
        {
          method: 'POST',
          body: JSON.stringify({ text: trimmed }),
        },
      );
      setMessages((prev) => appendUniqueMessage(prev, res.message));
      setText('');
      if (channel === 'santa') {
        setSantaQuota((prev) =>
          prev
            ? { ...prev, used: prev.used + 1, remaining: Math.max(0, prev.remaining - 1) }
            : prev,
        );
      }
      onMessageSent?.();
    } catch (err) {
      setError(getLocalizedErrorMessage(err, t, 'chat.sendError'));
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    await sendMessage();
  };

  const handleTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const peerDisplayName =
    channel === 'santa' && peer?.isAnonymous
      ? t('chat.defaultSantaName')
      : peer?.displayName ||
        (channel === 'santa'
          ? t('chat.defaultSantaName')
          : knownRecipientName || t('chat.defaultRecipientName'));

  const recipientTabLabel = knownRecipientName
    ? t('chat.recipientTabWithName', {
        name: knownRecipientName,
        defaultValue: 'Мой получатель: {{name}}',
      })
    : t('chat.channelRecipient');

  return (
    <div className="space-y-4">
      {/* Switch between the 2 anonymous channels (hidden when scoped to a single channel) */}
      {!singleChannel && (
        <div
          role="tablist"
          aria-label={t('group.tabs.chat')}
          className="grid grid-cols-2 gap-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={channel === 'recipient'}
            onClick={() => setChannel('recipient')}
            className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-3 text-xs font-bold transition ${
              channel === 'recipient'
                ? 'border-sky-400/60 bg-gradient-to-r from-sky-500/20 via-amber-500/10 to-sky-500/10 text-sky-100'
                : 'border-white/10 bg-winter-800/70 text-slate-300 hover:text-white'
            }`}
          >
            <Gift className="h-4 w-4 shrink-0 text-sky-300" />
            <span className="truncate">{recipientTabLabel}</span>
            {unread.recipient > 0 && (
              <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-festive-red px-1 text-[10px] font-bold text-white">
                {unread.recipient > 9 ? '9+' : unread.recipient}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={channel === 'santa'}
            onClick={() => setChannel('santa')}
            className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-3 text-xs font-bold transition ${
              channel === 'santa'
                ? 'border-festive-red/60 bg-festive-red/20 text-rose-100'
                : 'border-white/10 bg-winter-800/70 text-slate-300 hover:text-white'
            }`}
          >
            <span className="text-base shrink-0" aria-hidden="true">
              🎅
            </span>
            <span className="truncate">{t('chat.channelSanta')}</span>
            {unread.santa > 0 && (
              <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-festive-red px-1 text-[10px] font-bold text-white">
                {unread.santa > 9 ? '9+' : unread.santa}
              </span>
            )}
          </button>
        </div>
      )}

      {/* Chat Box */}
      <div role="tabpanel" className="glass-card rounded-3xl overflow-hidden flex flex-col">
        {/* Anonymity Header */}
        <div
          className={`flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5 ${
            channel === 'recipient'
              ? 'bg-gradient-to-r from-sky-500/20 via-amber-500/10 to-transparent'
              : 'bg-gradient-to-r from-festive-red/20 to-winter-800/80'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <Avatar avatarUrl={peer?.avatarUrl} name={peerDisplayName} size="md" />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white">{peerDisplayName}</p>
              <p className="text-[11px] text-slate-300">
                {channel === 'recipient'
                  ? t('chat.writingAsSantaFor', {
                      name: peerDisplayName,
                      defaultValue: 'Ты пишешь как Тайный Санта для {{name}}',
                    })
                  : t('chat.bannerSanta')}
              </p>
            </div>
          </div>
          <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
        </div>

        {error && (
          <div
            role="alert"
            className="m-4 rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="h-[50vh] min-h-[300px] max-h-[520px] overflow-y-auto p-4 space-y-2.5 bg-winter-950/50">
          {loading ? (
            <ChatSkeleton />
          ) : messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-400 px-6">
              <p className="text-2xl mb-2" aria-hidden="true">
                {channel === 'santa' ? '🎅' : '🎁'}
              </p>
              <p>{channel === 'recipient' ? t('chat.emptyRecipient') : t('chat.emptySanta')}</p>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`flex ${m.isMine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    m.isMine
                      ? 'bg-festive-gold text-winter-950 font-medium rounded-br-sm'
                      : 'border border-white/10 bg-winter-800 text-slate-100 rounded-bl-sm'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">{m.text}</p>
                  <span
                    className={`mt-1 block text-[10px] ${
                      m.isMine ? 'text-winter-900/70 text-right' : 'text-slate-400'
                    }`}
                  >
                    {new Date(m.createdAt).toLocaleTimeString(dateLocale, {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>

        {channel === 'santa' && santaQuota && (
          <div className="flex items-center justify-between border-t border-white/10 bg-winter-950/70 px-3.5 py-1.5 text-[11px]">
            <span className="text-slate-300">
              {t('detective.santaQuotaLabel', {
                remaining: santaQuota.remaining,
                allowed: santaQuota.allowed,
                defaultValue: `Осталось сообщений Санте: ${santaQuota.remaining} из ${santaQuota.allowed}`,
              })}
            </span>
          </div>
        )}

        {channel === 'santa' && santaQuota && santaQuota.remaining <= 0 ? (
          <div className="border-t border-white/10 bg-winter-900/90 px-4 py-3 text-center text-[11px] font-semibold text-amber-200/90">
            🔒{' '}
            {t('detective.santaQuotaExhausted', {
              defaultValue:
                'Лимит сообщений исчерпан — пройди следующую мини-игру, чтобы открыть ещё +2 сообщения!',
            })}
          </div>
        ) : (
          <form
            onSubmit={handleSend}
            className="flex items-end gap-2 border-t border-white/10 p-3 bg-winter-900/80"
          >
            <textarea
              rows={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder={t('chat.inputPlaceholder')}
              aria-label={t('chat.inputPlaceholder')}
              className="flex-1 resize-none rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none max-h-28"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              aria-label={t('wishlist.send', { defaultValue: 'Отправить' })}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-festive-red px-4 text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-50"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
