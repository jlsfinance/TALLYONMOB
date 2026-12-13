import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 60_000,
            cacheTime: 30 * 60 * 1000,           // 30 minutes — cache persists long
            refetchOnWindowFocus: true,
            refetchOnReconnect: true,
            refetchOnMount: true,              // Show cached data and refresh stale queries in background
            retry: 1,
        },
    },
});
