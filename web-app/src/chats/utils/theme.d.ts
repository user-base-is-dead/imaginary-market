/** Light or dark and palette style, for the whole site; the admin panel stays light. */
export function initTheme(): void
export function getThemeChoice(): string
export function setThemeChoice(choice: string): void
export function getStyleChoice(): string
export function setStyleChoice(style: string): void
export function onThemeChoice(listener: () => void): () => void
export function showTheme(choice: string, dark: boolean, style?: string): void
export function showStyle(style: string): void
