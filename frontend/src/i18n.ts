import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { initialLanguage, type Language } from './language'
import en from './locales/en.json'
import nl from './locales/nl.json'
import pl from './locales/pl.json'

export async function setup() {
  const lng = await initialLanguage()
  await i18n.use(initReactI18next).init({
    resources: { en: { translation: en }, pl: { translation: pl }, nl: { translation: nl } },
    lng, fallbackLng: 'en', interpolation: { escapeValue: false }
  })
  document.documentElement.lang = lng
}

export function selectLanguage(code: Language) {
  try { localStorage.setItem('gnf.language', code) } catch { /* Use in-memory preference. */ }
  document.documentElement.lang = code
  void i18n.changeLanguage(code)
}
