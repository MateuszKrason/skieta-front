import { distributeCents } from './splits'

// "Kto komu ile" without an account: who paid what on a trip, and the
// transfers that square everyone. The arithmetic is the shared-expenses
// one (backend splits/services.py), so the calculator and a real group in
// the app give the same answer for the same expenses:
// - each expense is split equally between the people it is for, in whole
//   grosze by largest remainder, the extra grosz going to whoever is
//   earlier on the list (resolve_shares / _distribute);
// - a person's balance is what they paid minus their parts;
// - the transfers are the fewest possible (simplify_debts): people who can
//   square among themselves are found first, and inside each such group the
//   biggest debtor pays the biggest creditor, in order - never more than
//   (people - 1) transfers, and nobody both pays and receives.

export const MAX_PEOPLE = 12
export const MAX_EXPENSES = 40
const MAX_NAME_LENGTH = 30
const MAX_TITLE_LENGTH = 40

export interface TripExpense {
  title: string
  /** zł */
  amount: number
  /** Index into `people`. */
  payer: number
  /** Indices of the people the expense is for; empty means everyone. */
  forWhom: number[]
}

export interface TripInput {
  name: string
  people: string[]
  expenses: TripExpense[]
}

export interface PersonBalance {
  /** zł paid for everybody. */
  paid: number
  /** zł of all expenses that are this person's part. */
  share: number
  /** paid - share: above zero gets money back, below zero pays. */
  net: number
}

export interface Transfer {
  from: number
  to: number
  /** zł */
  amount: number
}

export type TripProblem = 'too_few_people' | 'no_expenses'

export type TripResult =
  | { ok: true; total: number; balances: PersonBalance[]; transfers: Transfer[] }
  | { ok: false; problem: TripProblem }

/** The people an expense is split between, in list order; everyone when none (or none valid) is chosen. */
export function participants(expense: TripExpense, peopleCount: number): number[] {
  const chosen = [...new Set(expense.forWhom)].filter((i) => Number.isInteger(i) && i >= 0 && i < peopleCount)
  return chosen.length > 0 ? chosen.sort((a, b) => a - b) : Array.from({ length: peopleCount }, (_, i) => i)
}

/** Splits the people with something to settle into as many groups as possible that square among themselves. */
function selfSettlingGroups(nets: number[]): number[][] {
  const people = nets.map((_, i) => i).filter((i) => nets[i] !== 0)
  const full = (1 << people.length) - 1
  const sums = new Array<number>(full + 1).fill(0)
  const groupsIn = new Array<number>(full + 1).fill(0)
  for (let mask = 1; mask <= full; mask += 1) {
    const low = 31 - Math.clz32(mask & -mask)
    sums[mask] = sums[mask & (mask - 1)] + nets[people[low]]
    let best = 0
    for (let k = 0; k < people.length; k += 1) {
      if (mask & (1 << k)) best = Math.max(best, groupsIn[mask ^ (1 << k)])
    }
    groupsIn[mask] = best + (sums[mask] === 0 ? 1 : 0)
  }
  const groups: number[][] = []
  let current: number[] = []
  let mask = full
  while (mask) {
    const closes = sums[mask] === 0 ? 1 : 0
    if (closes && current.length > 0) {
      groups.push(current)
      current = []
    }
    let k = 0
    while (!(mask & (1 << k)) || groupsIn[mask ^ (1 << k)] + closes !== groupsIn[mask]) k += 1
    current.push(people[k])
    mask ^= 1 << k
  }
  if (current.length > 0) groups.push(current)
  return groups
}

/** Mirrors simplify_debts: the fewest transfers there can be. Nets and transfers in grosze.
 *
 * Pairing the biggest debtor with the biggest creditor over the whole group
 * is not enough for that: with +5, -3, -2, +4, -4 it needs four transfers where
 * three do. So people who can square among themselves are found first. */
export function simplifyDebts(nets: number[]): { from: number; to: number; cents: number }[] {
  const biggestDebt = (group: number[]) => Math.max(...group.map((i) => -nets[i]))
  return selfSettlingGroups(nets)
    .sort((a, b) => biggestDebt(b) - biggestDebt(a) || Math.min(...a) - Math.min(...b))
    .flatMap((group) => pairOff(nets, group))
}

function pairOff(nets: number[], group: number[]): { from: number; to: number; cents: number }[] {
  const debtors = group
    .map((i) => ({ i, left: -nets[i] }))
    .filter((d) => d.left > 0)
    .sort((a, b) => b.left - a.left || a.i - b.i)
  const creditors = group
    .map((i) => ({ i, left: nets[i] }))
    .filter((c) => c.left > 0)
    .sort((a, b) => b.left - a.left || a.i - b.i)
  const transfers: { from: number; to: number; cents: number }[] = []
  let d = 0
  let c = 0
  while (d < debtors.length && c < creditors.length) {
    const cents = Math.min(debtors[d].left, creditors[c].left)
    if (cents > 0) transfers.push({ from: debtors[d].i, to: creditors[c].i, cents })
    debtors[d].left -= cents
    creditors[c].left -= cents
    if (debtors[d].left === 0) d += 1
    if (creditors[c].left === 0) c += 1
  }
  return transfers
}

