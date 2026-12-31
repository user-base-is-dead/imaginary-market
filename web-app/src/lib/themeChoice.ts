import { useSyncExternalStore } from 'react'
import { getStyleChoice, getThemeChoice, onThemeChoice } from '../chats/utils/theme.js'
import { useLocale } from '../state/locale'

const getPair = () => getThemeChoice() + '|' + getStyleChoice()

/** Theme mode and color palette choices synchronized across the app. */
export function useThemeChoice() {
  const { t } = useLocale()
  const [theme, style] = useSyncExternalStore(onThemeChoice, getPair).split('|')
  const choices = [
    ['system', t('Same as this device', 'इस डिवाइस जैसी', '跟随设备')],
    ['light', t('Light', 'लाइट', '浅色')],
    ['dark', t('Dark', 'डार्क', '深色')],
  ]
  const styles = [
    ['warm', 'Classic Warm', t('Light waves, glass and bronze', 'रोशनी की लहरें, काँच और कांस्य', '光波、玻璃与古铜')],
    ['slate', 'Studio Slate', t('Porcelain and smoked obsidian', 'पोर्सिलेन और ऑब्सिडियन', '冷瓷白与曜石黑')],
  ] as const
  return { theme, choices, style, styles }
}
