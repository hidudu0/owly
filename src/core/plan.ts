import type { Config } from './config.ts'
import { SEATS } from './config.ts'
import { cumKm, driveKm, driveMin, walkMin } from './geo.ts'
import type { World } from './index.ts'
import { riderFare, taxiFare } from './money.ts'
import type { LatLng, Min, Place, Proposal, Spot, Trip } from './types.ts'

/** 제안 하나와, 그걸 예약할 때 필요한 값 */
export type Plan = { proposal: Proposal; insertAt: number; vehicleId: string; tripDepartAt: Min; vehicleAtSpot: Min } // gather면 vehicleId = '' (마감 때 붙임)

export type Walker = { at: Min; walk: number } // 예약 시각, 스팟까지 걷는 분

/** gather 규칙에서 모으기가 끝나는 시각: departAt(첫 호출 + windowMin)과 자리가 다 찬 시각 중 이른 쪽 */
export function closeAt(cfg: Config, departAt: Min, walkers: Walker[]): Min {
  const seats = SEATS[cfg.vehicleKind]
  const fullAt = walkers.length >= seats ? walkers.map((r) => r.at).sort((a, b) => a - b)[seats - 1] : Infinity
  return Math.min(departAt, fullAt)
}

/** 탑승 시작 시각. fixedSlot은 departAt, whenFull은 minRiders가 찬 시각과 departAt 중 이른 쪽.
 *  gather는 모으기가 끝나야 걷기 시작하므로 마감 + 가장 먼 사람의 도보 시간.
 *  어느 규칙이든 차가 스팟에 오고 마지막 예약자가 걸어올 때까지는 시작하지 않는다. */
function boardStart(cfg: Config, departAt: Min, vehicleAtSpot: Min, walkers: Walker[]): Min {
  const d = cfg.dispatch
  if (d.kind === 'gather') {
    const c = closeAt(cfg, departAt, walkers)
    return Math.max(c, vehicleAtSpot, ...walkers.map((r) => c + r.walk))
  }
  const full = d.kind === 'whenFull' ? Math.max(1, d.minRiders) : Infinity
  const fullAt = walkers.length >= full ? walkers.map((r) => r.at).sort((a, b) => a - b)[full - 1] : Infinity
  return Math.max(Math.min(departAt, fullAt), vehicleAtSpot, ...walkers.map((r) => r.at + r.walk))
}

export const walkers = (w: World, trip: Trip): Walker[] =>
  trip.riderIds.map((id) => {
    const q = w.riders[id].request
    return { at: q.at, walk: walkMin(q.origin, trip.spot.pos, w.config) }
  })

/** 탑승 시작 시각. 아직 기다리는 운행이면 지금 상태로 본 예정 시각, 떠난 운행이면 출발 시각 */
export function startOf(w: World, trip: Trip): Min {
  const run = w.sim.runs[trip.id]
  if (run.phase === 'waiting') return boardStart(w.config, trip.departAt, run.vehicleAtSpot, walkers(w, trip))
  return run.phase === 'boarding' ? run.startedAt : run.departedAt
}

/** dest를 하차 순서에 끼울 가장 싼 자리 (핫플 복귀까지 총 km 최소). start = 내가 합류한 뒤의 탑승 시작 시각.
 *  기존 승객 중 한 명이라도 예약 때 받은 도착 견적 + maxDetourMin을 넘겨 늦어지거나,
 *  내 탑승이 직행 × maxRideRatio + 5분을 넘는 자리는 뺀다. 늦어짐은 합승이 쌓여도 견적 기준으로 센다.
 *  차는 안 탄 사람이 있으면 boardingGraceMin만큼 더 기다렸다 떠나므로, 그 시간을 넣고 견적과 견준다. */
function cheapestInsert(w: World, trip: Trip, dest: LatLng, start: Min): { at: number; km: number } | null {
  const cfg = w.config
  const stops = trip.dropOrder.map((id) => w.riders[id].request.dest.pos)
  const leaveBy = start + cfg.boardingGraceMin
  const maxRide = driveMin(driveKm(trip.spot.pos, dest, cfg), cfg) * cfg.maxRideRatio + 5
  let best: { at: number; km: number } | null = null
  let bestKm = Infinity
  for (let k = 0; k <= stops.length; k++) {
    const route = stops.toSpliced(k, 0, dest)
    const after = cumKm(trip.spot.pos, route, cfg)
    if (driveMin(after[k], cfg) > maxRide) continue
    if (trip.dropOrder.some((id, j) => leaveBy + driveMin(after[j < k ? j : j + 1], cfg) > w.sim.quotes[id] + cfg.maxDetourMin)) continue
    const total = after[stops.length] + driveKm(route[stops.length], w.hotspot.center, cfg)
    if (total < bestKm) [best, bestKm] = [{ at: k, km: after[k] }, total]
  }
  return best
}

/** 새 운행: 가장 가까운 스팟(같으면 안전 태그 많은 쪽)과 가장 빨리 그 스팟에 갈 수 있는 차.
 *  아직 출발하지 않은 운행이 잡힌 차는 쓰지 않는다. */
