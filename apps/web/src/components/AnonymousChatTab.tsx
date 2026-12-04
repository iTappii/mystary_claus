import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Gift, Loader2, Send, ShieldCheck } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';
import { getDateLocale } from '../lib/i18n';
import { getSocket } from '../lib/socket';
import { Avatar } from './Avatar';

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
  onUnreadChange?: (counts: ChatUnreadCounts) => void;
}

export function AnonymousChatTab({
  groupId,
  initialChannel = 'recipient',
  onUnreadChange,
}: AnonymousChatTabProps) {
  const { t, i18n } = useTranslation();
  const dateLocale = getDateLocale(i18n.language);

  const [channel, setChannel] = useState<'recipient' | 'santa'>(initialChannel);
  const [peer, setPeer] = useState<ChatPeerDto | null>(null);
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [unread, setUnread] = useState<ChatUnreadCounts>({ recipient: 0, santa: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Sync channel when initialChannel prop changes (e.g. clicking a live notification toast)
  useEffect(() => {
    setChannel(initialChannel);
  }, [initialChannel]);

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
      setUnread(next);
      onUnreadChange?.(next);
    } catch {
      // Unread endpoint is optional / best-effort
    }
  }, [groupId, onUnreadChange]);

  const loadMessages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        peer: ChatPeerDto;
        messages: ChatMessageDto[];
      }>(`/api/groups/${groupId}/chat/${channel}`);
      setPeer(res.peer);
      setMessages(res.messages);
      await loadUnread();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('chat.loadError'));
    } finally {
      setLoading(false);
    }
  }, [groupId, channel, loadUnread, t]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    const sock = getSocket();
    if (!sock) return;

    const handleIncoming = (payload: {
      groupId: string;
      channel: 'recipient' | 'santa';
      message: ChatMessageDto;
    }) => {
      if (payload.groupId !== groupId) return;
      if (payload.channel === channel) {
        setMessages((prev) =>
          prev.some((m) => m.id === payload.message.id) ? prev : [...prev, payload.message],
        );
      } else {
        setUnread((prev) => {
          const next: ChatUnreadCounts = {
            recipient: prev.recipient + (payload.channel === 'recipient' ? 1 : 0),
            santa: prev.santa + (payload.channel === 'santa' ? 1 : 0),
            total: prev.total + 1,
          };
          onUnreadChange?.(next);
          return next;
        });
      }
    };

    sock.on('chat:message', handleIncoming);
    return () => {
      sock.off('chat:message', handleIncoming);
    };
  }, [groupId, channel, onUnreadChange]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await apiRequest<{ message: ChatMessageDto }>(
        `/api/groups/${groupId}/chat/${channel}`,
        {
          method: 'POST',
          body: JSON.stringify({ text: text.trim() }),
        },
      );
      setMessages((prev) => [...prev, res.message]);
      setText('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('chat.sendError'));
    } finally {
      setSending(false);
    }
  };

  const peerDisplayName =
    channel === 'santa' && peer?.isAnonymous
      ? t('chat.defaultSantaName')
      : peer?.displayName ||
        (channel === 'santa' ? t('chat.defaultSantaName') : t('chat.defaultRecipientName'));

  return (
    <div className="space-y-4">
      {/* Switch between the 2 anonymous channels */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setChannel('recipient')}
          className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-3 text-xs font-bold transition ${
            channel === 'recipient'
              ? 'border-sky-400/60 bg-sky-500/20 text-sky-100'
              : 'border-white/10 bg-winter-800/70 text-slate-300 hover:text-white'
          }`}
        >
          <Gift className="h-4 w-4 text-sky-300" />
          <span>{t('chat.channelRecipient')}</span>
          {unread.recipient > 0 && (
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-festive-red px-1 text-[10px] font-bold text-white">
              {unread.recipient > 9 ? '9+' : unread.recipient}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setChannel('santa')}
          className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-3 text-xs font-bold transition ${
            channel === 'santa'
              ? 'border-festive-red/60 bg-festive-red/20 text-rose-100'
              : 'border-white/10 bg-winter-800/70 text-slate-300 hover:text-white'
          }`}
        >
          <span className="text-base">🎅</span>
          <span>{t('chat.channelSanta')}</span>
          {unread.santa > 0 && (
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-festive-red px-1 text-[10px] font-bold text-white">
              {unread.santa > 9 ? '9+' : unread.santa}
            </span>
          )}
        </button>
      </div>

      {/* Chat Box */}
      <div className="glass-card rounded-3xl overflow-hidden flex flex-col">
        {/* Anonymity Header */}
        <div
          className={`flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5 ${
            channel === 'recipient'
              ? 'bg-gradient-to-r from-sky-500/20 to-winter-800/80'
              : 'bg-gradient-to-r from-festive-red/20 to-winter-800/80'
          }`}
        >
          <div className="flex items-center gap-3">
            <Avatar avatarUrl={peer?.avatarUrl} name={peerDisplayName} size="md" />
            <div>
              <p className="text-sm font-bold text-white">{peerDisplayName}</p>
              <p className="text-[11px] text-slate-300">
                {channel === 'recipient' ? t('chat.bannerRecipient') : t('chat.bannerSanta')}
              </p>
            </div>
          </div>
          <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" />
        </div>

        {error && (
          <div className="m-4 rounded-xl border border-festive-red/40 bg-festive-red/15 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="h-80 overflow-y-auto p-4 space-y-2.5 bg-winter-950/50">
          {loading ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-festive-gold" />
            </div>
          ) : messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-400 px-6">
              <p className="text-2xl mb-2">{channel === 'santa' ? '🎅' : '🎁'}</p>
              <p>
                {channel === 'recipient' ? t('chat.emptyRecipient') : t('chat.emptySanta')}
              </p>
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
                  <p className="whitespace-pre-wrap">{m.text}</p>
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

        <form onSubmit={handleSend} className="flex gap-2 border-t border-white/10 p-3 bg-winter-900/80">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('chat.inputPlaceholder')}
            className="flex-1 rounded-xl border border-white/15 bg-winter-950/70 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-festive-gold focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-festive-red px-4 py-2.5 text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-50"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
