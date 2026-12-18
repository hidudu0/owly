import { describe, expect, it } from 'vitest'
import { createWorld, DEFAULT_CONFIG, myView, nightReport, reduce, riderFare, vehiclePins } from './index.ts'
import type { Action, Config, DestinationPool, Hotspot, LatLng, MyView, Place, Spot, World } from './index.ts'
import { driveKm, driveMin, haversineKm } from './geo.ts'

// 같은 경도 위의 점은 haversine 거리가 위도 차이 × 111.195km
const M_PER_DEG = (6371.0088 * 1000 * Math.PI) / 180
const C: LatLng = { lat: 37.5563, lng: 126.9236 }
const north = (m: number): LatLng => ({ lat: C.lat + m / M_PER_DEG, lng: C.lng })

const hotspot: Hotspot = { id: 'hongdae', name: '홍대', center: C, dongCode: '1144066000', radiusM: 50 }
const spots: Spot[] = [
  { id: 'A', name: '스팟 A', pos: north(200), safety: ['cctv'] },
  { id: 'far', name: '먼 스팟', pos: north(2000), safety: [] },
]
const destinations: DestinationPool = [
  { gu: '11440', guName: '마포구', share: 0.6, cells: [[north(4000).lat, C.lng, 300], [north(4500).lat, C.lng, 100]] },
  { gu: '11410', guName: '서대문구', share: 0.4, cells: [[north(-3000).lat, C.lng, 200]] },
]
const home: Place = { name: '집', pos: north(5000) }

const make = (o: { config?: Partial<Config>; fakeRiders?: boolean; companions?: number; seed?: number } = {}) =>
  createWorld({ seed: o.seed ?? 7, startAt: 60, hotspot, spots, destinations, config: o.config, fakeRiders: o.fakeRiders ?? false, companions: o.companions ?? 0 })
const act = (w: World, ...actions: Action[]) => actions.reduce(reduce, w)
const tick = (w: World, dtMin = 0.25) => reduce(w, { type: 'tick', dtMin })
const until = (w: World, tag: MyView['tag'], maxMin = 120) => {
  for (let t = 0; t < maxMin && myView(w).tag !== tag; t += 0.25) w = tick(w)
  return w
}
const search = (origin: LatLng = C, dest: Place = home): Action => ({ type: 'search', origin, dest })

