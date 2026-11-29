import { useMemo, useState } from 'react'
import CalculatorShell, { Field, NumberInput } from '../../components/CalculatorShell'
import { num } from '../../lib/calculators'
import { useLanguage } from '../../i18n/LanguageContext'
import { trackEvent } from '../../lib/analytics'
import { formatMoney, formatNumber } from '../../lib/format'
import {
  MAX_PEOPLE_PER_ROOM,
  MAX_ROOMS,
  decodeRentState,
  encodeRentState,
  splitRent,
  type RentInput,
  type RentProblem,
} from '../../lib/rentSplit'

// Who pays how much when the rooms of a shared flat differ. Made to be sent
// on: the result goes to the flat's group chat with a link that opens the
// same numbers, and every flatmate who opens it lands on skieta.
const PATH = '/kalkulator/podzial-czynszu'

interface RoomDraft {
  key: number
  name: string
  area: string
  people: number
}

const DEFAULT_ROOMS: RoomDraft[] = [
  { key: 1, name: '', area: '16', people: 1 },
  { key: 2, name: '', area: '12', people: 1 },
  { key: 3, name: '', area: '9', people: 1 },
]

const PROBLEMS: Record<RentProblem, string> = {
  no_rooms: 'Dodaj co najmniej jeden pokój.',
  room_without_area: 'Wpisz metraż każdego pokoju.',
  no_flat_area: 'Wpisz metraż całego mieszkania.',
  rooms_exceed_flat: 'Pokoje mają razem więcej metrów niż całe mieszkanie. Sprawdź metraż.',
}

const PANEL = 'rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5 shadow-sm'
const PRIMARY =
  'rounded-full bg-accent-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-accent-800 disabled:opacity-50'
const SECONDARY =
  'rounded-full border border-accent-300 dark:border-accent-700 px-5 py-2.5 text-sm font-semibold text-accent-800 dark:text-accent-300 transition hover:bg-accent-50 dark:hover:bg-accent-900/40'

function initialState(): { rent: string; bills: string; flatArea: string; rooms: RoomDraft[]; fromLink: boolean } {
  const shared = typeof window !== 'undefined' ? decodeRentState(window.location.hash) : null
  if (shared && shared.rooms.length > 0) {
    return {
      rent: String(shared.rent),
      bills: String(shared.bills),
      flatArea: String(shared.flatArea),
      rooms: shared.rooms.map((r, i) => ({ key: i + 1, name: r.name, area: String(r.area), people: r.people })),
      fromLink: true,
    }
  }
  return { rent: '3600', bills: '400', flatArea: '60', rooms: DEFAULT_ROOMS, fromLink: false }
}

function signed(value: number): string {
  // Below half a grosz the difference is rounding, not a real one.
  if (Math.abs(value) < 0.005) return formatMoney(0)
  return value > 0 ? `+${formatMoney(value)}` : formatMoney(value)
}

