import { DEFAULT_CONFIG } from './config.ts'
import { driveKm, driveMin, lerp, offsetM } from './geo.ts'
import type { Action, World, WorldInit } from './index.ts'
import { cancelFee, settle, taxiFare } from './money.ts'
import { closeAt, plan, startOf, walkers, type Plan } from './plan.ts'
import type { LatLng, Min, Place, Proposal, Settlement, Trip } from './types.ts'

/** 차가 한 구간을 직선으로 달린다. 화면의 차 위치는 이걸 보간한다. */
export type Leg = { from: LatLng; to: LatLng; t0: Min; t1: Min; tripId: string }
/** home = 쉬는 자리. 배차되면 여기서 출발하고, 다 내려 주면 여기로 돌아온다. freeAt = home에 돌아와 비는 시각 */
export type Vehicle = { id: string; plate: string; driver: string; home: LatLng; legs: Leg[]; freeAt: Min }

/** 운행 진행 단계. Trip은 공개 타입이라 진행 상태는 여기 둔다. */
export type TripRun =
  | { phase: 'waiting'; vehicleAtSpot: Min; gathered: boolean; retryAt?: Min } // vehicleAtSpot = 차가 안 붙었으면 견적. retryAt = 빈 차가 없어 다시 볼 시각 // gathered = 모으기 끝남 (gather 규칙이 아니면 처음부터 true)
  | { phase: 'boarding'; startedAt: Min; deadline: Min }
  | { phase: 'riding'; departedAt: Min; drops: { riderId: string; at: Min }[]; next: number; settlement: Settlement }
  | { phase: 'done'; departedAt: Min }
type Riding = Extract<TripRun, { phase: 'riding' }>

/** 내 화면 흐름. 예약한 뒤의 상태는 내 Rider의 status가 들고 있다. */
export type MeStep =
  | { tag: 'idle' }
  | { tag: 'quote'; origin: LatLng; dest: Place; options: Proposal[] }
  | { tag: 'rider'; riderId: string }
  | { tag: 'blocked' }

export type Sim = {
  startAt: Min
  rng: number // mulberry32 상태
  nextArrivalAt: Min // 다음 가짜 승객. 없으면 Infinity
  seq: number
  quotes: Record<string, Min> // 승객별 집 도착 견적. 예약할 때 정하고 바꾸지 않는다. 합승 한도의 기준
  fares: Record<string, number> // 승객별 요금 견적. 취소·노쇼 수수료 기준
  requests: number // 가짜 승객 호출 + 내 예약
  vehicles: Record<string, Vehicle>
  runs: Record<string, TripRun>
  me: MeStep
  companions: number
  scripted: { at: Min; origin: LatLng; dest: Place; tripId: string }[] // 데모 동행 승객 도착 예정 (시각 순)
}