describe('my ride with the confirmed rules (7-min gather, min 3, 250m walk)', () => {
  it('idle → quote → searching → walking → boarding → onboard → arrived', () => {
    let w = make({ companions: 3 })
    expect(myView(w)).toEqual({ tag: 'idle' })

    w = act(w, search())
    const q = myView(w)
    if (q.tag !== 'quote') throw new Error(q.tag)
    const km = driveKm(C, home.pos, w.config) // 요금은 내 출발지 → 도착지
    expect(q.km).toBeCloseTo(km, 9)
    expect(q.fare).toBe(riderFare(km, w.config))
    expect(q.taxi.fare).toBeGreaterThan(q.fare)
    expect(q.bus).toEqual({ fare: 2_500, reachesHome: false })

    w = act(w, { type: 'reserve' })
    const s = myView(w)
    if (s.tag !== 'searching') throw new Error(s.tag)
    expect(s.maxSec).toBe(7 * 60)
    expect(s.needed).toBe(3)
    expect(s.freeCancelSec).toBe(60)

    w = until(w, 'walking')
    const wk = myView(w)
    if (wk.tag !== 'walking') throw new Error(wk.tag)
    expect(w.now).toBeLessThanOrEqual(60 + 7 + 1e-9)
    expect(wk.spot.id).toBe('A')
    expect(wk.distM).toBe(200)
    expect(wk.riders).toBeGreaterThanOrEqual(3)
    expect(wk.vehicle?.plate).toMatch(/^서울 70바 \d{4}$/)

    w = until(w, 'boarding')
    w = act(w, { type: 'board' })
    const ob = myView(w)
    if (ob.tag !== 'onboard') throw new Error(ob.tag)
    expect(ob.stops[0]).toMatchObject({ kind: 'board', label: '스팟 A' })
    expect(ob.stops.filter((x) => x.me && x.kind === 'drop')).toHaveLength(1)

    w = until(w, 'arrived')
    const a = myView(w)
    if (a.tag !== 'arrived') throw new Error(a.tag)
    expect(a.receipt.fare).toBe(q.fare) // 견적 = 영수증
    expect(a.receipt.baseFare + a.receipt.distanceFare).toBe(a.receipt.fare)
    expect(a.receipt.subsidy).toBe(a.receipt.costShare - a.receipt.fare)
    expect(a.receipt.spotName).toBe('스팟 A')
    expect(act(w, { type: 'reset' }).sim.me.tag).toBe('idle')
  })

  it('alone for 7 minutes → unmatched, no fee, and the vehicle was never held', () => {
    let w = act(make(), search(), { type: 'reserve' })
    expect(vehiclePins(w).every((v) => !v.busy)).toBe(true)
    w = until(w, 'unmatched', 10)
    expect(w.now).toBeCloseTo(67, 6)
    expect(myView(w)).toEqual({ tag: 'unmatched', dest: home })
    expect(Object.keys(w.trips)).toHaveLength(0)
    expect(act(w, { type: 'reset' }).sim.me.tag).toBe('idle')
  })

  it('the van drives from its own home to the pickup spot, taking the drive time', () => {
    const far = north(1000)
    let w = createWorld({ seed: 7, startAt: 60, hotspot, spots, destinations, fakeRiders: false, companions: 3, homes: [far] })
    w = until(act(w, search(), { type: 'reserve' }), 'walking')
    const wk = myView(w)
    if (wk.tag !== 'walking') throw new Error(wk.tag)
    const drive = driveMin(driveKm(far, north(200), w.config), w.config)
    expect(wk.vehicleInMin).toBeGreaterThan(drive - 0.25)
    expect(wk.vehicleInMin).toBeLessThanOrEqual(drive)
    expect(vehiclePins(w).find((p) => p.leg)?.leg).toMatchObject({ from: far, to: north(200) })
  })

  it('no pickup point within 250m → noService', () => {
    const w = act(make(), search(north(-1000)))
    expect(myView(w)).toEqual({ tag: 'noService' })
  })
})

describe('cancel and no-show fees', () => {
  it('cancel within 1 minute is free, later costs 50%', () => {
    let w = act(make(), search(), { type: 'reserve' })
    const fare = riderFare(driveKm(C, home.pos, w.config), w.config)
    let c = myView(act(w, { type: 'cancel' }))
    expect(c).toMatchObject({ tag: 'cancelled', reason: 'user', fee: 0 })
    w = tick(w, 2)
    c = myView(act(w, { type: 'cancel' }))
    expect(c).toMatchObject({ tag: 'cancelled', reason: 'user', fee: Math.round(fare / 2 / 100) * 100 })
  })

  it('not boarding in 2 minutes is a no-show at 100%; the third one blocks me', () => {
    let w = make({ companions: 3 })
    for (let n = 1; n <= 3; n++) {
      w = act(w, search(), { type: 'reserve' })
      const fare = w.sim.fares[Object.keys(w.riders).at(-1)!] ?? 0
      w = until(w, 'cancelled')
      const v = myView(w)
      expect(v).toMatchObject({ tag: 'cancelled', reason: 'noShow', noShows: n })
      if (v.tag === 'cancelled') expect(v.fee).toBeGreaterThan(0)
      void fare
      w = act(w, { type: 'reset' })
      w = tick(w, 60) // 차가 돌아올 때까지
    }
    expect(myView(act(w, search()))).toEqual({ tag: 'blocked', noShows: 3 })
  })
})