export default function RentSplit() {
  const { t } = useLanguage()
  const [initial] = useState(initialState)
  const [rent, setRent] = useState(initial.rent)
  const [bills, setBills] = useState(initial.bills)
  const [flatArea, setFlatArea] = useState(initial.flatArea)
  const [rooms, setRooms] = useState<RoomDraft[]>(initial.rooms)
  const [copied, setCopied] = useState(false)
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const input: RentInput = useMemo(
    () => ({
      rent: num(rent),
      bills: num(bills),
      flatArea: num(flatArea),
      rooms: rooms.map((r) => ({ name: r.name.trim(), area: num(r.area), people: r.people })),
    }),
    [rent, bills, flatArea, rooms],
  )
  const result = useMemo(() => splitRent(input), [input])

  function roomLabel(index: number): string {
    return input.rooms[index]?.name || t('Pokój {0}', String(index + 1))
  }

  function peopleLabel(people: number): string {
    return people === 1 ? t('1 osoba') : t('{0} osoby', String(people))
  }

  function updateRoom(key: number, patch: Partial<RoomDraft>) {
    setRooms((current) => current.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  function addRoom() {
    setRooms((current) =>
      current.length >= MAX_ROOMS
        ? current
        : [...current, { key: Math.max(0, ...current.map((r) => r.key)) + 1, name: '', area: '10', people: 1 }],
    )
  }

  function removeRoom(key: number) {
    setRooms((current) => (current.length <= 1 ? current : current.filter((r) => r.key !== key)))
  }

  function shareText(): string {
    if (!result.ok) return ''
    const lines = [
      t(
        'Podział czynszu: {0} + rachunki {1}, mieszkanie {2} m²',
        formatMoney(input.rent),
        formatMoney(input.bills),
        formatNumber(input.flatArea, 0),
      ),
    ]
    result.rooms.forEach((share, i) => {
      const area = formatNumber(share.room.area, share.room.area % 1 ? 1 : 0)
      lines.push(
        share.room.people > 1
          ? t(
              '{0} ({1} m², {2} os.): {3}, czyli {4} na osobę',
              roomLabel(i),
              area,
              String(share.room.people),
              formatMoney(share.total),
              formatMoney(share.perPerson),
            )
          : t('{0} ({1} m²): {2}', roomLabel(i), area, formatMoney(share.total)),
      )
    })
    return lines.join('\n')
  }

  function shareUrl(): string {
    return `${window.location.origin}${PATH}#${encodeRentState(input)}`
  }

  async function copy() {
    if (!result.ok) return
    trackEvent('calculator_shared', { kind: 'rent_split' })
    try {
      await navigator.clipboard.writeText(`${shareText()}\n${t('Policzone w skiecie:')} ${shareUrl()}`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
    }
  }

  async function share() {
    if (!result.ok) return
    trackEvent('calculator_shared', { kind: 'rent_split' })
    try {
      await navigator.share({ title: t('Podział czynszu'), text: shareText(), url: shareUrl() })
    } catch {
      // Closed the share sheet - nothing to do.
    }
  }

  return (
    <CalculatorShell
      path={PATH}
      title="Kalkulator podziału czynszu: ile płaci każdy współlokator"
      lead="Pokoje są różne, a czynsz jeden. Kuchnię, łazienkę i przedpokój dzielicie po równo, a za swój pokój każdy płaci według jego metrów. Wynik wyślesz współlokatorom jednym linkiem."
      method={[
        'Czynsz dzielimy na metry: czynsz za mieszkanie podzielony przez metraż całego mieszkania daje cenę jednego metra.',
        'Za metry pokoju płacą osoby, które w nim mieszkają. Para w jednym pokoju dzieli jego koszt na pół.',
        'Wspólne metry (całe mieszkanie minus pokoje: kuchnia, łazienka, przedpokój) każda osoba płaci po równo.',
        'Rachunki za prąd, gaz i internet dzielimy po równo na osobę, bo zużycie trudno przypisać do pokoju.',
        'Kwoty są zaokrąglone do grosza tak, żeby razem dały dokładnie czynsz i rachunki.',
      ]}
      faq={[
        {
          question: 'Po równo czy według metrażu?',
          answer:
            'Po równo jest najprościej i działa, gdy pokoje są podobne. Gdy jeden pokój jest wyraźnie większy, podział według metrażu jest uczciwszy: części wspólne wszyscy dzielą po równo, a za pokój każdy płaci według jego metrów. Kalkulator pokazuje oba warianty obok siebie.',
        },
        {
          question: 'A jeśli pokój ma balkon albo własną łazienkę?',
          answer:
            'Dopisz do jego metrażu tyle metrów, na ile się umówicie, na przykład 2-3 m² za balkon. Reszta przeliczy się sama, a suma dalej zgodzi się z czynszem.',
        },
        {
          question: 'Para w jednym pokoju płaci mniej na osobę?',
          answer:
            'Tak, bo dzieli metry swojego pokoju na dwie osoby, a za części wspólne i rachunki płaci jak dwie osoby. Jeśli umawiacie się inaczej, dopisz parze kilka metrów do pokoju.',
        },
        {
          question: 'Jak podzielić kaucję?',
          answer:
            'Najczęściej tak samo jak czynsz, bo po wyprowadzce wraca w tych samych proporcjach. Wpisz kaucję w miejsce czynszu, a rachunki ustaw na zero.',
        },
        {
          question: 'Jak rozliczać rachunki co miesiąc?',
          answer:
            'Załóżcie wspólne rozliczenie mieszkania w skiecie. Każdy dopisuje, co zapłacił, na przykład prąd albo środki czystości, a aplikacja liczy, kto komu ile oddaje. Za darmo i bez reklam.',
        },
      ]}
      articles={[
        { slug: 'budzet-pary-wspolne-konto-osobne-czy-mieszane', title: 'Budżet pary - wspólne konto, osobne czy mieszane' },
        { slug: 'jak-rozliczyc-wyjazd-ze-znajomymi', title: 'Jak rozliczyć wyjazd ze znajomymi: kto komu ile' },
        { slug: 'gdzie-znikaja-pieniadze-wydatki-ktorych-nie-widac', title: 'Gdzie znikają pieniądze - wydatki, których nie widać' },
      ]}
      cta={{
        title: 'Rachunki co miesiąc? Rozliczajcie je w skiecie',
        text: 'Wspólne rozliczenie mieszkania: każdy dopisuje z telefonu, co zapłacił, a skieta liczy, kto komu ile oddaje, najmniejszą liczbą przelewów. Za darmo, bez reklam i bez dziennego limitu wpisów.',
        label: 'Załóż rozliczenie mieszkania →',
        signedInLabel: 'Załóż rozliczenie mieszkania →',
        to: '/wspolne?nowe=mieszkanie',
        source: 'rent_calc',
      }}
      disclaimer="Wynik to propozycja podziału na podstawie wpisanych liczb. Kto i jak płaci właścicielowi mieszkania, ustalacie między sobą i w umowie najmu."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <form className={`space-y-4 ${PANEL}`} onSubmit={(e) => e.preventDefault()}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Czynsz za mieszkanie" hint="Najem i opłaty administracyjne, miesięcznie">
              <NumberInput value={rent} onChange={setRent} step="50" suffix="zł" />
            </Field>
            <Field label="Rachunki" hint="Prąd, gaz, internet: po równo na osobę">
              <NumberInput value={bills} onChange={setBills} step="10" suffix="zł" />
            </Field>
          </div>
          <Field label="Metraż całego mieszkania">
            <NumberInput value={flatArea} onChange={setFlatArea} step="1" suffix="m²" />
          </Field>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">{t('Pokoje')}</legend>
            <div
              className="grid grid-cols-[minmax(0,1fr)_5.5rem_4rem_2rem] gap-2 text-xs text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            >
              <span>{t('Kto mieszka')}</span>
              <span>{t('Metraż')}</span>
              <span>{t('Osoby')}</span>
              <span />
            </div>
            {rooms.map((room, index) => (
              <div key={room.key} className="grid grid-cols-[minmax(0,1fr)_5.5rem_4rem_2rem] items-center gap-2">
                <input
                  type="text"
                  value={room.name}
                  maxLength={40}
                  placeholder={t('Pokój {0}', String(index + 1))}
                  aria-label={t('Kto mieszka w pokoju {0}', String(index + 1))}
                  onChange={(e) => updateRoom(room.key, { name: e.target.value })}
                  className="w-full min-w-0 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-base text-slate-900 dark:text-slate-100 focus:border-accent-500 focus:outline-none"
                />
                <span className="flex items-center rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 focus-within:border-accent-500">
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.5"
                    value={room.area}
                    aria-label={t('Metraż pokoju {0}', String(index + 1))}
                    onChange={(e) => updateRoom(room.key, { area: e.target.value })}
                    className="w-full min-w-0 rounded-md bg-transparent px-2 py-2 text-base text-slate-900 dark:text-slate-100 focus:outline-none"
                  />
                  <span className="shrink-0 pr-2 text-sm text-slate-400 dark:text-slate-500">m²</span>
                </span>
                <select
                  value={room.people}
                  aria-label={t('Osoby w pokoju {0}', String(index + 1))}
                  onChange={(e) => updateRoom(room.key, { people: Number(e.target.value) })}
                  className="w-full rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-2 text-base text-slate-900 dark:text-slate-100 focus:border-accent-500 focus:outline-none"
                >
                  {Array.from({ length: MAX_PEOPLE_PER_ROOM }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => removeRoom(room.key)}
                  disabled={rooms.length <= 1}
                  aria-label={t('Usuń pokój {0}', String(index + 1))}
                  className="h-9 w-8 rounded-md text-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                >
                  ×
                </button>
              </div>
            ))}
            {rooms.length < MAX_ROOMS && (
              <button
                type="button"
                onClick={addRoom}
                className="text-sm font-semibold text-accent-700 hover:underline dark:text-accent-400"
              >
                {t('+ Dodaj pokój')}
              </button>
            )}
          </fieldset>
        </form>

        <div className={`space-y-4 ${PANEL}`} aria-live="polite">
          {initial.fromLink && (
            <p className="rounded-lg bg-accent-50 dark:bg-accent-950/40 px-3 py-2 text-sm text-accent-800 dark:text-accent-300">
              {t('To podział z linku od współlokatora. Jeśli coś się nie zgadza, popraw liczby.')}
            </p>
          )}
          {!result.ok ? (
            <p className="text-base font-semibold text-amber-700 dark:text-amber-400">{t(PROBLEMS[result.problem])}</p>
          ) : (
            <>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                {t('Kto ile płaci co miesiąc')}
              </h2>
              <ul className="divide-y divide-slate-100 dark:divide-slate-700">
                {result.rooms.map((share, i) => {
                  const equalForRoom = share.equal
                  return (
                    <li key={rooms[i]?.key ?? i} className="py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900 dark:text-slate-100">{roomLabel(i)}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {formatNumber(share.room.area, share.room.area % 1 ? 1 : 0)} m² · {peopleLabel(share.room.people)}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-xl font-extrabold tabular-nums text-accent-700 dark:text-accent-400">
                            {formatMoney(share.total)}
                          </p>
                          {share.room.people > 1 && (
                            <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                              {t('{0} na osobę', formatMoney(share.perPerson))}
                            </p>
                          )}
                        </div>
                      </div>
                      <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {t(
                          'Czynsz {0} + rachunki {1}. Po równo byłoby {2} ({3}).',
                          formatMoney(share.rent),
                          formatMoney(share.bills),
                          formatMoney(equalForRoom),
                          signed(share.total - equalForRoom),
                        )}
                      </p>
                    </li>
                  )
                })}
              </ul>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {t(
                  'Metr mieszkania kosztuje {0}. Wspólne {1} m² (kuchnia, łazienka, przedpokój) to {2} czynszu na osobę.',
                  formatMoney(result.perSquareMetre),
                  formatNumber(result.commonArea, result.commonArea % 1 ? 1 : 0),
                  formatMoney(result.commonPerPerson),
                )}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {canShare && (
                  <button type="button" className={`${PRIMARY} flex-1 sm:hidden`} onClick={share}>
                    {t('Wyślij współlokatorom')}
                  </button>
                )}
                <button
                  type="button"
                  className={`${canShare ? `${SECONDARY} flex-1 sm:flex-none` : PRIMARY} ${canShare ? 'sm:hidden' : ''}`}
                  onClick={copy}
                >
                  {copied ? t('Skopiowane ✓') : t('Skopiuj podział z linkiem')}
                </button>
                {canShare && (
                  <button type="button" className={`${PRIMARY} hidden sm:block`} onClick={copy}>
                    {copied ? t('Skopiowane ✓') : t('Skopiuj podział z linkiem')}
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-400 dark:text-slate-500">
                {t('Link otwiera ten sam podział. Liczby są w samym linku, nie zapisujemy ich nigdzie.')}
              </p>
            </>
          )}
        </div>
      </div>
    </CalculatorShell>
  )
}
