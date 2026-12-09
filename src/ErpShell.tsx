// Fintuity Accounting Suite — shell entry.
//
// Production loads only the server-backed shell. The synthetic demo is an explicit, separately
// loaded chunk used when VITE_DEMO_MODE=true; it is never the default and cannot share real books.

import React, { lazy, Suspense } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { appQueryClient } from './query/queryClient';
import { DEMO_MODE, useAuth } from './auth/AuthContext';
import { FintuityLoader } from './components/brand/FintuityBrand';
import { loadStoredPreferences } from './core/storage/preferences';
import type { WorkspaceKey } from './workspaces/registry';

const ProductionShell = lazy(() => import('./shell/ProductionShell'));
const DemoShell = React.lazy(() =>
  import('./demo/DemoShell').then((m) => ({ default: m.DemoShell }))
);

function ShellLoading() {
  const locale = loadStoredPreferences().locale === 'bn-BD' ? 'bn-BD' : 'en-BD';
  return (
    <div className="ql-theme flex min-h-screen items-center justify-center bg-ql-paper px-6 text-ql-ink">
      <FintuityLoader size={48} locale={locale} label="Loading workspace…" labelBn="কার্যস্থান লোড হচ্ছে…" />
    </div>
  );
}

export default function ErpShell({ initialView = 'W01' }: { initialView?: WorkspaceKey } = {}) {
  const { demoMode = DEMO_MODE } = useAuth();
  return (
    <QueryClientProvider client={appQueryClient}>
      <MotionConfig reducedMotion="user">
        <Suspense fallback={<ShellLoading />}>
          {demoMode ? <DemoShell initialView={initialView} /> : <ProductionShell />}
        </Suspense>
      </MotionConfig>
    </QueryClientProvider>
  );
}
