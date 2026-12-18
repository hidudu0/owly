import { SEATS } from './config.ts'
import { cumKm, driveMin, haversineKm, walkMin } from './geo.ts'
import type { NightReport, SpotPin, VehiclePin, World } from './index.ts'
import { cancelFee, driverPay } from './money.ts'
import { closeAt, startOf, walkers } from './plan.ts'
import type { Min, MyView, Rider, Stop, Trip, VehicleInfo } from './types.ts'
import { posAt } from './world.ts'

const noShowCount = (w: World) => Object.values(w.riders).filter((r) => r.isMe && r.status.tag === 'noShow').length

export function myView(w: World): MyView {
  const me = w.sim.me
  switch (me.tag) {
    case 'idle':
      return { tag: 'idle' }
    case 'blocked':
      return { tag: 'blocked', noShows: noShowCount(w) }
    case 'quote': {
      const best = me.options[0]
      if (!best) return { tag: 'noService' }
      return {
        tag: 'quote', dest: me.dest, km: best.km, fare: best.fare, totalMin: best.arriveAt - w.now, arriveAt: best.arriveAt,
        taxi: { fare: best.soloTaxiFare, min: driveMin(best.km, w.config) },
        bus: { fare: w.config.busFare, reachesHome: false },
      }
    }
    case 'rider':
      return riderView(w, w.riders[me.riderId])
  }
}

function vehicleInfo(w: World, trip: Trip): VehicleInfo | null {
  const v = w.sim.vehicles[trip.vehicleId]
  return v ? { id: v.id, plate: v.plate, driver: v.driver } : null
}

function riderView(w: World, r: Rider): MyView {
  const cfg = w.config
  const st = r.status
  const q = r.request
  const fee = () => cancelFee(w.sim.fares[q.id], w.now - q.at, false, cfg)
  switch (st.tag) {
    case 'reserved': {
      const trip = w.trips[st.tripId]
      const run = w.sim.runs[trip.id]
      if (run.phase === 'waiting' && !run.gathered) {
        const d = cfg.dispatch
        const close = closeAt(cfg, trip.departAt, walkers(w, trip))
        return {
          tag: 'searching', dest: q.dest, elapsedSec: (w.now - q.at) * 60, maxSec: (close - q.at) * 60,
          found: trip.riderIds.length - 1, needed: d.kind === 'fixedSlot' ? 1 : d.minRiders,
          freeCancelSec: Math.max(0, (q.at + cfg.fees.freeCancelMin - w.now) * 60),
        }
      }
      const walk = walkMin(q.origin, trip.spot.pos, cfg)
      const boardAt = startOf(w, trip)
      const atSpot = !trip.vehicleId ? null : run.phase === 'waiting' ? run.vehicleAtSpot : w.now
      return {
        tag: 'walking', spot: trip.spot, distM: Math.round(haversineKm(q.origin, trip.spot.pos) * 1000), walkMin: walk,
        vehicle: vehicleInfo(w, trip), vehicleInMin: atSpot === null ? null : Math.max(0, atSpot - w.now), boardAt,
        leaveNow: w.now >= boardAt - walk - 5, // 도착 5분 전 "지금 걸어오세요"
        riders: trip.riderIds.length, cancelFee: fee(),
      }
    }
    case 'boarding': {
      const trip = w.trips[st.tripId]
      return { tag: 'boarding', spot: trip.spot, vehicle: vehicleInfo(w, trip), secondsLeft: (st.deadline - w.now) * 60, cancelFee: fee() }
    }
    case 'onboard':
      return { tag: 'onboard', ...ride(w, w.trips[st.tripId], q.id) }
    case 'dropped':
      return { tag: 'arrived', receipt: st.receipt }
    case 'noShow':
      return { tag: 'cancelled', reason: 'noShow', fee: st.fee, noShows: noShowCount(w) }
    case 'cancelled':
      return { tag: 'cancelled', reason: 'user', fee: st.fee, noShows: noShowCount(w) }
    case 'unmatched':
      return { tag: 'unmatched', dest: q.dest }
  }
}

