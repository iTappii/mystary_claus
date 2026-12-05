import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertCircle } from 'lucide-react';
import { PageSkeleton } from '../components/Skeleton';
import { apiRequest, getLocalizedErrorMessage } from '../lib/api';
import { triggerHaptic } from '../lib/telegram';

export function JoinGroupPage() {
  const { t } = useTranslation();
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const trimmedCode = code?.trim();
    if (!trimmedCode) {
      triggerHaptic('error');
      setError(t('join.invalidLink'));
      return;
    }

    let cancelled = false;
    apiRequest<{ groupId: string }>('/api/groups/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode: trimmedCode }),
    })
      .then((res) => {
        if (!cancelled) {
          triggerHaptic('success');
          navigate(`/groups/${res.groupId}`, { replace: true });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          triggerHaptic('error');
          setError(getLocalizedErrorMessage(err, t, 'join.failed'));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [code, navigate, t]);

  if (error) {
    return (
      <div className="mx-auto max-w-md py-12">
        <div role="alert" className="glass-card rounded-3xl p-6 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-festive-red" />
          <h1 className="mt-3 text-lg font-bold text-white">{t('join.failed')}</h1>
          <p className="mt-2 text-sm text-slate-300">{error}</p>
          <Link
            to="/"
            className="mt-5 inline-block rounded-xl bg-festive-gold px-5 py-2.5 text-sm font-bold text-winter-950 transition hover:brightness-105"
          >
            {t('join.goHome')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-center text-sm font-medium text-slate-300">
        {t('join.joining', { code: code || '' })}
      </p>
      <PageSkeleton />
    </div>
  );
}
