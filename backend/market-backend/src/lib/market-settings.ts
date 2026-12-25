import { DEFAULT_FEES, type Fees } from './fees.js'
import { getSetting, setSetting } from './settings.js'
import { DEFAULT_SUPPORT, type SupportSettings } from './support-hours.js'

/* The saved values behind lib/fees.ts and lib/support-hours.ts, which stay free of the database. */
export const getFees = () => getSetting<Fees>('fees', DEFAULT_FEES)
export const saveFees = (f: Fees) => setSetting('fees', f)

export const getSupport = () => getSetting<SupportSettings>('support', DEFAULT_SUPPORT)
export const saveSupport = (s: SupportSettings) => setSetting('support', s)
