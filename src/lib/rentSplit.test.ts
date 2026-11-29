import { describe, expect, it } from 'vitest'
import { decodeRentState, distribute, encodeRentState, splitRent, type RentInput } from './rentSplit'

const FLAT: RentInput = {
  rent: 3600,
  bills: 400,
  flatArea: 60,
  rooms: [
    { name: 'Ola', area: 16, people: 1 },
    { name: 'Kuba', area: 12, people: 1 },
    { name: 'Ania', area: 9, people: 1 },
  ],
}

function totals(input: RentInput) {
  const result = splitRent(input)
  if (!result.ok) throw new Error(result.problem)
  return result
}

describe('splitRent', () => {
  it('splits shared metres per person and rooms by their metres', () => {
    const result = totals(FLAT)
    // 60 zł per m²; 23 m² shared = 1 380 zł, 460 zł each.
    expect(result.perSquareMetre).toBe(60)
    expect(result.commonArea).toBe(23)
    expect(result.commonPerPerson).toBeCloseTo(460)
    expect(result.rooms.map((r) => r.rent)).toEqual([1420, 1180, 1000])
  })

  it('always adds up to exactly the rent plus the bills', () => {
    const result = totals(FLAT)
    const sum = result.rooms.reduce((s, r) => s + Math.round(r.total * 100), 0)
    expect(sum).toBe(400000)
    // 400 zł of bills for three people cannot split evenly; the grosz goes to one room.
    expect(result.rooms.map((r) => r.bills)).toEqual([133.34, 133.33, 133.33])
  })

  it('compares with an equal split rounded the same way', () => {
    const result = totals(FLAT)
    expect(result.rooms.map((r) => r.equal)).toEqual([1333.34, 1333.33, 1333.33])
    expect(result.rooms.map((r) => Math.round((r.total - r.equal) * 100) / 100)).toEqual([220, -20, -200])
  })

  it('treats a couple as two people sharing their room', () => {
    const result = totals({ ...FLAT, rooms: [{ name: 'Para', area: 16, people: 2 }, ...FLAT.rooms.slice(1)] })
    // 4 people: 23 m² shared = 345 zł each; the couple's room 960 + 2 x 345.
    expect(result.persons).toBe(4)
    expect(result.rooms[0].rent).toBe(1650)
    expect(result.rooms[0].bills).toBe(200)
    expect(result.rooms[0].perPerson).toBe(925)
    expect(result.equalPerPerson).toBe(1000)
  })

  it('gives everybody the same amount when the rooms are the same', () => {
    const result = totals({ rent: 3000, bills: 0, flatArea: 50, rooms: [1, 2, 3].map((n) => ({ name: `${n}`, area: 12, people: 1 })) })
    expect(result.rooms.map((r) => r.total)).toEqual([1000, 1000, 1000])
  })

  it('explains what is missing instead of guessing', () => {
    expect(splitRent({ ...FLAT, rooms: [] })).toEqual({ ok: false, problem: 'no_rooms' })
    expect(splitRent({ ...FLAT, flatArea: 0 })).toEqual({ ok: false, problem: 'no_flat_area' })
    expect(splitRent({ ...FLAT, flatArea: 30 })).toEqual({ ok: false, problem: 'rooms_exceed_flat' })
    expect(splitRent({ ...FLAT, rooms: [{ name: 'x', area: 0, people: 1 }] })).toEqual({ ok: false, problem: 'room_without_area' })
  })

  it('lets rooms fill the whole flat when nothing is shared', () => {
    const result = totals({ ...FLAT, flatArea: 37 })
    expect(result.commonArea).toBe(0)
    expect(result.rooms.reduce((s, r) => s + r.rent, 0)).toBeCloseTo(3600)
  })
})

describe('distribute', () => {
  it('hands out every unit and nothing more', () => {
    expect(distribute(100, [1, 1, 1])).toEqual([34, 33, 33])
    expect(distribute(0, [1, 2])).toEqual([0, 0])
    expect(distribute(10, [0, 0])).toEqual([0, 0])
  })
})

describe('rent state in a link', () => {
  it('comes back the same, names included', () => {
    const input: RentInput = { ...FLAT, rooms: [{ name: 'Ania i Bartek, 2 os.', area: 12.5, people: 2 }, ...FLAT.rooms] }
    expect(decodeRentState(`#${encodeRentState(input)}`)).toEqual(input)
  })

  it('ignores links it did not make', () => {
    expect(decodeRentState('')).toBeNull()
    expect(decodeRentState('#cennik')).toBeNull()
    expect(decodeRentState('#c=1&m=2&p=zle')).toBeNull()
  })

  it('keeps the number of people in range', () => {
    const decoded = decodeRentState('#c=1000&r=0&m=40&p=10_9_Duzy')
    expect(decoded?.rooms[0].people).toBe(4)
  })
})
