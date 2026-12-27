import { lazy, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { appQueryClient } from './query/queryClient';
import { FintuityLoader } from './components/brand/FintuityBrand';
import { loadStoredPreferences } from './core/storage/preferences';

const ProductionShell = lazy(() => import('./shell/ProductionShell'));

function ShellLoading() {
  const locale = loadStoredPreferences().locale === 'bn-BD' ? 'bn-BD' : 'en-BD';
  return (
    <div className="ql-theme flex min-h-screen items-center justify-center bg-ql-paper px-6 text-ql-ink">
      <FintuityLoader size={48} locale={locale} label="Loading workspace…" labelBn="কার্যস্থান লোড হচ্ছে…" />
    </div>
  );
}

export default function ErpShell() {
  return (
    <QueryClientProvider client={appQueryClient}>
      <MotionConfig reducedMotion="user">
        <Suspense fallback={<ShellLoading />}>
          <ProductionShell />
        </Suspense>
      </MotionConfig>
    </QueryClientProvider>
  );
}
