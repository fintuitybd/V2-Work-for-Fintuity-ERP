import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../auth/api';
import { registerQueryCacheReset } from './cacheReset';
import { queryKeys } from './keys';

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 409, 422]);

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (error instanceof ApiError && NON_RETRYABLE_STATUSES.has(error.status)) {
            return false;
          }
          return failureCount < 1;
        },
      },
    },
  });
}

export const appQueryClient = createAppQueryClient();

export function clearQueryClientCache(client: QueryClient): void {
  void client.cancelQueries();
  client.clear();
}

registerQueryCacheReset(() => clearQueryClientCache(appQueryClient));

export async function invalidateCompanyQueries(client: QueryClient, previousCompanyId?: string | null): Promise<void> {
  if (previousCompanyId) {
    const previousKey = queryKeys.company(previousCompanyId);
    const previousDashboardKey = queryKeys.dashboard.commandCenter(previousCompanyId);
    await Promise.all([
      client.cancelQueries({ queryKey: previousKey }),
      client.cancelQueries({ queryKey: previousDashboardKey }),
    ]);
    client.removeQueries({ queryKey: previousKey });
    client.removeQueries({ queryKey: previousDashboardKey });
  }
  await Promise.all([
    client.invalidateQueries({ queryKey: ['company'] }),
    client.invalidateQueries({ queryKey: ['dashboard-snapshot'] }),
  ]);
}
