import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, SESSION_EXPIRED_EVENT, tokenStore } from '../api/client'
import { useLanguage, type Language } from '../i18n/LanguageContext'
import { useTheme } from '../theme/ThemeContext'
import { takeSignupSource } from '../lib/analytics'
import { currentCampaign } from '../lib/campaign'
import { clearUserScopedStorage } from '../lib/userScopedStorage'
import type { User } from '../types'

export interface RegisterDetails {
  email: string
  password: string
  language: Language
  inviteToken: string
  termsAccepted: boolean
  /** Consent to the "we miss you" reminder. Off unless the box was ticked. */
  reminderEmails: boolean
}

interface AuthContextValue {
  user: User | null
  loading: boolean
  /** `otp` is the second step for accounts with two-step login: the server
   * answers the first attempt with code `two_factor_required` and the form
   * sends the same login and password again, this time with the code. */
  login: (username: string, password: string, otp?: string) => Promise<void>
  register: (details: RegisterDetails) => Promise<void>
  /** Opens a session on the shared, read-only demo account (see accounts.demo). */
  startDemo: () => Promise<void>
  logout: () => void
  /** Kills every refresh token this account has ever been issued (see
   * accounts.views.LogoutAllView on the backend), then logs this device out
   * the same way `logout` does. For "I think someone else has access" /
   * "I logged in on a shared computer and forgot to log out" - not the
   * everyday sign-out button. */
  logoutFromAllDevices: () => Promise<void>
  refreshUser: () => Promise<void>
  updateProfile: (patch: Partial<User['profile']>) => void
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const queryClient = useQueryClient()
  const { theme, setTheme } = useTheme()
  const { setLanguage } = useLanguage()
  // Only apply the account's configured color variant/language once per
  // session (app load, or right after login/register) - not on every later
  // refreshUser() call, so a quick local toggle mid-session isn't silently
  // overwritten by an unrelated profile save.
  const hasSyncedPreferences = useRef(false)

  function syncPreferencesFromUser(data: User) {
    if (!hasSyncedPreferences.current) {
      hasSyncedPreferences.current = true
      setTheme(data.profile.color_variant)
      setLanguage(data.profile.language)
    }
  }