/** 타고 가기 화면: 탑승 인원, 내 도착 시각, 경유 목록. 아직 스팟이면 지금 탄 사람만 태우고 떠난다고 본다. */
function ride(w: World, trip: Trip, riderId: string) {
  const run = w.sim.runs[trip.id]
  let leaveAt: Min
  let drops: { riderId: string; at: Min }[]
  if (run.phase === 'riding') {
    leaveAt = run.departedAt
    drops = run.drops
  } else {
    const aboard = trip.dropOrder.filter((id) => w.riders[id].status.tag === 'onboard')
    leaveAt = run.phase === 'boarding' ? run.deadline : w.now
    const km = cumKm(trip.spot.pos, aboard.map((id) => w.riders[id].request.dest.pos), w.config)
    drops = aboard.map((id, i) => ({ riderId: id, at: leaveAt + driveMin(km[i], w.config) }))
  }
  const mine = drops.findIndex((d) => d.riderId === riderId)
  const stops: Stop[] = [
    { kind: 'board', label: trip.spot.name, at: leaveAt, me: true, done: leaveAt <= w.now },
    ...drops.map((d) => ({ kind: 'drop' as const, label: w.riders[d.riderId].request.dest.name, at: d.at, me: d.riderId === riderId, done: d.at <= w.now })),
  ]
  return {
    riders: drops.length, arriveAt: drops[mine].at, rideMin: drops[mine].at - leaveAt,
    stopsAhead: drops.filter((d, i) => i < mine && d.at > w.now).length, stops,
  }
}

/** 아직 떠나지 않았고 자리가 남은 운행 */
export function spotPins(w: World): SpotPin[] {
  const seats = SEATS[w.config.vehicleKind]
  return Object.values(w.trips)
    .filter((t) => !t.departed && t.riderIds.length < seats)
    .map((t) => ({ spot: t.spot, tripId: t.id, joined: t.riderIds.length, seats, departAt: startOf(w, t) }))
}

/** busy = 끝나지 않은 운행이 잡혀 있다 (빈 차로 핫플에 돌아가는 중이면 false) */
export function vehiclePins(w: World): VehiclePin[] {
  const busy = new Set(Object.values(w.trips).filter((t) => t.vehicleId && w.sim.runs[t.id].phase !== 'done').map((t) => t.vehicleId))
  return Object.values(w.sim.vehicles).map((v) => {
    const l = v.legs.find((x) => x.t0 <= w.now && w.now < x.t1)
    const leg = l && { from: l.from, to: l.to, k: (w.now - l.t0) / (l.t1 - l.t0) }
    return { id: v.id, pos: posAt(v.legs, w.now, w.hotspot.center), busy: busy.has(v.id), ...(leg && { leg }) }
  })
}

export function nightReport(w: World): NightReport {
  const cfg = w.config
  const riders = Object.values(w.riders)
  const served = riders.flatMap((r) => (r.status.tag === 'dropped' ? [{ r, s: r.status }] : []))
  const noShows = riders.filter((r) => r.status.tag === 'noShow').length
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
  const shiftMin = w.now - w.sim.startAt
  const driverPayTotal = driverPay(cfg.fleetSize * shiftMin, cfg)
  const fareTotal = served.reduce((a, x) => a + x.s.receipt.fare, 0)
  const subsidyTotal = driverPayTotal - fareTotal
  const denom = w.sim.requests - noShows
  const avgFare = served.length ? Math.round(fareTotal / served.length) : 0
  return {
    requests: w.sim.requests,
    served: served.length,
    noShows,
    unmatched: riders.filter((r) => r.status.tag === 'unmatched').length,
    matchRate: denom > 0 ? served.length / denom : 0,
    avgWalkMin: avg(served.map(({ r, s }) => walkMin(r.request.origin, w.trips[s.tripId].spot.pos, cfg))),
    avgWaitMin: avg(served.map(({ r, s }) => startOf(w, w.trips[s.tripId]) - r.request.at)),
    ridersPerVehicleHour: shiftMin > 0 ? served.length / (cfg.fleetSize * (shiftMin / 60)) : 0,
    driverPayTotal,
    fareTotal,
    subsidyTotal,
    subsidyPerRider: served.length ? Math.round(subsidyTotal / served.length) : 0,
    avgFare,
    breakEvenRidersPerHour: avgFare ? driverPay(60, cfg) / avgFare : 0,
  }
}