export function settleTrip(input: TripInput): TripResult {
  const count = input.people.length
  if (count < 2) return { ok: false, problem: 'too_few_people' }
  const expenses = input.expenses.filter((e) => Math.round(e.amount * 100) > 0 && e.payer >= 0 && e.payer < count)
  if (expenses.length === 0) return { ok: false, problem: 'no_expenses' }

  const paid = new Array<number>(count).fill(0)
  const share = new Array<number>(count).fill(0)
  for (const expense of expenses) {
    const cents = Math.round(expense.amount * 100)
    const who = participants(expense, count)
    const parts = distributeCents(cents, who.map(() => 1))
    paid[expense.payer] += cents
    who.forEach((person, k) => {
      share[person] += parts[k]
    })
  }
  const nets = paid.map((p, i) => p - share[i])
  return {
    ok: true,
    total: paid.reduce((a, b) => a + b, 0) / 100,
    balances: paid.map((p, i) => ({ paid: p / 100, share: share[i] / 100, net: nets[i] / 100 })),
    transfers: simplifyDebts(nets).map((t) => ({ from: t.from, to: t.to, amount: t.cents / 100 })),
  }
}

// The calculator's state as the part of a link after "#", so a settlement
// can be posted in the group chat and opened with the same numbers. After
// "#" on purpose: a browser never sends it to the server, so names and
// amounts stay out of server and analytics logs.
//
//   n=Sylwester&o=Ola,Kuba,Ania&w=Domek:1200:0:,Paliwo:240:2:0.2
//
// ":" and "," inside names and titles are percent-encoded, so they cannot
// be mistaken for separators.
export function encodeTripState(input: TripInput): string {
  const people = input.people.map((p) => encodeURIComponent(p.slice(0, MAX_NAME_LENGTH))).join(',')
  const expenses = input.expenses
    .map(
      (e) =>
        `${encodeURIComponent(e.title.slice(0, MAX_TITLE_LENGTH))}:${e.amount}:${e.payer}:${[...new Set(e.forWhom)].sort((a, b) => a - b).join('.')}`,
    )
    .join(',')
  const name = input.name.trim() ? `n=${encodeURIComponent(input.name.trim().slice(0, MAX_TITLE_LENGTH))}&` : ''
  return `${name}o=${people}&w=${expenses}`
}

function decodeText(value: string, limit: number): string | null {
  try {
    return decodeURIComponent(value).slice(0, limit)
  } catch {
    return null
  }
}

/** The state from a link's "#" part, or null when it is not one this calculator made. */
export function decodeTripState(hash: string): TripInput | null {
  const params = new Map<string, string>()
  for (const part of hash.replace(/^#/, '').split('&')) {
    const eq = part.indexOf('=')
    if (eq > 0) params.set(part.slice(0, eq), part.slice(eq + 1))
  }
  const peopleRaw = params.get('o')
  const expensesRaw = params.get('w')
  if (!peopleRaw || expensesRaw === undefined) return null

  const people: string[] = []
  for (const chunk of peopleRaw.split(',').slice(0, MAX_PEOPLE)) {
    const name = decodeText(chunk, MAX_NAME_LENGTH)
    if (name === null) return null
    people.push(name)
  }
  if (people.length < 2) return null

  const expenses: TripExpense[] = []
  for (const chunk of (expensesRaw ? expensesRaw.split(',') : []).slice(0, MAX_EXPENSES)) {
    const fields = chunk.split(':')
    if (fields.length !== 4) return null
    const title = decodeText(fields[0], MAX_TITLE_LENGTH)
    const amount = Number(fields[1])
    const payer = Number(fields[2])
    if (title === null || !Number.isFinite(amount) || !Number.isInteger(payer) || payer < 0 || payer >= people.length) return null
    const forWhom = fields[3]
      ? fields[3]
          .split('.')
          .map(Number)
          .filter((i) => Number.isInteger(i) && i >= 0 && i < people.length)
      : []
    expenses.push({ title, amount: Math.max(0, amount), payer, forWhom })
  }
  const name = params.has('n') ? (decodeText(params.get('n') ?? '', MAX_TITLE_LENGTH) ?? '') : ''
  return { name, people, expenses }
}

/** Removes person `index` and renumbers the expenses: theirs move to the first person, and they leave every "for whom" list. */
export function removePerson(input: TripInput, index: number): TripInput {
  const shift = (i: number) => (i > index ? i - 1 : i)
  return {
    ...input,
    people: input.people.filter((_, i) => i !== index),
    expenses: input.expenses.map((e) => ({
      ...e,
      payer: e.payer === index ? 0 : shift(e.payer),
      forWhom: e.forWhom.filter((i) => i !== index).map(shift),
    })),
  }
}
