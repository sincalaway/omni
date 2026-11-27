import { redactKagiSessionToken } from './navigation/browser-url'
import { OMNI_BROWSER_BLANK_URL } from './browser-blank-page'

export function getBrowserDisplayTitle(title: string | null | undefined, url: string): string {
  if (
    url === 'about:blank' ||
    url === OMNI_BROWSER_BLANK_URL ||
    title === 'about:blank' ||
    title === OMNI_BROWSER_BLANK_URL
  ) {
    return 'New Tab'
  }
  return title || redactKagiSessionToken(url) || 'New Tab'
}
