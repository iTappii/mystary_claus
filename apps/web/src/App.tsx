import { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Gift, KeyRound, Sparkles } from 'lucide-react';
import { Layout } from './components/Layout';
import { apiRequest } from './lib/api';
import { initTelegramMiniApp } from './lib/telegram';

interface HealthResponse {
  status: string;
  database: string;
}

function HomePlaceholder() {
  const { t } = useTranslation();
  const [health, setHealth] = useState<HealthResponse | null>(null);

  useEffect(() => {
    apiRequest<HealthResponse>('/api/health')
      .then(setHealth)
      .catch(() => setHealth({ status: 'offline', database: 'disconnected' }));
  }, []);

  return (
    <div className="space-y-8">
      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card rounded-3xl p-6 sm:p-10 text-center"
      >
        <div className="mx-auto mb-4 inline-flex items-center gap-2 rounded-full border border-festive-gold/30 bg-festive-gold/10 px-4 py-1.5 text-xs font-medium text-festive-gold">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Mystery Claus · Secret Santa</span>
        </div>

        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
          {t('home.welcome')}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm sm:text-base text-slate-300">
          {t('home.subtitle')}
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-festive-gold/25 bg-gradient-to-br from-festive-red/20 to-winter-800/80 p-5 text-left">
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-festive-red text-white">
              <Gift className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-bold text-white">{t('home.createGroup')}</h2>
            <p className="mt-1 text-sm text-slate-300">{t('home.createGroupDesc')}</p>
          </div>

          <div className="rounded-2xl border border-festive-pine/30 bg-gradient-to-br from-festive-pine/20 to-winter-800/80 p-5 text-left">
            <div className="mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-festive-pine text-white">
              <KeyRound className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-bold text-white">{t('home.joinGroup')}</h2>
            <p className="mt-1 text-sm text-slate-300">{t('home.joinGroupDesc')}</p>
          </div>
        </div>

        <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-white/10 bg-winter-950/60 px-3.5 py-1.5 text-xs text-slate-300">
          <span
            className={`h-2 w-2 rounded-full ${
              health?.status === 'ok' ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
          />
          <span>
            {t('home.apiStatus')}:{' '}
            {health?.status === 'ok' ? t('home.connected') : t('home.offline')}
          </span>
        </div>
      </motion.section>
    </div>
  );
}

export function App() {
  useEffect(() => {
    initTelegramMiniApp();
  }, []);

  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="*" element={<HomePlaceholder />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}

export default App;