  async function fetchMe() {
    try {
      const { data } = await api.get<User>('/auth/me/')
      setUser(data)
      syncPreferencesFromUser(data)
    } catch {
      setUser(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (tokenStore.getAccess()) {
      fetchMe()
    } else {
      setLoading(false)
    }
  }, [])

  // The session ran out (see api/client.ts). Pages that need an account are
  // sent to /logowanie by ProtectedRoute the moment there is no user; the ones
  // that do not stay open. The cache is cleared by the next login, not here:
  // clearing it would also drop the request a public page is waiting for.
  useEffect(() => {
    const onExpired = () => setUser(null)
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
  }, [])

  async function login(username: string, password: string, otp?: string) {
    const { data } = await api.post('/auth/login/', otp ? { username, password, otp } : { username, password })
    // Whatever is cached at this moment was fetched for somebody else -
    // this is a login, so by definition nothing in there belongs to the
    // account about to appear. Signing out already clears it; doing it
    // again here covers the case where the previous session ended without
    // anyone pressing the button (an expired token, a shared tablet handed
    // over mid-session) and stops the new user's dashboard from opening on
    // the old user's balances while the real ones are still in flight.
    forgetPreviousUser()
    tokenStore.set(data.access, data.refresh)
    await fetchMe()
  }

  async function startDemo() {
    // The campaign label of the link this visit started from, if it had one (lib/campaign).
    const { data } = await api.post('/auth/demo/', { campaign: currentCampaign() })
    forgetPreviousUser()
    tokenStore.set(data.access, data.refresh)
    await fetchMe()
  }

  async function register({ email, password, language, inviteToken, termsAccepted, reminderEmails }: RegisterDetails) {
    // No login, name or currency here: the server makes the login from the
    // address and picks the currency from the language
    // (accounts.serializers.RegisterSerializer); the rest waits for the
    // account settings.
    const { data } = await api.post('/auth/register/', {
      email,
      password,
      language,
      // The variant the visitor is looking at right now - picked on the
      // landing page or left at the default. Without it the new account got
      // the default and syncPreferencesFromUser below switched the colours
      // on them at the very first screen.
      color_variant: theme,
      invite_token: inviteToken,
      terms_accepted: termsAccepted,
      reminder_emails: reminderEmails,
      signup_campaign: currentCampaign(),
      // Read here rather than passed down from the form: the source was
      // recorded pages ago, by a button in an article, and threading it
      // through the form would put it everywhere except where it is
      // actually used - the request body.
      ...takeSignupSource(),
    })
    forgetPreviousUser()
    tokenStore.set(data.access, data.refresh)
    setUser(data.user)
    syncPreferencesFromUser(data.user)
  }

  // Everything this device holds about whoever was signed in a moment ago.
  // The query cache is the visible half: TanStack Query serves a cached
  // entry immediately and refetches behind it, which is exactly what you
  // want for the same person coming back to a page and exactly what you do
  // not want after a handover - the incoming user watched somebody else's
  // balance sit on screen for a second before it corrected itself.
  //
  // Tokens are cleared separately by the callers, because logout has to
  // send one to the server before dropping it.
  function forgetPreviousUser() {
    queryClient.clear()
    clearUserScopedStorage()
    hasSyncedPreferences.current = false
  }

  // Also tells the server to kill the refresh token this device is holding
  // (see accounts.views.LogoutView), not just forget it locally - otherwise
  // a copied token (a stolen device, an XSS payload, a synced browser
  // profile someone forgot about) keeps working for its full 14-day
  // lifetime after the user thinks they've signed out. Fired before
  // clearing local storage, since the request needs the still-valid access
  // token attached to authenticate as this user, and is deliberately never
  // awaited: the user is logged out of *this device* immediately regardless
  // of whether the network call succeeds, fails, or is offline entirely -
  // it's a best-effort security hardening on top of the local logout, not a
  // precondition for it.
  function logout() {
    const access = tokenStore.getAccess()
    const refresh = tokenStore.getRefresh()
    if (refresh) {
      // The Authorization header is set explicitly: clear() below runs before
      // anything asynchronous gets a turn, and a request that read the token
      // itself went out unauthenticated (a real 401 this shipped with once,
      // caught by clicking the actual "Wyloguj" button rather than calling
      // the endpoint with curl). A keepalive fetch rather than api.post:
      // leaving the demo loads a new page straight after this, which cancels
      // an ordinary request - and for a private demo copy this request is
      // what erases it.
      fetch(`${api.defaults.baseURL}/auth/logout/`, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', ...(access ? { Authorization: `Bearer ${access}` } : {}) },
        body: JSON.stringify({ refresh }),
      }).catch(() => {})
    }
    tokenStore.clear()
    setUser(null)
    forgetPreviousUser()
  }

  async function logoutFromAllDevices() {
    try {
      await api.post('/auth/logout-all/')
    } finally {
      // Runs even if the request failed: whatever devices didn't get
      // blacklisted on the server, this one still stops trusting its own
      // tokens - the alternative is a "log out everywhere" button that
      // doesn't log the person clicking it out.
      tokenStore.clear()
      setUser(null)
      forgetPreviousUser()
    }
  }

  // Applies a known profile change (e.g. a color/language toggle) straight
  // to local state instead of waiting on a PATCH-then-refetch round trip.
  // Quick-toggle buttons used to re-fetch `/auth/me/` after saving, but two
  // clicks close together fire two independent request pairs with no
  // guaranteed resolution order - whichever GET happens to land last "wins",
  // which isn't necessarily the last thing the user actually clicked. Since
  // the caller already knows the exact value it just asked the server to
  // save, applying it locally (via the functional setState form, so rapid
  // calls still apply in the order they were made) can't go stale like that.
  function updateProfile(patch: Partial<User['profile']>) {
    setUser((prev) => (prev ? { ...prev, profile: { ...prev.profile, ...patch } } : prev))
  }

  return (
    <AuthContext.Provider
      value={{ user, loading, login, register, startDemo, logout, logoutFromAllDevices, refreshUser: fetchMe, updateProfile }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
