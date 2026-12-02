import { afterEach, describe, expect, it, vi } from 'vitest'
import { withoutHash } from './errorReporting'

describe('what leaves the browser about an address', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
    document.head.innerHTML = ''
  })

  // /kalkulator/kto-komu-ile and /kalkulator/podzial-czynszu promise that names
  // and amounts in a shared link, which sit after "#", never reach us.
  it('tells Umami to leave out everything after "#"', async () => {
    vi.stubEnv('VITE_ANALYTICS_SRC', 'https://analytics.example/script.js')
    vi.stubEnv('VITE_ANALYTICS_SITE', 'site-id')
    vi.resetModules()
    const { initAnalytics } = await import('./analytics')
    initAnalytics()
    const script = document.querySelector('script[data-skieta-analytics]')
    expect(script?.getAttribute('data-website-id')).toBe('site-id')
    expect(script?.getAttribute('data-exclude-hash')).toBe('true')
  })

  it('cuts it from the address an error report carries', () => {
    expect(withoutHash('https://skieta.com/kalkulator/kto-komu-ile#o=Ola,Kuba&w=Domek:1200:0:')).toBe(
      'https://skieta.com/kalkulator/kto-komu-ile',
    )
    expect(withoutHash('/kalkulator')).toBe('/kalkulator')
  })
})
