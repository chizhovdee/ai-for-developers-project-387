import { MantineProvider } from '@mantine/core';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { routeTree } from '../App';
import { createQueryClient } from '../api/query-client';

export function renderWithProviders(children: ReactNode) {
  const client = createQueryClient();
  // No cache/timers can leak into the next test.
  client.setDefaultOptions({
    ...client.getDefaultOptions(),
    queries: { ...client.getDefaultOptions().queries, gcTime: Infinity },
  });
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </MantineProvider>,
  );
}

export function renderRoute(location = '/') {
  const history = createMemoryHistory({ initialEntries: [location] });
  const router = createRouter({ routeTree, history });
  renderWithProviders(<RouterProvider router={router} />);
  return history;
}
