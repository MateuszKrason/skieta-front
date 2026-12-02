import { useMemo, useState } from 'react'
import CalculatorShell from '../../components/CalculatorShell'
import { num } from '../../lib/calculators'
import { useLanguage } from '../../i18n/LanguageContext'
import { trackEvent } from '../../lib/analytics'
import { formatMoney } from '../../lib/format'
import {
  MAX_EXPENSES,
  MAX_PEOPLE,
  decodeTripState,
  encodeTripState,
  removePerson,
  settleTrip,
  type TripInput,
  type TripProblem,
} from '../../lib/tripSplit'

// Who owes whom after a trip, without an account. Made to be posted in the
// group chat: the result goes out as text plus a link that opens the same
// expenses, and every friend who opens it lands on skieta - the loop that
// brought every outside sign-up so far, minus the account the organiser used
// to need before the first expense.
const PATH = '/kalkulator/kto-komu-ile'

interface ExpenseDraft {
  key: number
  title: string
  amount: string
  payer: number
  /** Empty: everyone. */
  forWhom: number[]
}

interface Draft {
  name: string
  people: string[]
  expenses: ExpenseDraft[]
}

const EXAMPLE: Draft = {
  name: '',
  people: ['Ola', 'Kuba', 'Ania'],
  expenses: [
    { key: 1, title: 'Domek', amount: '1200', payer: 0, forWhom: [] },
    { key: 2, title: 'Zakupy', amount: '360', payer: 1, forWhom: [] },
    { key: 3, title: 'Paliwo', amount: '240', payer: 2, forWhom: [] },
  ],
}

const EMPTY: Draft = {
  name: '',
  people: ['', ''],
  expenses: [{ key: 1, title: '', amount: '', payer: 0, forWhom: [] }],
}

const PROBLEMS: Record<TripProblem, string> = {
  too_few_people: 'Do rozliczenia potrzebne są co najmniej dwie osoby.',
  no_expenses: 'Wpisz co najmniej jeden wydatek z kwotą.',
}

const PANEL = 'rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5 shadow-sm'
const INPUT =
  'w-full min-w-0 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-base text-slate-900 dark:text-slate-100 focus:border-accent-500 focus:outline-none'
const PRIMARY =
  'rounded-full bg-accent-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-accent-800 disabled:opacity-50'
const SECONDARY =
  'rounded-full border border-accent-300 dark:border-accent-700 px-5 py-2.5 text-sm font-semibold text-accent-800 dark:text-accent-300 transition hover:bg-accent-50 dark:hover:bg-accent-900/40'
const REMOVE =
  'h-9 w-8 shrink-0 rounded-md text-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700 dark:hover:text-slate-200'

function initialState(): Draft & { fromLink: boolean } {
  const shared = typeof window !== 'undefined' ? decodeTripState(window.location.hash) : null
  if (shared) {
    return {
      name: shared.name,
      people: shared.people,
      expenses: shared.expenses.map((e, i) => ({ ...e, key: i + 1, amount: String(e.amount) })),
      fromLink: true,
    }
  }
  return { ...EXAMPLE, fromLink: false }
}

function peopleCount(n: number, t: (s: string, ...a: string[]) => string): string {
  if (n === 1) return t('1 osoba')
  return n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? t('{0} osoby', String(n)) : t('{0} osób', String(n))
}

