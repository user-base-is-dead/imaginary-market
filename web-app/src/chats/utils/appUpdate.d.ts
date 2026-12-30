export function checkVersion(): Promise<void>
export type AppAlert = { id: string; title: string; body: string; at: number; kind: string; versionCode: number }
export function markAlertsSeen(): void
export function isNewAlert(alert: AppAlert, since: number): boolean
export function useAppUpdate(): { alerts: AppAlert[]; seenAt: number; available: boolean; unread: number; required: boolean }
