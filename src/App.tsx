import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import { useAuth } from './auth/AuthContext'
import { useLanguage } from './i18n/LanguageContext'
import { useLogVisit } from './i18n/useLogVisit'
import { searchTitle } from './lib/seo'
import AdminRoute from './components/AdminRoute'
import EditorRoute from './components/EditorRoute'
import ProtectedRoute from './components/ProtectedRoute'
import { PageLoader } from './components/Loader'
import ArticleDetail from './pages/ArticleDetail'
import ArticlesIndex from './pages/ArticlesIndex'
import Landing from './pages/Landing'
import PrivacyPolicy from './pages/PrivacyPolicy'
import Terms from './pages/Terms'
import Login from './pages/Login'
import Register from './pages/Register'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import VerifyEmail from './pages/VerifyEmail'
import CancelDeletion from './pages/CancelDeletion'
import UnsubscribeReengagement from './pages/UnsubscribeReengagement'
import NotFound from './pages/NotFound'

// Lazy-loaded: everything below only renders behind a login, so none of it
// needs to ship in the bundle a first-time (logged-out) visitor downloads -
// PageSpeed flagged ~224 KiB of this chunk as unused on the public landing
// page before this split.
// The three small public calculators - each its own chunk, since a visitor
// arriving from a search lands on exactly one of them.
const CompoundInterest = lazy(() => import('./pages/calculators/CompoundInterest'))
const BelkaTax = lazy(() => import('./pages/calculators/BelkaTax'))
const SavingsGoal = lazy(() => import('./pages/calculators/SavingsGoal'))
const Deposit = lazy(() => import('./pages/calculators/Deposit'))
const Inflation = lazy(() => import('./pages/calculators/Inflation'))
const Ikze = lazy(() => import('./pages/calculators/Ikze'))
const RentSplit = lazy(() => import('./pages/calculators/RentSplit'))
const TripSplit = lazy(() => import('./pages/calculators/TripSplit'))
const Onboarding = lazy(() => import('./pages/Onboarding'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Banking = lazy(() => import('./pages/Banking'))
const Planowanie = lazy(() => import('./pages/Planowanie'))
const Timeline = lazy(() => import('./pages/Timeline'))
const YearReview = lazy(() => import('./pages/YearReview'))
const Pit38Landing = lazy(() => import('./pages/Pit38Landing'))
const RozliczeniaLanding = lazy(() => import('./pages/RozliczeniaLanding'))
const Account = lazy(() => import('./pages/Account'))
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'))
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers'))
const AdminUserDetail = lazy(() => import('./pages/admin/AdminUserDetail'))
const AdminFeedback = lazy(() => import('./pages/admin/AdminFeedback'))
const AdminStatystyki = lazy(() => import('./pages/admin/AdminStatystyki'))
const AdminRole = lazy(() => import('./pages/admin/AdminRole'))
const AdminAccessRequests = lazy(() => import('./pages/admin/AdminAccessRequests'))
const AdminGroupInvites = lazy(() => import('./pages/admin/AdminGroupInvites'))
const AdminLandingPromotions = lazy(() => import('./pages/admin/AdminLandingPromotions'))
const AdminArticlesVisibility = lazy(() => import('./pages/admin/AdminArticlesVisibility'))
const Redakcja = lazy(() => import('./pages/Redakcja'))
const GieldaLayout = lazy(() => import('./pages/gielda/GieldaLayout'))
const Portfel = lazy(() => import('./pages/gielda/Portfel'))
const Dywidendy = lazy(() => import('./pages/gielda/Dywidendy'))
const StatystykiPortfela = lazy(() => import('./pages/gielda/StatystykiPortfela'))
const AnalizaSpolek = lazy(() => import('./pages/gielda/AnalizaSpolek'))
const Wiadomosci = lazy(() => import('./pages/gielda/Wiadomosci'))
const Pit38 = lazy(() => import('./pages/gielda/Pit38'))
const KryptoLayout = lazy(() => import('./pages/gielda/krypto/KryptoLayout'))
const KryptoPortfel = lazy(() => import('./pages/gielda/krypto/KryptoPortfel'))
const KryptoAnaliza = lazy(() => import('./pages/gielda/krypto/KryptoAnaliza'))
const AnalysisLayout = lazy(() => import('./pages/analysis/AnalysisLayout'))
const Bilans = lazy(() => import('./pages/analysis/Bilans'))
const Przychody = lazy(() => import('./pages/analysis/Przychody'))
const Wydatki = lazy(() => import('./pages/analysis/Wydatki'))
const Kategorie = lazy(() => import('./pages/analysis/Kategorie'))
const Statystyki = lazy(() => import('./pages/analysis/Statystyki'))
const Samochod = lazy(() => import('./pages/Samochod'))
const WspolneLista = lazy(() => import('./pages/wspolne/WspolneLista'))
const WspolneGrupa = lazy(() => import('./pages/wspolne/WspolneGrupa'))
const WspolneShell = lazy(() => import('./pages/wspolne/WspolneGrupa').then((m) => ({ default: m.WspolneShell })))
const InvestmentCalculator = lazy(() => import('./pages/InvestmentCalculator'))
const PublicCalculator = lazy(() => import('./pages/PublicCalculator'))

const PAGE_TITLES: [string, string][] = [
  ['/polityka-prywatnosci', 'Polityka prywatności'],
  ['/regulamin', 'Regulamin usługi'],
  // The phrase people search for, not the slogan - see the note on <title>
  // in index.html. Google renders JavaScript, so this is the title it
  // indexes; changing only the static one would be undone on load.
  ['/', 'Darmowa aplikacja do budżetu domowego'],
  ['/logowanie', 'Logowanie'],
  ['/register', 'Rejestracja'],
  ['/zapomnialem-hasla', 'Reset hasła'],
  ['/reset-hasla', 'Reset hasła'],
  ['/zweryfikuj-email', 'Weryfikacja e-mail'],
  ['/onboarding', 'Ustaw skietę pod siebie'],
  ['/moje-konto', 'Moje konto'],
  ['/redakcja', 'Redakcja artykułów'],
  ['/admin/uzytkownicy/', 'Szczegóły użytkownika'],
  ['/admin/uzytkownicy', 'Panel administratora'],
  ['/admin/feedback', 'Panel administratora'],
  ['/admin', 'Panel administratora'],
  ['/konta', 'Konta i lokaty'],
  ['/planowanie', 'Planowanie budżetu'],
  ['/timeline', 'Historia majątku'],
  ['/gielda/portfel', 'Portfel'],
  ['/gielda/dywidendy', 'Dywidendy'],
  ['/gielda/statystyki', 'Statystyki portfela'],
  ['/gielda/analiza-spolek', 'Analiza spółek'],
  ['/gielda/wiadomosci', 'Wiadomości'],
  ['/gielda/pit-38', 'Pomocnik PIT-38'],
  ['/gielda/krypto/portfel', 'Krypto - Portfel'],
  ['/gielda/krypto/analiza', 'Krypto - Analiza'],
  ['/gielda/krypto', 'Krypto'],
  ['/gielda', 'Giełda'],
  ['/budzet/bilans', 'Bilans'],
  ['/budzet/przychody', 'Przychody'],
  ['/budzet/wydatki', 'Wydatki'],
  ['/budzet/kategorie', 'Kategorie'],
  ['/budzet/statystyki', 'Statystyki'],
  ['/budzet/samochod', 'Samochód'],
  ['/wspolne', 'Wspólne rozliczenia'],
  ['/budzet', 'Budżet'],
  ['/kalkulator/lokata', 'Kalkulator lokaty - ile zostaje po podatku Belki'],
  ['/kalkulator/inflacja', 'Kalkulator inflacji - ile będą warte Twoje pieniądze'],
  ['/kalkulator/ikze', 'Kalkulator IKZE - zwrot podatku i wynik po latach'],
  ['/kalkulator/procent-skladany', 'Kalkulator procentu składanego po podatku Belki'],
  ['/kalkulator/podatek-belki', 'Kalkulator podatku Belki - ile zostaje z odsetek i zysku'],
  ['/kalkulator/cel-oszczednosciowy', 'Ile odkładać miesięcznie na cel - kalkulator oszczędzania'],
  ['/kalkulator/podzial-czynszu', 'Kalkulator podziału czynszu - ile płaci każdy współlokator'],
  ['/kalkulator/kto-komu-ile', 'Kalkulator kto komu ile - rozliczenie wyjazdu ze znajomymi'],
  ['/kalkulator', 'Kalkulator inwestycyjny - lokata, obligacje czy giełda'],
  ['/artykuly', 'Artykuły o finansach osobistych'],
  ['/analiza', 'Analiza'],
  ['/moj-rok', 'Twój rok w skiecie'],
  ['/pit-38', 'Kalkulator PIT-38: FIFO i kursy NBP z Twoich transakcji'],
  ['/rozliczenia', 'Rozliczenie wydatków ze znajomymi za darmo'],
  ['/dashboard', 'Dashboard'],
]

function AdminIndexRedirect() {
  const { user } = useAuth()
  if (user?.is_staff) return <Navigate to="uzytkownicy" replace />
  if (user?.profile.permissions.includes('stats.view')) return <Navigate to="statystyki" replace />
  if (user?.profile.permissions.includes('invites.manage')) return <Navigate to="zaproszenia-grupowe" replace />
  return <Navigate to="/dashboard" replace />
}

// Matched exactly rather than as a prefix: '/' prefixes everything, and
// '/artykuly' prefixes every article, whose own title (ArticleDetail) has to
// be the one that sticks.
const EXACT_TITLE_PATHS = new Set(['/', '/artykuly'])

function useDocumentTitle() {
  const location = useLocation()
  const { t } = useLanguage()
  useEffect(() => {
    const match = PAGE_TITLES.find(([path]) =>
      EXACT_TITLE_PATHS.has(path) ? location.pathname === path : location.pathname.startsWith(path),
    )
    document.title = match ? searchTitle(t(match[1])) : 'skieta'
  }, [location.pathname, t])
}

// Only the routes that are actually public/crawlable (see robots.txt) get a
// canonical tag pointing at themselves - everything else (the app itself,
// behind login) points back at the landing page, since that's the one real
// entry point search engines should treat as canonical for those paths.
const CANONICAL_SELF_PATHS = [
  '/',
  '/artykuly',
  '/polityka-prywatnosci',
  '/regulamin',
  '/kalkulator',
  '/kalkulator/procent-skladany',
  '/kalkulator/podatek-belki',
  '/kalkulator/cel-oszczednosciowy',
  '/kalkulator/lokata',
  '/kalkulator/inflacja',
  '/kalkulator/ikze',
  '/kalkulator/podzial-czynszu',
  '/kalkulator/kto-komu-ile',
  '/pit-38',
  '/rozliczenia',
]

function useCanonicalLink() {
  const location = useLocation()
  useEffect(() => {
    let tag = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!tag) {
      tag = document.createElement('link')
      tag.rel = 'canonical'
      document.head.appendChild(tag)
    }
    const isSelfCanonical =
      CANONICAL_SELF_PATHS.includes(location.pathname) || location.pathname.startsWith('/artykuly/')
    const path = isSelfCanonical ? location.pathname : '/'
    tag.href = `${window.location.origin}${path}`
  }, [location.pathname])
}

export default function App() {
  useDocumentTitle()
  useCanonicalLink()
  useLogVisit()
  return (
    <Suspense fallback={<PageLoader />}>
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/witaj" element={<Navigate to="/" replace />} />
      <Route path="/polityka-prywatnosci" element={<PrivacyPolicy />} />
      <Route path="/regulamin" element={<Terms />} />
      <Route path="/artykuly" element={<ArticlesIndex />} />
      <Route path="/artykuly/:slug" element={<ArticleDetail />} />
      <Route path="/logowanie" element={<Login />} />
      <Route path="/login" element={<Navigate to="/logowanie" replace />} />
      <Route path="/register" element={<Register />} />
      <Route path="/zapomnialem-hasla" element={<ForgotPassword />} />
      <Route path="/reset-hasla" element={<ResetPassword />} />
      <Route path="/zweryfikuj-email" element={<VerifyEmail />} />
      <Route path="/anuluj-usuniecie" element={<CancelDeletion />} />
      <Route path="/wypisz-z-przypomnien" element={<UnsubscribeReengagement />} />
      <Route path="/kalkulator" element={<PublicCalculator />} />
      <Route path="/kalkulator/procent-skladany" element={<CompoundInterest />} />
      <Route path="/kalkulator/podatek-belki" element={<BelkaTax />} />
      <Route path="/kalkulator/cel-oszczednosciowy" element={<SavingsGoal />} />
      <Route path="/kalkulator/lokata" element={<Deposit />} />
      <Route path="/kalkulator/inflacja" element={<Inflation />} />
      <Route path="/kalkulator/ikze" element={<Ikze />} />
      <Route path="/kalkulator/podzial-czynszu" element={<RentSplit />} />
      <Route path="/kalkulator/kto-komu-ile" element={<TripSplit />} />
      <Route path="/pit-38" element={<Pit38Landing />} />
      <Route path="/rozliczenia" element={<RozliczeniaLanding />} />
      {/* Open to anyone with the link - friends splitting a trip need no
          account. Signed-in people get the usual app frame around it. */}
      <Route path="/wspolne/:token" element={<WspolneShell />}>
        <Route index element={<WspolneGrupa />} />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/konta" element={<Banking />} />
          <Route path="/planowanie" element={<Planowanie />} />
          <Route path="/timeline" element={<Timeline />} />
          <Route path="/moj-rok" element={<YearReview />} />
          <Route path="/moje-konto" element={<Account />} />
          <Route element={<EditorRoute />}>
            <Route path="/redakcja" element={<Redakcja />} />
          </Route>
          <Route element={<AdminRoute />}>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<AdminIndexRedirect />} />
              <Route path="uzytkownicy" element={<AdminUsers />} />
              <Route path="feedback" element={<AdminFeedback />} />
              <Route path="statystyki" element={<AdminStatystyki />} />
              <Route path="prosby-o-dostep" element={<AdminAccessRequests />} />
              <Route path="zaproszenia-grupowe" element={<AdminGroupInvites />} />
              <Route path="promocja-startowa" element={<AdminLandingPromotions />} />
              <Route path="artykuly" element={<AdminArticlesVisibility />} />
              <Route path="role" element={<AdminRole />} />
            </Route>
            <Route path="/admin/uzytkownicy/:id" element={<AdminUserDetail />} />
          </Route>

          <Route path="/gielda" element={<GieldaLayout />}>
            <Route index element={<Navigate to="portfel" replace />} />
            <Route path="portfel" element={<Portfel />} />
            <Route path="dywidendy" element={<Dywidendy />} />
            <Route path="statystyki" element={<StatystykiPortfela />} />
            <Route path="analiza-spolek" element={<AnalizaSpolek />} />
            <Route path="wiadomosci" element={<Wiadomosci />} />
            <Route path="pit-38" element={<Pit38 />} />
            <Route path="krypto" element={<KryptoLayout />}>
              <Route index element={<Navigate to="portfel" replace />} />
              <Route path="portfel" element={<KryptoPortfel />} />
              <Route path="analiza" element={<KryptoAnaliza />} />
            </Route>
          </Route>

          <Route path="/budzet" element={<AnalysisLayout />}>
            <Route index element={<Navigate to="bilans" replace />} />
            <Route path="bilans" element={<Bilans />} />
            <Route path="przychody" element={<Przychody />} />
            <Route path="wydatki" element={<Wydatki />} />
            <Route path="kategorie" element={<Kategorie />} />
            <Route path="statystyki" element={<Statystyki />} />
            <Route path="samochod" element={<Samochod />} />
          </Route>
          {/* Shared expenses have their own place in the top bar now; the old
              tab address inside Budżet keeps working for bookmarks and for
              anyone who was mid-signup with it as their way back. */}
          <Route path="/wspolne" element={<WspolneLista />} />
          <Route path="/budzet/wspolne" element={<Navigate to="/wspolne" replace />} />
          {/* Lived at the top level for a day before moving in with the rest
              of the budget - cheaper to keep the old address working than to
              hand anyone who bookmarked it a 404. */}
          <Route path="/samochod" element={<Navigate to="/budzet/samochod" replace />} />

          <Route path="/analiza" element={<InvestmentCalculator />} />
          {/* Old budget-analysis URLs, kept working under their new /budzet
              path now that /analiza means the investment calculator instead. */}
          <Route path="/analiza/bilans" element={<Navigate to="/budzet/bilans" replace />} />
          <Route path="/analiza/przychody" element={<Navigate to="/budzet/przychody" replace />} />
          <Route path="/analiza/wydatki" element={<Navigate to="/budzet/wydatki" replace />} />
          <Route path="/analiza/kategorie" element={<Navigate to="/budzet/kategorie" replace />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
    </Suspense>
  )
}
