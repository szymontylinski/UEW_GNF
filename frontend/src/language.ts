export const languages = { en: 'English', pl: 'Polski', nl: 'Nederlands' }
export type Language = keyof typeof languages

function supported(code: unknown): code is Language {
  return code === 'pl' || code === 'nl' || code === 'en'
}

export function resolveLanguage(saved: unknown, countryLanguage: unknown, browser: readonly string[]): Language {
  if (supported(saved)) return saved
  if (supported(countryLanguage)) return countryLanguage
  for (const tag of browser) {
    const code = tag.split('-')[0].toLowerCase()
    if (supported(code)) return code
  }
  return 'en'
}

export async function initialLanguage(): Promise<Language> {
  try {
    const saved = localStorage.getItem('gnf.language')
    if (supported(saved)) return saved
  } catch { /* Storage may be blocked by browser settings. */ }
  let countryLanguage: unknown
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 650)
  try {
    const response = await fetch('/api/locale', { signal: controller.signal })
    if (response.ok) countryLanguage = (await response.json()).language
  } catch { /* The public pages also work when the API is offline. */ }
  finally { clearTimeout(timeout) }
  return resolveLanguage(null, countryLanguage, navigator.languages?.length ? navigator.languages : [navigator.language])
}
