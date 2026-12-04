import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Loader2 } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api';

export function JoinGroupPage() {
  const { t } = useTranslation();
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!code) {
      setError(t('join.invalidLink'));
      return;
    }

    let cancelled = false;
    apiRequest<{ groupId: string }>('/api/groups/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode: code }),
    })
      .then((res) => {
        if (!cancelled) {
          navigate(`/groups/${res.groupId}`, { replace: true });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : t('join.failed'));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [code, navigate, t]);

  if (error) {
    return (
      <div className="mx-auto max-w-md py-12">
        <div className="glass-card rounded-3xl p-6 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-festive-red" />
          <h1 className="mt-3 text-lg font-bold text-white">{t('join.failed')}</h1>
          <p className="mt-2 text-sm text-slate-300">{error}</p>
          <Link
            to="/"
            className="mt-5 inline-block rounded-xl bg-festive-gold px-5 py-2.5 text-sm font-bold text-winter-950"
          >
            {t('join.goHome')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[45vh] flex-col items-center justify-center gap-3">
      <Loader2 className="h-8 w-8 animate-spin text-festive-gold" />
      <p className="text-sm text-slate-300">{t('join.joining', { code: code || '' })}</p>
    </div>
  );
}
