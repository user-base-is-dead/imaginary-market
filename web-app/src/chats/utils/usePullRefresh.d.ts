export function usePullRefresh(section: string): { refresh: () => Promise<void>; refreshing: boolean; distance: number }
