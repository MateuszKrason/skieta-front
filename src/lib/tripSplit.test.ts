import { describe, expect, it } from 'vitest'
import { decodeTripState, encodeTripState, removePerson, settleTrip, simplifyDebts, type TripInput } from './tripSplit'

const TRIP: TripInput = {
  name: 'Sylwester',
  people: ['Ola', 'Kuba', 'Ania'],
  expenses: [
    { title: 'Domek', amount: 1200, payer: 0, forWhom: [] },
    { title: 'Zakupy', amount: 360, payer: 1, forWhom: [] },
    { title: 'Paliwo', amount: 240, payer: 2, forWhom: [] },
  ],
}

function settled(input: TripInput) {
  const result = settleTrip(input)
  if (!result.ok) throw new Error(result.problem)
  return result
}

describe('settleTrip', () => {
  it('works out who owes whom with the fewest transfers', () => {
    const result = settled(TRIP)
    expect(result.total).toBe(1800)
    expect(result.balances.map((b) => b.net)).toEqual([600, -240, -360])
    // The biggest debtor pays first: Ania 360, then Kuba 240, both to Ola.
    expect(result.transfers).toEqual([
      { from: 2, to: 0, amount: 360 },
      { from: 1, to: 0, amount: 240 },
    ])
  })

  it('splits an expense only between the people it is for', () => {
    const result = settled({
      ...TRIP,
      expenses: [...TRIP.expenses, { title: 'Obiad', amount: 90, payer: 0, forWhom: [0, 1] }],
    })
    // Ola and Kuba each owe 45 for the dinner Ola paid.
    expect(result.balances.map((b) => b.share)).toEqual([645, 645, 600])
    expect(result.balances.map((b) => b.net)).toEqual([645, -285, -360])
  })

  it('keeps every grosz: the extra one goes to whoever is earlier on the list', () => {
    const result = settled({ name: '', people: ['A', 'B', 'C'], expenses: [{ title: 'x', amount: 100, payer: 2, forWhom: [] }] })
    expect(result.balances.map((b) => b.share)).toEqual([33.34, 33.33, 33.33])
    expect(result.balances.reduce((s, b) => s + Math.round(b.net * 100), 0)).toBe(0)
    expect(result.transfers).toEqual([
      { from: 0, to: 2, amount: 33.34 },
      { from: 1, to: 2, amount: 33.33 },
    ])
  })

  it('needs two people and at least one expense', () => {
    expect(settleTrip({ ...TRIP, people: ['Ola'] })).toEqual({ ok: false, problem: 'too_few_people' })
    expect(settleTrip({ ...TRIP, expenses: [{ title: '', amount: 0, payer: 0, forWhom: [] }] })).toEqual({
      ok: false,
      problem: 'no_expenses',
    })
  })

  it('has nothing to transfer when everyone paid their part', () => {
    const result = settled({
      name: '',
      people: ['A', 'B'],
      expenses: [
        { title: 'x', amount: 50, payer: 0, forWhom: [] },
        { title: 'y', amount: 50, payer: 1, forWhom: [] },
      ],
    })
    expect(result.transfers).toEqual([])
  })
})

describe('simplifyDebts', () => {
  it('finds the people who can settle among themselves', () => {
    // 5 = 3 + 2 and 4 = 4: three transfers. Biggest-with-biggest over everybody needs four.
    expect(simplifyDebts([500, -300, -200, 400, -400])).toEqual([
      { from: 4, to: 3, cents: 400 },
      { from: 1, to: 0, cents: 300 },
      { from: 2, to: 0, cents: 200 },
    ])
  })

  it('always squares everybody, for as many people as the calculator takes', () => {
    let seed = 7
    const next = () => (seed = (seed * 16807) % 2147483647)
    for (let round = 0; round < 200; round += 1) {
      const people = 2 + (next() % 11)
      const nets = Array.from({ length: people - 1 }, () => ((next() % 9) - 4) * 1000)
      nets.push(-nets.reduce((a, b) => a + b, 0))
      const left = [...nets]
      const transfers = simplifyDebts(nets)
      for (const t of transfers) {
        expect(t.cents).toBeGreaterThan(0)
        left[t.from] += t.cents
        left[t.to] -= t.cents
      }
      expect(left.every((v) => v === 0)).toBe(true)
      expect(transfers.length).toBeLessThanOrEqual(Math.max(0, nets.filter((v) => v !== 0).length - 1))
    }
  })

  it('never needs more transfers than people minus one', () => {
    const transfers = simplifyDebts([500, -100, -100, -100, -200])
    expect(transfers.length).toBeLessThanOrEqual(4)
    expect(transfers.reduce((s, t) => s + t.cents, 0)).toBe(500)
  })
})

describe('trip state in a link', () => {
  it('comes back the same, names with commas and colons included', () => {
    const input: TripInput = {
      name: 'Zakopane: Sylwester, 2026',
      people: ['Ola', 'Kuba, ten drugi', 'Ania'],
      expenses: [
        { title: 'Domek: 3 noce', amount: 1200.5, payer: 0, forWhom: [] },
        { title: 'Obiad', amount: 90, payer: 1, forWhom: [0, 1] },
      ],
    }
    expect(decodeTripState(`#${encodeTripState(input)}`)).toEqual(input)
  })

  it('ignores links it did not make', () => {
    expect(decodeTripState('')).toBeNull()
    expect(decodeTripState('#c=3600&r=400&m=60&p=16_1_Ola')).toBeNull()
    expect(decodeTripState('#o=Ola,Kuba&w=Domek:100:7:')).toBeNull()
  })
})

describe('removePerson', () => {
  it('moves their expenses to the first person and renumbers the rest', () => {
    const next = removePerson(
      { ...TRIP, expenses: [...TRIP.expenses, { title: 'Obiad', amount: 90, payer: 2, forWhom: [1, 2] }] },
      1,
    )
    expect(next.people).toEqual(['Ola', 'Ania'])
    expect(next.expenses.map((e) => e.payer)).toEqual([0, 0, 1, 1])
    expect(next.expenses[3].forWhom).toEqual([1])
  })
})