/** mulberry32. 상태는 World 안에 있어 같은 seed면 같은 밤이 나온다. */
function rand(w: World): number {
  let t = (w.sim.rng = (w.sim.rng + 0x6d2b79f5) | 0)
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const nextId = (w: World, prefix: string) => `${prefix}${++w.sim.seq}`
const arrivalGap = (w: World) => (-Math.log(1 - rand(w)) * 60) / w.config.demandPerHour

const DRIVERS = ['박', '김', '이', '최', '정', '강', '조', '윤']

export function createWorld(init: WorldInit): World {
  const config = { ...DEFAULT_CONFIG, ...init.config }
  const vehicles: Record<string, Vehicle> = {}
  for (let i = 1; i <= config.fleetSize; i++) {
    // 데모용 예시 번호판·기사 이름 (실제 아님)
    const plate = `서울 70바 ${String(1234 + i * 1111).slice(-4)}`
    const driver = `${DRIVERS[(i - 1) % DRIVERS.length]}○○ 기사님`
    const home = init.homes?.length ? init.homes[(i - 1) % init.homes.length] : init.hotspot.center
    vehicles[`v${i}`] = { id: `v${i}`, plate, driver, home, legs: [], freeAt: init.startAt }
  }
  const w: World = {
    now: init.startAt, config, hotspot: init.hotspot, spots: init.spots, destinations: init.destinations,
    riders: {}, trips: {}, ledger: [],
    sim: { startAt: init.startAt, rng: init.seed | 0, nextArrivalAt: Infinity, seq: 0, quotes: {}, fares: {}, requests: 0, vehicles, runs: {}, me: { tag: 'idle' }, companions: init.companions ?? 0, scripted: [] },
  }
  if (init.fakeRiders !== false && init.destinations.length > 0 && config.demandPerHour > 0) {
    w.sim.nextArrivalAt = init.startAt + arrivalGap(w)
  }
  return w
}

/** 순수 함수. 바뀌는 부분만 복사해 고치고, 설정·스팟·목적지 분포는 그대로 공유한다. */
export function reduce(world: World, action: Action): World {
  const { riders, trips, ledger, sim } = world
  const w: World = { ...world, ...structuredClone({ riders, trips, ledger, sim }) }
  act(w, action)
  const dt = action.type === 'tick' && Number.isFinite(action.dtMin) ? Math.max(0, action.dtMin) : 0
  advance(w, w.now + dt)
  return w
}

function act(w: World, a: Action): void {
  const me = w.sim.me
  const mine = me.tag === 'rider' ? w.riders[me.riderId] : undefined
  const busy = mine !== undefined && ['reserved', 'boarding', 'onboard'].includes(mine.status.tag)
  switch (a.type) {
    case 'tick':
      return
    case 'search': {
      if (busy) return
      const noShows = Object.values(w.riders).filter((r) => r.isMe && r.status.tag === 'noShow').length
      w.sim.me = noShows >= w.config.maxNoShows
        ? { tag: 'blocked' }
        : { tag: 'quote', origin: a.origin, dest: a.dest, options: apart(w, plan(w, a.origin, a.dest), true).slice(0, 3).map((p) => p.proposal) }
      return
    }
    case 'reserve': {
      if (me.tag !== 'quote') return
      const chosen = me.options[a.optionIndex ?? 0]
      if (!chosen) return
      // 제안을 본 뒤 시간이 흘렀을 수 있어 지금 기준으로 다시 계산한다. 그 운행이 더는 안 되면 제안만 새로 고친다.
      const plans = apart(w, plan(w, me.origin, me.dest), true)
      const p = plans.find((x) => x.proposal.tripId === chosen.tripId && x.proposal.spot.id === chosen.spot.id)
      if (!p) {
        me.options = plans.slice(0, 3).map((x) => x.proposal)
        return
      }
      w.sim.requests++
      const riderId = book(w, me.origin, me.dest, true, p)
      w.sim.me = { tag: 'rider', riderId }
      scheduleCompanions(w, w.riders[riderId])
      return
    }
    case 'board':
      if (mine?.status.tag === 'boarding') mine.status = { tag: 'onboard', tripId: mine.status.tripId }
      return
    case 'cancel': {
      if (me.tag === 'quote') {
        w.sim.me = { tag: 'idle' }
        return
      }
      if (!mine || (mine.status.tag !== 'reserved' && mine.status.tag !== 'boarding')) return
      const trip = w.trips[mine.status.tripId]
      mine.status = { tag: 'cancelled', fee: cancelFee(w.sim.fares[mine.request.id], w.now - mine.request.at, false, w.config) }
      leave(trip, [mine.request.id])
      if (trip.riderIds.length === 0) removeTrip(w, trip)
      return
    }
    case 'reset':
      if (!busy) w.sim.me = { tag: 'idle' }
      return
  }
}

/** until까지 일어날 일을 시각 순서대로 처리한다. tick 길이와 상관없이 각 일은 제 시각에 일어난다. */
function advance(w: World, until: Min): void {
  for (;;) {
    const script = w.sim.scripted[0]
    let t = Math.min(w.sim.nextArrivalAt, script?.at ?? Infinity)
    let next: Trip | null = null
    for (const trip of Object.values(w.trips)) {
      const due = dueAt(w, trip)
      if (due < t) [t, next] = [due, trip]
    }
    if (t > until) break
    w.now = Math.max(w.now, t)
    if (next) stepTrip(w, next)
    else if (script && script.at === t) spawnCompanion(w, w.sim.scripted.shift()!)
    else spawn(w)
  }
  w.now = until
}

function dueAt(w: World, trip: Trip): Min {
  const run = w.sim.runs[trip.id]
  switch (run.phase) {
    case 'waiting':
      if (!run.gathered) return closeAt(w.config, trip.departAt, walkers(w, trip))
      return trip.vehicleId ? startOf(w, trip) : (run.retryAt ?? w.now)
    case 'boarding': // 다 타면 바로 떠난다
      return trip.riderIds.every((id) => w.riders[id].status.tag === 'onboard') ? w.now : run.deadline
    case 'riding':
      return run.drops[run.next].at
    case 'done':
      return Infinity
  }
}

function stepTrip(w: World, trip: Trip): void {
  const run = w.sim.runs[trip.id]
  if (run.phase === 'waiting' && !run.gathered) closeGather(w, trip, run)
  else if (run.phase === 'waiting' && !trip.vehicleId) assignVehicle(w, trip, run)
  else if (run.phase === 'waiting') startBoarding(w, trip)
  else if (run.phase === 'boarding') closeBoarding(w, trip)
  else if (run.phase === 'riding') dropNext(w, trip, run)
}

/** 모으기 마감. 최소 인원이 안 되면 모두 매칭 실패(요금 없음), 되면 걷기 시작 */
function closeGather(w: World, trip: Trip, run: Extract<TripRun, { phase: 'waiting' }>): void {
  const d = w.config.dispatch
  const min = d.kind === 'gather' ? d.minRiders : 1
  if (trip.riderIds.length >= min) {
    run.gathered = true
    if (!trip.vehicleId) assignVehicle(w, trip, run)
    return
  }
  for (const id of trip.riderIds) w.riders[id].status = { tag: 'unmatched' }
  leave(trip, [...trip.riderIds])
  removeTrip(w, trip)
}

/** 출발이 정해진 운행에 가장 빨리 스팟에 올 수 있는 차를 붙인다. 차는 자기 home에서 출발한다. 다른 운행에 잡힌 차뿐이면 1분 뒤 다시 본다.
 *  ponytail: 1분마다 다시 보기. 차가 많아지면 차가 풀리는 시각에 깨우는 방식으로 바꾼다 */
function assignVehicle(w: World, trip: Trip, run: Extract<TripRun, { phase: 'waiting' }>): void {
  const held = new Set(Object.values(w.trips).filter((t) => t.vehicleId && !t.departed).map((t) => t.vehicleId))
  let best: Vehicle | undefined
  let atSpot = Infinity
  for (const v of Object.values(w.sim.vehicles)) {
    const t = Math.max(w.now, v.freeAt) + driveMin(driveKm(v.home, trip.spot.pos, w.config), w.config)
    if (!held.has(v.id) && t < atSpot) [best, atSpot] = [v, t]
  }
  if (!best) {
    run.retryAt = w.now + 1
    return
  }
  best.legs.push({ from: best.home, to: trip.spot.pos, t0: Math.max(w.now, best.freeAt), t1: atSpot, tripId: trip.id })
  trip.vehicleId = best.id
  run.vehicleAtSpot = atSpot
  delete run.retryAt
}

/** 차가 스팟에 있고 다 걸어왔다. 가짜 승객은 노쇼가 아니면 바로 탄다. */
function startBoarding(w: World, trip: Trip): void {
  const deadline = w.now + w.config.boardingGraceMin
  w.sim.runs[trip.id] = { phase: 'boarding', startedAt: w.now, deadline }
  for (const id of trip.riderIds) {
    const r = w.riders[id]
    const shows = !r.isMe && rand(w) >= w.config.noShowRate
    r.status = shows ? { tag: 'onboard', tripId: trip.id } : { tag: 'boarding', tripId: trip.id, deadline }
  }
}

/** 마감(또는 전원 탑승). 안 탄 사람은 노쇼, 탄 사람만 태우고 떠난다. 아무도 없으면 운행을 없앤다. */
function closeBoarding(w: World, trip: Trip): void {
  const missing = trip.riderIds.filter((id) => w.riders[id].status.tag !== 'onboard')
  for (const id of missing) w.riders[id].status = { tag: 'noShow', tripId: trip.id, fee: cancelFee(w.sim.fares[id], 0, true, w.config) }
  leave(trip, missing)
  if (trip.riderIds.length === 0) removeTrip(w, trip)
  else depart(w, trip)
}

function depart(w: World, trip: Trip): void {
  const cfg = w.config
  const t = w.now
  const v = w.sim.vehicles[trip.vehicleId]
  const path = [trip.spot.pos, ...trip.dropOrder.map((id) => w.riders[id].request.dest.pos), v.home]
  const legs: Leg[] = []
  for (let i = 1, t0 = t; i < path.length; i++) {
    const t1 = t0 + driveMin(driveKm(path[i - 1], path[i], cfg), cfg)
    legs.push({ from: path[i - 1], to: path[i], t0, t1, tripId: trip.id })
    t0 = t1 + cfg.dropDwellMin // 내려 주는 동안 서 있다가 다음 곳으로
  }
  v.legs.push(...legs)
  v.freeAt = legs[legs.length - 1].t1

  // 요금과 분담은 출발지 → 도착지 거리 기준이라 견적과 영수증이 같다
  const settlement = settle(trip.id, v.freeAt - t, trip.dropOrder.map((id) => {
    const q = w.riders[id].request
    const km = driveKm(q.origin, q.dest.pos, cfg)
    return { id, km, soloTaxiFare: taxiFare(km, driveMin(km, cfg), t, cfg) }
  }), cfg)
  trip.departed = true
  w.sim.runs[trip.id] = {
    phase: 'riding', departedAt: t, next: 0, settlement,
    drops: trip.dropOrder.map((riderId, i) => ({ riderId, at: legs[i].t1 })),
  }
}

function dropNext(w: World, trip: Trip, run: Riding): void {
  const { riderId, at } = run.drops[run.next]
  const { id: _, ...money } = run.settlement.riders[run.next]
  const receipt = { ...money, spotName: trip.spot.name, boardAt: run.departedAt, dropAt: at }
  w.riders[riderId].status = { tag: 'dropped', tripId: trip.id, at, receipt }
  run.next++
  if (run.next < run.drops.length) return
  w.ledger.push(run.settlement)
  w.sim.runs[trip.id] = { phase: 'done', departedAt: run.departedAt }
}

function leave(trip: Trip, ids: string[]): void {
  trip.riderIds = trip.riderIds.filter((id) => !ids.includes(id))
  trip.dropOrder = trip.dropOrder.filter((id) => !ids.includes(id))
}

/** 떠나지 않은 빈 운행을 없애고 차를 핫플로 돌려보낸다. */
function removeTrip(w: World, trip: Trip): void {
  const v = w.sim.vehicles[trip.vehicleId]
  if (!v) {
    delete w.trips[trip.id]
    delete w.sim.runs[trip.id]
    return
  }
  v.legs = v.legs.filter((l) => l.tripId !== trip.id || l.t0 < w.now)
  const last = v.legs.at(-1)
  if (last?.tripId === trip.id) {
    const here = posAt(v.legs, w.now, v.home)
    if (last.t1 > w.now) [last.to, last.t1] = [here, w.now]
    const t1 = w.now + driveMin(driveKm(here, v.home, w.config), w.config)
    v.legs.push({ from: here, to: v.home, t0: w.now, t1, tripId: trip.id })
    v.freeAt = t1
  }
  delete w.trips[trip.id]
  delete w.sim.runs[trip.id]
}

/** t 시각의 차 위치. 달리는 중이면 구간을 직선 보간, 아니면 마지막 도착지 */
export function posAt(legs: Leg[], t: Min, home: LatLng): LatLng {
  let pos = home
  for (const l of legs) {
    if (t < l.t0) break
    if (t < l.t1) return lerp(l.from, l.to, (t - l.t0) / (l.t1 - l.t0))
    pos = l.to
  }
  return pos
}

/** 데모: 내 호출 뒤 모으는 시간 안에 동행 승객을 고르게 나눠 보낸다. 내 승차 지점 근처에서 출발, 집은 내 도착지에서 300~900m */
function scheduleCompanions(w: World, me: { request: { origin: LatLng; dest: Place; at: Min }; status: { tag: string; tripId?: string } }): void {
  const tripId = me.status.tripId
  if (!tripId || w.sim.companions <= 0) return
  // 남은 모으기 시간 안에 고르게. 다른 사람이 먼저 연 운행에 합류했으면 마감이 7분보다 빠르다
  const spot = w.trips[tripId].spot.pos
  const window = w.config.dispatch.kind === 'gather' ? Math.max(0.5, w.trips[tripId].departAt - w.now) : 5
  for (let i = 1; i <= w.sim.companions; i++) {
    const r = 300 + 600 * rand(w)
    const a = 2 * Math.PI * rand(w)
    const o = 2 * Math.PI * rand(w)
    const near = 150 * Math.sqrt(rand(w))
    w.sim.scripted.push({
      at: w.now + (window * 0.8 * i) / (w.sim.companions + 1),
      // 출발은 내 승차 지점에서 150m 안. 내 위치 기준이면 걷기 한도(250m)를 넘어 다른 차로 빠질 수 있다
      origin: offsetM(spot, near * Math.cos(o), near * Math.sin(o)),
      dest: { name: `${me.request.dest.name} 근처`, pos: offsetM(me.request.dest.pos, r * Math.cos(a), r * Math.sin(a)) },
      tripId,
    })
  }
  w.sim.scripted.sort((x, y) => x.at - y.at)
}

/** 데모 이야기 모드(companions > 0): 나와 배경 가짜 승객을 같은 차에 태우지 않는다.
 *  내 차에는 내 도착지 근처로 가는 동행 승객만 탄다. 확정 규칙(15분)은 방향을 보지 않아 먼 동네 승객도 묶이기 때문.
 *  KPI·점수 시뮬레이션은 companions = 0이라 영향이 없다. */
function apart(w: World, plans: Plan[], isMe: boolean): Plan[] {
  if (w.sim.companions <= 0) return plans
  return plans.filter((p) => {
    const t = p.proposal.tripId
    return t === null || (!isMe && !w.trips[t].riderIds.some((id) => w.riders[id].isMe))
  })
}

/** 데모 동행 승객: 내 운행에 합류할 수 있으면 합류, 아니면 첫 제안 */
function spawnCompanion(w: World, s: Sim['scripted'][number]): void {
  w.sim.requests++
  const plans = plan(w, s.origin, s.dest)
  const p = plans.find((x) => x.proposal.tripId === s.tripId) ?? plans[0]
  if (p) book(w, s.origin, s.dest, false, p)
}

function pickWeighted<T>(w: World, items: T[], weight: (x: T) => number): T | undefined {
  let u = rand(w) * items.reduce((a, x) => a + weight(x), 0)
  for (const x of items) if ((u -= weight(x)) < 0) return x
  return items.at(-1)
}

/** 가짜 승객 1명: 핫플 반경 안 아무 데서 호출, 구 → 격자 → 125m 흔들기로 집을 뽑고, 첫 제안을 예약한다.
 *  첫 제안이 riderMaxWaitMin보다 늦게 타게 되면 포기한다 (호출은 셈에 남고 예약은 없다). */
function spawn(w: World): void {
  w.sim.nextArrivalAt = w.now + arrivalGap(w)
  const gu = pickWeighted(w, w.destinations, (g) => g.share)
  const cell = gu && pickWeighted(w, gu.cells, (c) => c[2])
  if (!gu || !cell) return
  w.sim.requests++
  const r = w.hotspot.radiusM * Math.sqrt(rand(w))
  const a = 2 * Math.PI * rand(w)
  const origin = offsetM(w.hotspot.center, r * Math.cos(a), r * Math.sin(a))
  const dest = { name: `${gu.guName} 주택가`, pos: offsetM({ lat: cell[0], lng: cell[1] }, (rand(w) * 2 - 1) * 125, (rand(w) * 2 - 1) * 125) }
  const best = apart(w, plan(w, origin, dest), false)[0]
  if (best && best.proposal.departAt <= w.now + w.config.riderMaxWaitMin) book(w, origin, dest, false, best)
}

/** 예약. 새 운행이면 만들고 차를 스팟으로 보낸다. 돌려주는 값은 새 승객 id */
function book(w: World, origin: LatLng, dest: Place, isMe: boolean, p: Plan): string {
  const o = p.proposal
  let tripId = o.tripId
  if (tripId === null) {
    tripId = nextId(w, 't')
    let atSpot = p.vehicleAtSpot
    const v = w.sim.vehicles[p.vehicleId] // gather면 없음 (마감 때 붙임)
    if (v) {
      const t0 = Math.max(w.now, v.freeAt)
      atSpot = t0 + driveMin(driveKm(v.home, o.spot.pos, w.config), w.config)
      v.legs.push({ from: v.home, to: o.spot.pos, t0, t1: atSpot, tripId })
    }
    w.trips[tripId] = { id: tripId, spot: o.spot, createdAt: w.now, departAt: p.tripDepartAt, vehicleId: p.vehicleId, riderIds: [], dropOrder: [], departed: false }
    w.sim.runs[tripId] = { phase: 'waiting', vehicleAtSpot: atSpot, gathered: w.config.dispatch.kind !== 'gather' }
  }
  const id = nextId(w, 'r')
  w.riders[id] = { request: { id, origin, dest, at: w.now }, status: { tag: 'reserved', tripId }, isMe }
  w.sim.quotes[id] = o.arriveAt
  w.sim.fares[id] = o.fare
  const trip = w.trips[tripId]
  trip.riderIds.push(id)
  trip.dropOrder.splice(p.insertAt, 0, id)
  return id
}
