import { useSyncExternalStore } from 'react'
import { getThemeChoice, onThemeChoice } from '../chats/utils/theme.js'
import { useLocale } from '../state/locale'

/** The three choices with their names, and the one that is on, wherever it was changed. */
export function useThemeChoice() {
  const { t } = useLocale()
  const theme = useSyncExternalStore(onThemeChoice, getThemeChoice)
  const choices = [
    ['system', t('Same as this device', 'इस डिवाइस जैसी', '跟随设备')],
    ['light', t('Light', 'लाइट', '浅色')],
    ['dark', t('Dark', 'डार्क', '深色')],
  ]
  return { theme, choices }
}
