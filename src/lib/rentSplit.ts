// Splitting a flat's rent between flatmates when the rooms differ.
//
// The rule most flatmates settle on: the metres everyone uses (kitchen,
// bathroom, hall - the whole flat minus the bedrooms) are split equally per
// person, and each room's own metres are paid by whoever lives in it. Bills
// that follow people rather than metres - electricity, gas, internet - are
// split equally per person. A couple in one room is two people: they share
// their room's metres and pay two shares of everything else.
//
// Money is counted in grosze and handed out room by room by largest
// remainder, so the rooms always add up to exactly the rent plus the bills -
// the first thing a group checks when somebody posts a split in the chat.

export const MAX_ROOMS = 8
export const MAX_PEOPLE_PER_ROOM = 4
const MAX_NAME_LENGTH = 40

export interface RentRoom {
  name: string
  /** m² of the room itself. */
  area: number
  /** People living in the room, 1 to MAX_PEOPLE_PER_ROOM. */
  people: number
}

export interface RentInput {
  /** Monthly rent for the whole flat in zł: the landlord's rent plus the building's fees. */
  rent: number
  /** Monthly bills in zł, split equally per person. */
  bills: number
  /** m² of the whole flat. */
  flatArea: number
  rooms: RentRoom[]
}

export interface RoomShare {
  room: RentRoom
  /** What the whole room pays a month, zł. */
  rent: number
  bills: number
  total: number
  /** The room's total divided by the people in it. */
  perPerson: number
  /** What the room would pay if rent and bills were split equally per person, in grosze-exact parts. */
  equal: number
}

export type RentProblem = 'no_rooms' | 'room_without_area' | 'no_flat_area' | 'rooms_exceed_flat'

export type RentResult =
  | {
      ok: true
      persons: number
      /** Rent per m² of the whole flat, zł. */
      perSquareMetre: number
      /** m² that everybody shares: the flat minus the rooms. */
      commonArea: number
      /** Each person's part of the rent for the shared metres, zł. */
      commonPerPerson: number
      /** Rent plus bills per person if everything were split equally, zł. */
      equalPerPerson: number
      rooms: RoomShare[]
    }
  | { ok: false; problem: RentProblem }

export function clampPeople(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(MAX_PEOPLE_PER_ROOM, Math.max(1, Math.round(value)))
}

/** Hands out `total` whole units in proportion to `weights`, by largest remainder; earlier entries win ties. */
export function distribute(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0)
  if (total <= 0 || sum <= 0) return weights.map(() => 0)
  const exact = weights.map((w) => (total * w) / sum)
  const parts = exact.map((x) => Math.floor(x))
  let left = total - parts.reduce((a, b) => a + b, 0)
  const order = exact.map((x, i) => ({ i, rest: x - Math.floor(x) })).sort((a, b) => b.rest - a.rest || a.i - b.i)
  for (const { i } of order) {
    if (left <= 0) break
    parts[i] += 1
    left -= 1
  }
  return parts
}

export function splitRent(input: RentInput): RentResult {
  const { rooms } = input
  if (rooms.length === 0) return { ok: false, problem: 'no_rooms' }
  if (rooms.some((r) => !(r.area > 0))) return { ok: false, problem: 'room_without_area' }
  if (!(input.flatArea > 0)) return { ok: false, problem: 'no_flat_area' }
  const roomArea = rooms.reduce((sum, r) => sum + r.area, 0)
  // Metres typed to one decimal place add up with float noise; a hundredth of a metre is not a real overlap.
  if (roomArea > input.flatArea + 0.005) return { ok: false, problem: 'rooms_exceed_flat' }

  const people = rooms.map((r) => clampPeople(r.people))
  const persons = people.reduce((a, b) => a + b, 0)
  const rent = Math.max(0, input.rent)
  const bills = Math.max(0, input.bills)
  const commonArea = Math.max(0, input.flatArea - roomArea)
  const perSquareMetre = rent / input.flatArea

  // A room's share of the rent: its own metres, plus its people's part of the shared ones.
  // The weights add up to the whole flat, so the rent is spread over every metre once.
  const rentWeights = rooms.map((r, i) => r.area + (commonArea * people[i]) / persons)
  const rentGrosze = Math.round(rent * 100)
  const billGrosze = Math.round(bills * 100)
  const rentParts = distribute(rentGrosze, rentWeights)
  const billParts = distribute(billGrosze, people)
  // Rounded the same way, so "equal" and "by size" differ by whole grosze and not by a stray 0,01 zł.
  const equalParts = distribute(rentGrosze + billGrosze, people)

  return {
    ok: true,
    persons,
    perSquareMetre,
    commonArea,
    commonPerPerson: (commonArea * perSquareMetre) / persons,
    equalPerPerson: (rent + bills) / persons,
    rooms: rooms.map((room, i) => {
      const total = rentParts[i] + billParts[i]
      return {
        room: { ...room, people: people[i] },
        rent: rentParts[i] / 100,
        bills: billParts[i] / 100,
        total: total / 100,
        perPerson: total / 100 / people[i],
        equal: equalParts[i] / 100,
      }
    }),
  }
}

// The calculator's numbers as the part of a link after "#", so a split can be
// sent to the flatmates and opened with the same numbers. After "#" on
// purpose: a browser never sends it to the server, so the names people type
// stay out of server and analytics logs.
//
//   c=3600&r=400&m=60&p=16_1_Ola,12_1_Kuba,9_2_Ania%20i%20Bartek
export function encodeRentState(input: RentInput): string {
  const rooms = input.rooms
    .map((r) => `${r.area}_${clampPeople(r.people)}_${encodeURIComponent(r.name.slice(0, MAX_NAME_LENGTH))}`)
    .join(',')
  return `c=${input.rent}&r=${input.bills}&m=${input.flatArea}&p=${rooms}`
}

/** The state from a link's "#" part, or null when it is not one this calculator made. */
export function decodeRentState(hash: string): RentInput | null {
  const params = new Map<string, string>()
  for (const part of hash.replace(/^#/, '').split('&')) {
    const eq = part.indexOf('=')
    if (eq > 0) params.set(part.slice(0, eq), part.slice(eq + 1))
  }
  const roomsRaw = params.get('p')
  const rent = Number(params.get('c'))
  const bills = Number(params.get('r') ?? 0)
  const flatArea = Number(params.get('m'))
  if (!roomsRaw || !Number.isFinite(rent) || !Number.isFinite(bills) || !Number.isFinite(flatArea)) return null

  const rooms: RentRoom[] = []
  for (const chunk of roomsRaw.split(',').slice(0, MAX_ROOMS)) {
    const match = /^(\d+(?:\.\d+)?)_(\d+)_(.*)$/.exec(chunk)
    if (!match) return null
    let name: string
    try {
      name = decodeURIComponent(match[3])
    } catch {
      return null
    }
    rooms.push({ area: Number(match[1]), people: clampPeople(Number(match[2])), name: name.slice(0, MAX_NAME_LENGTH) })
  }
  return { rent: Math.max(0, rent), bills: Math.max(0, bills), flatArea: Math.max(0, flatArea), rooms }
}