export default function TripSplit() {
  const { t } = useLanguage()
  const [initial] = useState(initialState)
  const [draft, setDraft] = useState<Draft>({ name: initial.name, people: initial.people, expenses: initial.expenses })
  const [copied, setCopied] = useState(false)
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const input: TripInput = useMemo(
    () => ({
      name: draft.name,
      people: draft.people.map((p) => p.trim()),
      expenses: draft.expenses.map((e) => ({ title: e.title.trim(), amount: num(e.amount), payer: e.payer, forWhom: e.forWhom })),
    }),
    [draft],
  )
  const result = useMemo(() => settleTrip(input), [input])

  function personLabel(index: number): string {
    return input.people[index] || t('Osoba {0}', String(index + 1))
  }

  function setPerson(index: number, name: string) {
    setDraft((d) => ({ ...d, people: d.people.map((p, i) => (i === index ? name : p)) }))
  }

  function addPerson() {
    setDraft((d) => (d.people.length >= MAX_PEOPLE ? d : { ...d, people: [...d.people, ''] }))
  }

  function dropPerson(index: number) {
    setDraft((d) => {
      if (d.people.length <= 2) return d
      const next = removePerson(
        { name: d.name, people: d.people, expenses: d.expenses.map((e) => ({ ...e, amount: 0 })) },
        index,
      )
      return {
        ...d,
        people: next.people,
        expenses: d.expenses.map((e, i) => ({ ...e, payer: next.expenses[i].payer, forWhom: next.expenses[i].forWhom })),
      }
    })
  }

  function updateExpense(key: number, patch: Partial<ExpenseDraft>) {
    setDraft((d) => ({ ...d, expenses: d.expenses.map((e) => (e.key === key ? { ...e, ...patch } : e)) }))
  }

  function addExpense() {
    setDraft((d) =>
      d.expenses.length >= MAX_EXPENSES
        ? d
        : {
            ...d,
            expenses: [
              ...d.expenses,
              { key: Math.max(0, ...d.expenses.map((e) => e.key)) + 1, title: '', amount: '', payer: 0, forWhom: [] },
            ],
          },
    )
  }

  function dropExpense(key: number) {
    setDraft((d) => (d.expenses.length <= 1 ? d : { ...d, expenses: d.expenses.filter((e) => e.key !== key) }))
  }

  /** Chips start with everyone on; switching one off lists the rest, and the last one cannot be switched off. */
  function toggleFor(expense: ExpenseDraft, person: number) {
    const everyone = draft.people.map((_, i) => i)
    const current = expense.forWhom.length > 0 ? expense.forWhom : everyone
    const next = current.includes(person) ? current.filter((i) => i !== person) : [...current, person]
    if (next.length === 0) return
    updateExpense(expense.key, { forWhom: next.length === everyone.length ? [] : next.sort((a, b) => a - b) })
  }

  function shareText(): string {
    if (!result.ok) return ''
    const title = input.name.trim() || t('Rozliczenie wyjazdu')
    const lines = [t('{0}: razem {1}, {2}', title, formatMoney(result.total), peopleCount(input.people.length, t))]
    if (result.transfers.length === 0) lines.push(t('Wszyscy są rozliczeni.'))
    for (const tr of result.transfers) {
      lines.push(t('{0} → {1}: {2}', personLabel(tr.from), personLabel(tr.to), formatMoney(tr.amount)))
    }
    return lines.join('\n')
  }

  function shareUrl(): string {
    return `${window.location.origin}${PATH}#${encodeTripState(input)}`
  }

  async function copy() {
    if (!result.ok) return
    trackEvent('calculator_shared', { kind: 'trip_split' })
    try {
      await navigator.clipboard.writeText(`${shareText()}\n${t('Szczegóły:')} ${shareUrl()}`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
    }
  }

  async function share() {
    if (!result.ok) return
    trackEvent('calculator_shared', { kind: 'trip_split' })
    try {
      await navigator.share({ title: input.name.trim() || t('Rozliczenie wyjazdu'), text: shareText(), url: shareUrl() })
    } catch {
      // Closed the share sheet - nothing to do.
    }
  }

  return (
    <CalculatorShell
      path={PATH}
      title="Kalkulator kto komu ile: rozliczenie wyjazdu ze znajomymi"
      lead="Wpisz, kto ile zapłacił, a kalkulator policzy, kto komu ile oddaje, najmniejszą liczbą przelewów. Bez konta. Wynik wyślesz na grupę jednym linkiem."
      method={[
        'Każdy wydatek dzielimy po równo między osoby, których dotyczy, z dokładnością do grosza.',
        'Bilans osoby to to, ile zapłaciła, minus jej część wszystkich wydatków. Na plusie dostaje pieniądze, na minusie oddaje.',
        'Przelewy: najpierw szukamy osób, które mogą rozliczyć się tylko między sobą, a w każdej takiej grupie osoba, która oddaje najwięcej, płaci tej, która dostaje najwięcej. Dzięki temu przelewów jest tak mało, jak się da.',
        'Grosze, które nie dzielą się równo, trafiają do osób wyżej na liście, więc suma zawsze się zgadza. Tak samo liczy wspólne rozliczenie w skiecie.',
      ]}
      faq={[
        {
          question: 'Co jeśli ktoś nie jadł obiadu albo nie jechał autem?',
          answer: 'Przy wydatku odznacz osoby, których nie dotyczy. Koszt podzieli się tylko między resztę.',
        },
        {
          question: 'Jak rozliczyć Sylwestra w domku?',
          answer:
            'Wpisz domek, zakupy i dojazd jako osobne wydatki, każdy z osobą, która płaciła. Jeśli ktoś dojechał na jedną noc, przy noclegu policz go osobno albo odznacz i rozlicz jego część ręcznie.',
        },
        {
          question: 'Czy trzeba zakładać konto?',
          answer:
            'Nie. Kalkulator działa bez konta, a wynik wyślesz znajomym linkiem. Konto przydaje się, gdy każdy ma dopisywać swoje wydatki sam albo płaciliście w euro: wspólne rozliczenie w skiecie przelicza 14 walut po kursie NBP z dnia wydatku.',
        },
        {
          question: 'Czy zapisujecie imiona i kwoty?',
          answer: 'Nie. Są tylko w linku, który wysyłasz, i w Twojej przeglądarce. Do nas nie trafiają.',
        },
        {
          question: 'Dlaczego przelewów jest mniej niż wydatków?',
          answer:
            'Bo liczy się tylko to, ile kto w sumie wyłożył i ile wynosi jego część. Nie trzeba oddawać za każdy wydatek osobno: zwykle wystarczy jeden przelew na osobę.',
        },
      ]}
      articles={[
        { slug: 'jak-rozliczyc-wyjazd-ze-znajomymi', title: 'Jak rozliczyć wyjazd ze znajomymi: kto komu ile' },
        { slug: 'alternatywa-dla-splitwise-bez-dziennego-limitu', title: 'Alternatywa dla Splitwise: rozliczenia bez dziennego limitu' },
        { slug: 'budzet-na-swieta-bez-styczniowego-kaca', title: 'Budżet na święta bez styczniowego kaca' },
      ]}
      cta={{
        title: 'Wyjazd jeszcze trwa? Niech każdy dopisuje sam',
        text: 'We wspólnym rozliczeniu w skiecie każdy dopisuje swoje wydatki z telefonu, także w euro po kursie NBP, a przelewy liczą się same. Za darmo, bez reklam i bez dziennego limitu wpisów.',
        label: 'Załóż wspólne rozliczenie →',
        signedInLabel: 'Załóż wspólne rozliczenie →',
        to: '/wspolne?nowe',
        source: 'split_calc',
      }}
      disclaimer="Wynik zależy od wpisanych kwot. Kalkulator liczy w złotych: wydatki w innych walutach przelicz przed wpisaniem albo załóż wspólne rozliczenie, które robi to po kursie NBP."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <form className={`space-y-5 ${PANEL}`} onSubmit={(e) => e.preventDefault()}>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            {t('Nazwa rozliczenia')}
            <input
              type="text"
              value={draft.name}
              maxLength={40}
              placeholder={t('np. Sylwester w górach')}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              className={`mt-1 ${INPUT}`}
            />
          </label>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">{t('Kto się rozlicza')}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {draft.people.map((person, index) => (
                <div key={index} className="flex items-center gap-1">
                  <input
                    type="text"
                    value={person}
                    maxLength={30}
                    placeholder={t('Osoba {0}', String(index + 1))}
                    aria-label={t('Imię osoby {0}', String(index + 1))}
                    onChange={(e) => setPerson(index, e.target.value)}
                    className={INPUT}
                  />
                  <button
                    type="button"
                    onClick={() => dropPerson(index)}
                    disabled={draft.people.length <= 2}
                    aria-label={t('Usuń osobę {0}', String(index + 1))}
                    className={REMOVE}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            {draft.people.length < MAX_PEOPLE && (
              <button type="button" onClick={addPerson} className="text-sm font-semibold text-accent-700 hover:underline dark:text-accent-400">
                {t('+ Dodaj osobę')}
              </button>
            )}
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">{t('Wydatki')}</legend>
            {draft.expenses.map((expense, index) => {
              const everyone = expense.forWhom.length === 0
              return (
                <div key={expense.key} className="space-y-2 rounded-lg border border-slate-200 dark:border-slate-700 p-3">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={expense.title}
                      maxLength={40}
                      placeholder={t('Na co, np. domek')}
                      aria-label={t('Na co był wydatek {0}', String(index + 1))}
                      onChange={(e) => updateExpense(expense.key, { title: e.target.value })}
                      className={INPUT}
                    />
                    <span className="flex w-28 shrink-0 items-center rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 focus-within:border-accent-500">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={expense.amount}
                        placeholder="0"
                        aria-label={t('Kwota wydatku {0}', String(index + 1))}
                        onChange={(e) => updateExpense(expense.key, { amount: e.target.value })}
                        className="w-full min-w-0 rounded-md bg-transparent px-2 py-2 text-base text-slate-900 dark:text-slate-100 focus:outline-none"
                      />
                      <span className="shrink-0 pr-2 text-sm text-slate-400 dark:text-slate-500">zł</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => dropExpense(expense.key)}
                      disabled={draft.expenses.length <= 1}
                      aria-label={t('Usuń wydatek {0}', String(index + 1))}
                      className={REMOVE}
                    >
                      ×
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-slate-600 dark:text-slate-400">
                    <label className="flex items-center gap-1.5">
                      {t('Płaci')}
                      <select
                        value={expense.payer}
                        onChange={(e) => updateExpense(expense.key, { payer: Number(e.target.value) })}
                        className="rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5 text-sm text-slate-900 dark:text-slate-100"
                      >
                        {draft.people.map((_, i) => (
                          <option key={i} value={i}>
                            {personLabel(i)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <span className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('Za kogo')}>
                      {t('Za:')}
                      {draft.people.map((_, i) => {
                        const on = everyone || expense.forWhom.includes(i)
                        return (
                          <button
                            key={i}
                            type="button"
                            aria-pressed={on}
                            onClick={() => toggleFor(expense, i)}
                            className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                              on
                                ? 'border-accent-600 bg-accent-50 text-accent-800 dark:border-accent-500 dark:bg-accent-950/50 dark:text-accent-300'
                                : 'border-slate-300 text-slate-400 line-through dark:border-slate-600 dark:text-slate-500'
                            }`}
                          >
                            {personLabel(i)}
                          </button>
                        )
                      })}
                    </span>
                  </div>
                </div>
              )
            })}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {draft.expenses.length < MAX_EXPENSES && (
                <button type="button" onClick={addExpense} className="text-sm font-semibold text-accent-700 hover:underline dark:text-accent-400">
                  {t('+ Dodaj wydatek')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setDraft(EMPTY)}
                className="text-xs text-slate-400 hover:text-slate-600 hover:underline dark:text-slate-500 dark:hover:text-slate-300"
              >
                {t('Zacznij od zera')}
              </button>
            </div>
          </fieldset>
        </form>

        <div className={`space-y-4 self-start ${PANEL}`} aria-live="polite">
          {initial.fromLink && (
            <p className="rounded-lg bg-accent-50 dark:bg-accent-950/40 px-3 py-2 text-sm text-accent-800 dark:text-accent-300">
              {t('To rozliczenie z linku od znajomego. Jeśli coś się nie zgadza, popraw wydatki.')}
            </p>
          )}
          {!result.ok ? (
            <p className="text-base font-semibold text-amber-700 dark:text-amber-400">{t(PROBLEMS[result.problem])}</p>
          ) : (
            <>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">{t('Kto komu ile')}</h2>
              {result.transfers.length === 0 ? (
                <p className="text-base font-semibold text-accent-700 dark:text-accent-400">{t('Wszyscy są rozliczeni.')}</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-700">
                  {result.transfers.map((tr) => (
                    <li key={`${tr.from}-${tr.to}`} className="flex items-baseline justify-between gap-3 py-2.5">
                      <span className="min-w-0 truncate font-semibold text-slate-900 dark:text-slate-100">
                        {personLabel(tr.from)} <span className="text-slate-400">→</span> {personLabel(tr.to)}
                      </span>
                      <span className="shrink-0 text-xl font-extrabold tabular-nums text-accent-700 dark:text-accent-400">
                        {formatMoney(tr.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-sm tabular-nums">
                  <thead>
                    <tr className="text-left text-xs text-slate-400 dark:text-slate-500">
                      <th className="py-1.5 font-medium">{t('Osoba')}</th>
                      <th className="py-1.5 text-right font-medium">{t('Wyłożone')}</th>
                      <th className="py-1.5 text-right font-medium">{t('Część')}</th>
                      <th className="py-1.5 text-right font-medium">{t('Bilans')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.balances.map((b, i) => (
                      <tr key={i} className="border-t border-slate-100 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                        <td className="max-w-[8rem] truncate py-1.5">{personLabel(i)}</td>
                        <td className="py-1.5 text-right">{formatMoney(b.paid)}</td>
                        <td className="py-1.5 text-right">{formatMoney(b.share)}</td>
                        <td
                          className={`py-1.5 text-right font-semibold ${
                            b.net > 0 ? 'text-accent-700 dark:text-accent-400' : b.net < 0 ? 'text-rose-700 dark:text-rose-400' : ''
                          }`}
                        >
                          {b.net > 0 ? `+${formatMoney(b.net)}` : formatMoney(b.net)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {t('Razem {0}, {1}.', formatMoney(result.total), peopleCount(input.people.length, t))}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {canShare && (
                  <button type="button" className={`${PRIMARY} flex-1 sm:hidden`} onClick={share}>
                    {t('Wyślij na grupę')}
                  </button>
                )}
                <button
                  type="button"
                  className={`${canShare ? `${SECONDARY} flex-1 sm:flex-none` : PRIMARY} ${canShare ? 'sm:hidden' : ''}`}
                  onClick={copy}
                >
                  {copied ? t('Skopiowane ✓') : t('Skopiuj rozliczenie z linkiem')}
                </button>
                {canShare && (
                  <button type="button" className={`${PRIMARY} hidden sm:block`} onClick={copy}>
                    {copied ? t('Skopiowane ✓') : t('Skopiuj rozliczenie z linkiem')}
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-400 dark:text-slate-500">
                {t('Link otwiera to samo rozliczenie. Imiona i kwoty są w samym linku, nie zapisujemy ich nigdzie.')}
              </p>
            </>
          )}
        </div>
      </div>
    </CalculatorShell>
  )
}
