import { QueryClient } from '@tanstack/react-query';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        refetchOnMount: 'always',
        networkMode: 'always',
      },
      // No automatic/offline write replay. Recovery belongs to each operation.
      mutations: { retry: false, networkMode: 'always' },
    },
  });
}