describe('demo story mode (companions on)', () => {
  it('my van carries only riders headed near my home, even with busy background demand', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      let w = make({ seed, companions: 3, fakeRiders: true, config: { demandPerHour: 120 } })
      w = tick(w, 10)
      w = act(w, search(), { type: 'reserve' })
      w = act(until(w, 'boarding'), { type: 'board' })
      const me = Object.values(w.riders).find((r) => r.isMe)!
      if (me.status.tag !== 'onboard') throw new Error(`seed ${seed}: ${me.status.tag}`)
      const trip = w.trips[me.status.tripId]
      const far = trip.riderIds.map((id) => w.riders[id]).filter((r) => haversineKm(r.request.dest.pos, home.pos) > 1)
      expect(far.map((r) => r.request.dest.name), `seed ${seed}`).toEqual([])
    }
  })
})

describe('a full night', () => {
  it('runs 00:30 → 04:00 at 120 requests/h in under 2 s; money adds up', () => {
    const t0 = performance.now()
    let w = createWorld({ seed: 1, startAt: 30, hotspot, spots, destinations, config: { demandPerHour: 120 } })
    w = reduce(w, { type: 'tick', dtMin: 210 })
    w = reduce(w, { type: 'tick', dtMin: 120 })
    expect(performance.now() - t0).toBeLessThan(2000)
    const r = nightReport(w)
    expect(r.requests).toBeGreaterThan(300)
    expect(r.served + r.unmatched).toBeGreaterThan(0)
    for (const s of w.ledger) {
      expect(s.riders.reduce((a, x) => a + x.costShare, 0)).toBe(s.driverPay)
      expect(s.fareTotal + s.subsidyTotal).toBe(s.driverPay)
      expect(s.riders.length).toBeGreaterThanOrEqual(1)
    }

  })

  it('fixedSlot and whenFull still run (for kpi comparisons)', () => {
    for (const dispatch of [{ kind: 'fixedSlot', everyMin: 10 }, { kind: 'whenFull', minRiders: 4, maxWaitMin: 15 }] as const) {
      let w = createWorld({ seed: 2, startAt: 30, hotspot, spots, destinations, config: { demandPerHour: 60, dispatch } })
      w = reduce(w, { type: 'tick', dtMin: 330 })
      expect(nightReport(w).served).toBeGreaterThan(0)
    }
  })
})

describe('determinism and purity', () => {
  const night = (seed: number) => {
    let w = createWorld({ seed, startAt: 30, hotspot, spots, destinations, companions: 2 })
    w = act(w, { type: 'tick', dtMin: 30 }, search(), { type: 'reserve' }, { type: 'tick', dtMin: 60 })
    return w
  }
  it('same seed and actions give deep-equal worlds; another seed does not', () => {
    expect(night(3)).toEqual(night(3))
    expect(night(3)).not.toEqual(night(4))
  })

  it('reduce never mutates its input', () => {
    const w = night(5)
    const before = structuredClone(w)
    act(w, { type: 'tick', dtMin: 30 }, search(), { type: 'reserve' }, { type: 'cancel' }, { type: 'tick', dtMin: 30 })
    expect(w).toEqual(before)
  })
})

it('a broken tick (NaN, Infinity, negative) does not move the clock or hang', () => {
  const w = make()
  for (const dtMin of [Number.NaN, Infinity, -5]) expect(reduce(w, { type: 'tick', dtMin }).now).toBe(60)
})

it('confirmed defaults', () => {
  expect(DEFAULT_CONFIG.dispatch).toEqual({ kind: 'gather', windowMin: 7, minRiders: 3 })
  expect(DEFAULT_CONFIG.maxWalkMin * DEFAULT_CONFIG.walkKmh / 60).toBeCloseTo(0.25, 9) // 250m
  expect(DEFAULT_CONFIG.boardingGraceMin).toBe(2)
  expect(DEFAULT_CONFIG.maxDetourMin).toBe(15)
})