function newTrip(w: World, origin: LatLng) {
  const cfg = w.config
  let spot: Spot | undefined
  let walk = Infinity
  for (const s of w.spots) {
    const m = walkMin(origin, s.pos, cfg)
    if (m > cfg.maxWalkMin) continue
    if (!spot || m < walk || (m === walk && s.safety.length > spot.safety.length)) [spot, walk] = [s, m]
  }
  if (!spot) return null

  const d = cfg.dispatch
  const approach = (home: LatLng) => driveMin(driveKm(home, spot.pos, cfg), cfg) // 차는 자기 home에서 출발한다
  if (d.kind === 'gather') {
    // 모으는 동안은 차를 잡지 않는다. 마감에 3명 이상이면 그때 가장 빨리 오는 차를 붙인다 (world.ts assignVehicle). 여기 값은 견적
    const departAt = w.now + d.windowMin
    const atSpot = Math.min(...Object.values(w.sim.vehicles).map((v) => Math.max(departAt, v.freeAt) + approach(v.home)))
    return { spot, walk, vehicleId: '', atSpot, departAt }
  }
  const held = new Set(Object.values(w.trips).filter((t) => !t.departed).map((t) => t.vehicleId))
  let vehicleId = ''
  let atSpot = Infinity
  for (const v of Object.values(w.sim.vehicles)) {
    const t = Math.max(w.now, v.freeAt) + approach(v.home)
    if (!held.has(v.id) && t < atSpot) [vehicleId, atSpot] = [v.id, t]
  }
  if (!vehicleId) return null

  const departAt = d.kind === 'fixedSlot'
    ? Math.ceil(Math.max(w.now + walk + 1, atSpot) / d.everyMin) * d.everyMin
    : Math.max(w.now + walk + d.maxWaitMin, atSpot)
  return { spot, walk, vehicleId, atSpot, departAt }
}

/** origin에서 dest로 가는 사람이 지금 고를 수 있는 운행 전부. 집 도착이 이른 순 (합승 안이 거의 같게 빠르면 그 안이 먼저) */
export function plan(w: World, origin: LatLng, dest: Place): Plan[] {
  const cfg = w.config
  const seats = SEATS[cfg.vehicleKind]
  const needed = cfg.dispatch.kind === 'fixedSlot' ? {} : { needed: cfg.dispatch.minRiders }
  const plans: Plan[] = []
  const offer = (o: { tripId: string | null; spot: Spot; walk: number; joined: number; start: Min; routeKm: number } & Omit<Plan, 'proposal'>) => {
    const rideMin = driveMin(o.routeKm, cfg) // 도착 시각은 차가 실제로 도는 길로 센다
    const km = driveKm(origin, dest.pos, cfg) // 요금과 정산은 내 출발지 → 도착지 거리 (확정). 합승해도 오르지 않는다
    plans.push({
      insertAt: o.insertAt, vehicleId: o.vehicleId, tripDepartAt: o.tripDepartAt, vehicleAtSpot: o.vehicleAtSpot,
      proposal: {
        tripId: o.tripId, spot: o.spot, walkMin: o.walk, departAt: o.start, joined: o.joined, seats, ...needed,
        rideMin, arriveAt: o.start + rideMin, km, fare: riderFare(km, cfg),
        soloTaxiFare: taxiFare(km, driveMin(km, cfg), o.start, cfg),
      },
    })
  }

  for (const trip of Object.values(w.trips)) {
    const run = w.sim.runs[trip.id]
    if (run.phase !== 'waiting' || trip.riderIds.length >= seats) continue
    const walk = walkMin(origin, trip.spot.pos, cfg)
    if (walk > cfg.maxWalkMin) continue
    if (cfg.dispatch.kind === 'gather' ? run.gathered : w.now + walk > startOf(w, trip)) continue // gather는 모으는 중에만 합류
    const start = boardStart(cfg, trip.departAt, run.vehicleAtSpot, [...walkers(w, trip), { at: w.now, walk }])
    const fit = cheapestInsert(w, trip, dest.pos, start)
    if (!fit) continue
    offer({
      tripId: trip.id, spot: trip.spot, walk, joined: trip.riderIds.length, start, routeKm: fit.km,
      insertAt: fit.at, vehicleId: trip.vehicleId, tripDepartAt: trip.departAt, vehicleAtSpot: run.vehicleAtSpot,
    })
  }

  const fresh = newTrip(w, origin)
  if (fresh) {
    const start = boardStart(cfg, fresh.departAt, fresh.atSpot, [{ at: w.now, walk: fresh.walk }])
    offer({
      tripId: null, spot: fresh.spot, walk: fresh.walk, joined: 0, start, routeKm: driveKm(fresh.spot.pos, dest.pos, cfg),
      insertAt: 0, vehicleId: fresh.vehicleId, tripDepartAt: fresh.departAt, vehicleAtSpot: fresh.atSpot,
    })
  }

  plans.sort((a, b) => a.proposal.arriveAt - b.proposal.arriveAt || a.proposal.walkMin - b.proposal.walkMin)
  // 기존 운행에 합류하는 안이 가장 빠른 안보다 poolPreferMin 안쪽으로만 늦으면 맨 앞으로. 가짜 승객은 첫 안을 잡으므로 합승이 늘고 차가 빈다.
  const pooled = plans.findIndex((p) => p.proposal.tripId !== null)
  if (pooled > 0 && plans[pooled].proposal.arriveAt <= plans[0].proposal.arriveAt + cfg.poolPreferMin) plans.unshift(...plans.splice(pooled, 1))
  return plans
}
