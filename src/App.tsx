// Owly 승객 앱. 05_UI_시안 A(지도 중심)를 옮겼다. 화면은 myView(world) 하나만 보고 그린다.
import {
  BadgeCheck, ChevronLeft, ChevronRight, CircleCheck, CircleDot, CreditCard, FileText, Footprints, Gift, Grid3x3, Headphones,
  House, MapPin, Menu, MicOff, Moon, Navigation, Phone, PhoneOff, Receipt, Search, Settings, Share2, ShieldCheck, Siren, Sparkles, Star,
  Store, Ticket, User, Users, Volume2, X,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { createWorld, myView, reduce, vehiclePins } from './core/index.ts'
import type { Action, LatLng, Min, MyView, Place, SafetyTag, World } from './core/index.ts'
import destinations from './data/destinations.hongdae.json'
import hotspots from './data/hotspots.json'
import spots from './data/spots.hongdae.json'
import { getRoute, getWalk, searchPlaces } from './kakao/index.ts'
import MapView, { VAN_SVG, along, type Feature, type Track } from './MapView.tsx'
import type { DestinationPool, Spot } from './core/index.ts'

const HOT = hotspots[0]
const HERE: Place = { name: '현재 위치 · 서교동', pos: HOT.center } // 데모의 현재 위치 = 홍대입구역 앞
const START: Min = 65 // 01:05
const SPEED = 20 // 1초 = 20초
const SEARCH_BOOST = 3 // 같이 갈 사람 찾는 동안은 3배 (7분 = 7초). 시연이 늘어지지 않게
const TICK_MS = 250
const BOARDING_SLOW = 0.25 // 차가 와서 기다리는 2분은 4배 천천히 (24초). 숫자가 훅훅 줄지 않게
const WALK_SLOW = 0.5 // 걷는 동안은 2배 천천히 (250m = 약 22초)
const REAL_TIME = new Set<MyView['tag']>(['idle', 'quote', 'noService']) // 홈에서는 실제 시간대로: 시계와 차가 진짜 속도로 간다
const PRESETS: Place[] = [
  { name: '집 · 연희동', pos: { lat: 37.5683, lng: 126.9312 } },
  { name: '망원동', pos: { lat: 37.5556, lng: 126.9015 } },
  { name: '상암동', pos: { lat: 37.5794, lng: 126.8895 } },
  { name: '응암동', pos: { lat: 37.5986, lng: 126.9156 } },
  { name: '아현동', pos: { lat: 37.5547, lng: 126.9566 } },
]
const ORIGINS: Place[] = [
  HERE,
  { name: '홍대 걷고싶은거리', pos: { lat: 37.5547, lng: 126.9223 } },
  { name: '상수역', pos: { lat: 37.5478, lng: 126.9228 } },
  { name: '연남동 경의선숲길', pos: { lat: 37.5605, lng: 126.9245 } },
]
const SAFETY: Record<SafetyTag, string> = { cctv: 'CCTV', streetlight: '가로등', safeRoute: '안심귀갓길', open24h: '24시 편의점' }

const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`
const clock = (t: Min) => {
  const m = Math.floor(t)
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
const mmss = (sec: number) => {
  const s = Math.max(0, Math.floor(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
// 차는 core가 준 직선 구간(leg)을 카카오 길찾기 도로로 바꿔 그 위를 달린다. 구간마다 한 번만 묻는다
// 내 차의 구간들은 ride()가 한 번에 물어 채운다. 지도에 그리는 길과 차가 달리는 길이 같아야 해서
type Leg = NonNullable<ReturnType<typeof vehiclePins>[number]['leg']>
const roads = new Map<string, LatLng[] | 'wait'>()
const legKey = (l: { from: LatLng; to: LatLng }) => `${l.from.lat.toFixed(5)},${l.from.lng.toFixed(5)}>${l.to.lat.toFixed(5)},${l.to.lng.toFixed(5)}`
/** 구간 도로 모양. 처음 물으면 받아 오기 시작하고, 오기 전에는 undefined */
function road(l: { from: LatLng; to: LatLng }): LatLng[] | undefined {
  const key = legKey(l)
  if (!roads.has(key)) {
    roads.set(key, 'wait')
    getRoute([l.from, l.to]).then((r) => roads.set(key, r.path.length > 1 ? r.path : [l.from, l.to]))
  }
  const path = roads.get(key)
  return Array.isArray(path) ? path : undefined
}
/** 승차 지점 → 내릴 곳들을 카카오에 한 번에 묻고, 받은 구간별 길을 roads에 넣는다.
 *  구간마다 따로 물으면 카카오가 다른 길(예: 강변북로)을 줘서, 차가 그려진 경로를 벗어나 한강 위를 달렸다 */
const rides = new Map<string, Promise<LatLng[][]>>()
function ride(stops: LatLng[]): Promise<LatLng[][]> {
  const legs = stops.slice(1).map((to, i) => ({ from: stops[i], to }))
  const key = legs.map(legKey).join('|')
  if (!rides.has(key)) {
    for (const l of legs) if (!roads.has(legKey(l))) roads.set(legKey(l), 'wait')
    rides.set(key, getRoute(stops).then((r) => legs.map((l, i) => {
      const path = (r.legs[i]?.length ?? 0) > 1 ? r.legs[i] : [l.from, l.to]
      roads.set(legKey(l), path)
      return path
    })))
  }
  return rides.get(key)!
}
function onRoad(l: Leg): { pos: LatLng; heading: number; track: Track } {
  const key = legKey(l)
  const path = road(l)
  // 도로 모양이 오기 전에는 구간 처음에 서 있는다 (직선으로 가다 도로로 튀지 않게)
  const track = path ? { key, path, f: Math.max(0, Math.min(1, l.k)) } : { key, path: [l.from, l.to], f: 0 }
  return { ...along(track.path, track.f), track }
}
const lastHeading = new Map<string, number>()
const lastLeg = new Map<string, Leg>() // 차마다 마지막으로 달린 구간. 서 있는 차는 그 도로의 끝(도로 위 자리)에 세운다
const same = (a: LatLng, b: LatLng) => Math.abs(a.lat - b.lat) + Math.abs(a.lng - b.lng) < 1e-6
// 차가 쉬는 자리. 배차되면 여기서 승차 지점까지 도로로 달려온다. 홍대입구역 8번 출구까지 직선 589·777·911m이고,
// 카카오 도로가 직선의 1.1~1.3배라 core의 추정 시간(직선 × 1.3, 시속 30km)과 지도 속 달리는 길이 맞는다.
// 역 바로 옆에 세우면 중앙분리대 때문에 카카오가 짧은 거리를 유턴 1km 길로 줘서 차가 1초 만에 그 길을 돌았다
const HOMES = ['kakao-13119597', 'kakao-18118265', 'kakao-11289790'].map((id) => (spots as Spot[]).find((s) => s.id === id)!.pos)

const short = (name: string) => name.replace(/^(집|현재 위치) · /, '')

function newWorld(origin: Place, dest: Place): World {
  let w = createWorld({
    seed: Date.now() % 100000, startAt: START - 10, hotspot: HOT, spots: spots as Spot[],
    destinations: destinations as DestinationPool, companions: 3, homes: HOMES,
  })
  w = reduce(w, { type: 'tick', dtMin: 10 }) // 차와 다른 승객이 움직이는 밤으로 시작
  return reduce(w, { type: 'search', origin: origin.pos, dest })
}

type Boot = 'logo' | 'ad' | 'fold' | 'home' | 'closed'
type PageId = 'history' | 'benefits' | 'me' | 'pay' | 'safety' | 'rules' | 'help'
// 데모의 오늘 = 2026-12-19 (토). 앱 시각(분)은 이날 00:00부터 센다
const TODAY = new Date(2026, 11, 19).getTime()
type Past = { at: Date; kind: 'ride' | 'cancel'; from: string; to: string; fare: number; saved: number }
const past = (d: string, kind: Past['kind'], from: string, to: string, fare: number, saved = 0): Past => ({ at: new Date(d), kind, from, to, fare, saved })
const PAST: Past[] = [
  past('2026-12-13T01:24', 'ride', '홍대입구역 8번 출구', '연희동', 3_000, 4_000),
  past('2026-12-12T00:52', 'ride', '홍대입구역 1번 출구', '망원동', 3_000, 3_600),
  past('2026-12-06T02:05', 'ride', '상수역 2번 출구', '망원동', 3_000, 3_800),
  past('2026-12-05T01:40', 'cancel', '홍대입구역 8번 출구', '연희동', 1_500),
  past('2026-11-29T01:12', 'ride', '합정역 2번 출구', '상암동', 4_000, 9_700),
  past('2026-11-22T00:47', 'ride', '홍대입구역 8번 출구', '연희동', 3_000, 4_000),
  past('2026-11-15T01:58', 'ride', '상수역 4번 출구', '아현동', 3_000, 4_300),
  past('2026-11-08T02:20', 'ride', '홍대입구역 3번 출구', '응암동', 3_700, 8_900),
  past('2026-11-01T01:31', 'ride', '홍대입구역 8번 출구', '연희동', 3_000, 4_000),
  past('2026-10-25T00:58', 'ride', '합정역 1번 출구', '망원동', 3_000, 3_500),
]
const DAYS = '일월화수목금토'
const when = (d: Date) => d.getTime() >= TODAY
  ? `오늘 ${clock((d.getTime() - TODAY) / 60_000)}`
  : `${d.getMonth() + 1}.${String(d.getDate()).padStart(2, '0')} (${DAYS[d.getDay()]}) ${clock(d.getHours() * 60 + d.getMinutes())}`
// 서울시 지원 (06 최종안): 차 1대 시간당 37,500원 ÷ 탄 인원 − 평균 요금 5,917원. 4명이면 1명당 3,458원, 6.3명부터 0원
const subsidyFor = (riders: number) => (riders > 0 ? Math.max(0, Math.round(37_500 / riders - 5_917)) : 0)
const TABS: [PageId | null, string, typeof House][] = [[null, '홈', House], ['history', '이용내역', Receipt], ['benefits', '혜택', Gift], ['me', '내 정보', User]]

/** onClock: 아이폰 틀(Phone.tsx)의 상태 표시줄 시계를 앱 안 시각에 맞춘다 */
export default function App({ onClock }: { onClock?: (t: string) => void } = {}) {
  const [boot, setBoot] = useState<Boot>('logo')
  // 광고가 배너로 줄어든 뒤 한 번 뜨는 서비스 소개 팝업
  const [intro, setIntro] = useState(true)
  const [origin, setOrigin] = useState<Place>(HERE)
  const [dest, setDest] = useState<Place>(PRESETS[0])
  const ask = useRef({ origin: HERE, dest: PRESETS[0] })
  const [w, setW] = useState<World>(() => newWorld(HERE, PRESETS[0]))
  const [picking, setPicking] = useState<'origin' | 'dest' | null>(null)
  const [overlay, setOverlay] = useState<'menu' | 'call' | 'nav' | null>(null)
  const [page, setPage] = useState<PageId | null>(null)
  const [history, setHistory] = useState<Past[]>(PAST)
  const [route, setRoute] = useState<{ key: string; legs: LatLng[][] } | null>(null)
  const [stars, setStars] = useState(0)

  // 시계. 홈에 있는 동안은 견적을 계속 새로 낸다
  useEffect(() => {
    let bootMs = 0
    const id = setInterval(() => {
      // 피드백 모드(/feedback.html)가 화면을 멈춰 둘 때
      if ((window as { owlyPaused?: boolean }).owlyPaused) return
      // 첫 화면 3초 → 광고 2초 → 광고가 배너 자리로 줄어듦 → 홈
      bootMs += TICK_MS
      if (bootMs === 3000) setBoot((s) => (s === 'logo' ? 'ad' : s))
      if (bootMs === 5000) setBoot((s) => (s === 'ad' ? 'fold' : s))
      if (bootMs === 5750) setBoot((s) => (s === 'fold' ? 'home' : s))
      setW((cur) => {
        const tag = myView(cur).tag
        const boost = tag === 'searching' ? SEARCH_BOOST : tag === 'boarding' ? BOARDING_SLOW : tag === 'walking' ? WALK_SLOW : REAL_TIME.has(tag) ? 1 / SPEED : 1
        let n = reduce(cur, { type: 'tick', dtMin: (SPEED * boost * TICK_MS) / 60000 })
        if (n.sim.me.tag === 'quote') n = reduce(n, { type: 'search', origin: ask.current.origin.pos, dest: ask.current.dest })
        return n
      })
    }, TICK_MS)
    return () => clearInterval(id)
  }, [])

  const send = (...actions: Action[]) => setW((cur) => actions.reduce(reduce, cur))
  const search = (): Action => ({ type: 'search', origin: ask.current.origin.pos, dest: ask.current.dest })
  const home = () => send({ type: 'reset' }, search())
  const pick = (p: Place) => {
    if (picking === 'origin') { ask.current.origin = p; setOrigin(p) } else { ask.current.dest = p; setDest(p) }
    setPicking(null)
    send(search())
  }

  const v = myView(w)
  const me = w.sim.me.tag === 'rider' ? w.riders[w.sim.me.riderId] : undefined
  const trip = me && 'tripId' in me.status ? w.trips[me.status.tripId] : undefined
  // 내 이동 경로 (승차 지점 → 내릴 곳들). 걷는 동안 미리 받아 두어 차가 구간이 바뀔 때 길을 기다리며 서지 않는다
  const stops = trip && (v.tag === 'walking' || v.tag === 'boarding' || v.tag === 'onboard')
    ? [trip.spot.pos, ...trip.dropOrder.map((id) => w.riders[id].request.dest.pos)] : null
  const stopsKey = stops?.map((p) => `${p.lat},${p.lng}`).join(';') ?? ''
  const cars = vehiclePins(w).map((c) => {
    if (!c.leg || same(c.leg.from, c.leg.to)) {
      // 서 있는 차: 방금 끝낸 구간이 있으면 그 도로의 끝, 없으면 core 자리 (쉬는 차는 자기 자리)
      const l = lastLeg.get(c.id)
      const pos = (l && same(l.to, c.pos) && road(l)?.at(-1)) || c.pos
      return { ...c, pos, heading: lastHeading.get(c.id) ?? onRoad({ from: pos, to: HOT.center, k: 0 }).heading }
    }
    lastLeg.set(c.id, c.leg)
    const r = onRoad(c.leg)
    lastHeading.set(c.id, r.heading)
    return { ...c, pos: r.pos, heading: r.heading, track: r.track }
  })

  // 걸어가는 나: 매칭된 순간부터 승차 지점까지 걷는 속도대로 움직인다
  const walkFrom = useRef<{ trip: string; at: Min; min?: number } | null>(null)
  if (v.tag === 'walking' && trip && walkFrom.current?.trip !== trip.id) walkFrom.current = { trip: trip.id, at: w.now }
  // 차가 먼저 와도(탑승 대기) 나는 순간 이동하지 않고 마저 걷는다
  const walkMinutes = v.tag === 'walking' ? v.walkMin : walkFrom.current?.min ?? 0
  if (v.tag === 'walking' && walkFrom.current) walkFrom.current.min = v.walkMin
  const walked = (v.tag === 'walking' || v.tag === 'boarding') && walkFrom.current ? Math.min(1, (w.now - walkFrom.current.at) / Math.max(0.1, walkMinutes)) : 0
  // 걷는 길은 보행 경로(골목·보도)를 따라간다
  const spot = v.tag === 'walking' || v.tag === 'boarding' ? v.spot : null
  const [walk, setWalk] = useState<{ trip: string; path: LatLng[] } | null>(null)
  useEffect(() => {
    if (!spot || !trip || walk?.trip === trip.id) return
    setWalk({ trip: trip.id, path: [origin.pos, spot.pos] })
    getWalk(origin.pos, spot.pos).then((path) => setWalk({ trip: trip.id, path }))
  }, [spot, trip, walk, origin.pos])
  const walkPath = spot ? (walk?.trip === trip?.id ? walk!.path : [origin.pos, spot.pos]) : []
  const mePos = spot ? along(walkPath, walked).pos : origin.pos

  // 결제가 되면 아이폰 알림처럼 위에서 내려온다
  const [noti, setNoti] = useState<{ id: number; title: string; body: string } | null>(null)
  const notify = (title: string, body: string) => setNoti({ id: Date.now(), title, body })
  const cancelFee = v.tag === 'cancelled' ? v.fee : 0
  // 결제 알림은 화면이 바뀌고 0.5초 뒤에 (실제 결제 승인처럼 한 박자 늦게)
  useEffect(() => {
    if (v.tag !== 'cancelled' || v.fee <= 0) return
    const t = setTimeout(() => notify('결제 완료', `${v.reason === 'noShow' ? '노쇼 요금' : '늦은 취소 요금'} ${won(v.fee)}이 결제됐어요 · 신한카드 ••12`), 500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.tag, cancelFee])

  // 타고 가는 길: 카카오 길찾기(배포 환경) 또는 직선. 같은 길을 지도에 그리고 차도 그 위를 달린다
  useEffect(() => {
    if (!stops) return
    if (trip!.vehicleId) road({ from: stops.at(-1)!, to: w.sim.vehicles[trip!.vehicleId].home }) // 다 내려 주고 쉬는 자리로 돌아가는 길
    let live = true
    ride(stops).then((legs) => live && setRoute({ key: stopsKey, legs }))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopsKey, trip?.vehicleId])

  // 내린 이동은 이용내역 맨 위에 쌓는다
  const receipt = v.tag === 'arrived' ? v.receipt : null
  useEffect(() => {
    if (!receipt) return
    const t = setTimeout(() => notify('결제 완료', `${short(ask.current.dest.name)}까지 ${won(receipt.fare)} 결제됐어요 · 신한카드 ••12`), 500)
    setHistory((h) => [{ at: new Date(TODAY + receipt.boardAt * 60_000), kind: 'ride', from: receipt.spotName, to: short(ask.current.dest.name), fare: receipt.fare, saved: Math.max(0, receipt.soloTaxiFare - receipt.fare) }, ...h])
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receipt?.dropAt])

  const { features, fit, fitKey } = useMemo(() => mapFor(v, w, trip, route?.key === stopsKey ? route.legs : undefined, cars, origin.pos, mePos, dest, walkPath),
    [v, w, trip, route, cars, origin, mePos, dest, walkPath])

  const hhmm = clock(w.now).replace(/^0/, '')
  useEffect(() => { onClock?.(hhmm) }, [hhmm, onClock])

  const onHome = v.tag === 'quote' || v.tag === 'idle' || v.tag === 'noService'
  const tabPage = page === 'history' || page === 'benefits' || page === 'me'
  const showTabs = onHome && (!page || tabPage)
  const showIntro = intro && (boot === 'home' || boot === 'closed')
  const screen = boot === 'logo' || boot === 'ad' ? boot
    : showIntro ? 'intro'
    : overlay ?? page ?? (picking ? 'picker' : v.tag)
  const go = (p: PageId | null) => { setOverlay(null); setPage(p) }
  return (
    <div className={`app ${showTabs ? 'with-tabs' : ''}`} data-screen={screen} data-dark={boot === 'logo' || boot === 'ad' || overlay === 'call' ? '' : undefined}>
      {/* 홈 배너가 생기거나 닫히면 다시 맞춘다: 내 위치가 늘 보이는 지도 가운데에 */}
      <MapView features={features} fit={fit} fitKey={fitKey + (onHome && boot === 'home' ? '-banner' : '')} padBottom={SHEET_H[v.tag] ?? 320} />
      <Top v={v} walkLeft={1 - walked} cars={cars.length} onBack={() => send({ type: 'cancel' })} onMenu={() => setOverlay('menu')} />
      <div className="sheet">
        {onHome && (boot === 'fold' || boot === 'home') && (
          <div className={`mini ${boot === 'fold' ? 'hide' : ''}`} role="note">
            <span className="thumb" />
            <button className="grow plain" onClick={() => go('benefits')}><b><span className="mn">광화문 마켓</span> · 1.10까지</b><small>12.31은 00:30까지 · 광고</small></button>
            <button className="x" type="button" onClick={() => setBoot('closed')} aria-label="배너 닫기">그만 보기<X size={15} /></button>
          </div>
        )}
        <Sheet v={v} origin={origin} dest={dest} onPickOrigin={() => setPicking('origin')} onPick={() => setPicking('dest')}
          onCall={() => setOverlay('call')} onNav={() => setOverlay('nav')} walkLeft={1 - walked} send={send} home={home} stars={stars} setStars={setStars} riders={trip?.riderIds.length ?? 0} />
      </div>
      {page && <Page id={page} history={history} onBack={() => setPage(null)} go={go} tabbed={showTabs} notify={notify} />}
      {showTabs && (
        <nav className="tabs" aria-label="아래 메뉴">
          {TABS.map(([id, label, Icon]) => (
            <button key={label} className={page === id ? 'on' : ''} onClick={() => go(id)}><Icon size={20} />{label}</button>
          ))}
        </nav>
      )}
      {picking && <Picker mode={picking} onPick={pick} onClose={() => setPicking(null)} />}
      {overlay === 'menu' && <Drawer go={go} onClose={() => setOverlay(null)} />}
      {overlay === 'call' && (v.tag === 'walking' || v.tag === 'boarding') && <CallScreen vehicle={v.vehicle} onEnd={() => setOverlay(null)} />}
      {overlay === 'nav' && v.tag === 'walking' && <NavScreen from={mePos} path={walkPath} v={v} onClose={() => setOverlay(null)} />}
      {(boot === 'logo' || boot === 'ad' || boot === 'fold') && <Splash stage={boot} />}
      {showIntro && (
        <div className="dim intro" onClick={() => setIntro(false)}>
          <div className="intro-card" role="dialog" aria-modal="true" aria-label="Owly 소개" onClick={(e) => e.stopPropagation()}>
            <button className="intro-x" type="button" onClick={() => setIntro(false)} aria-label="닫기"><X size={22} /></button>
            <div className="intro-art"><img src="/img/olly-lantern.png" alt="택시 랜턴을 든 올리" width={480} height={465} /></div>
            <p>올리는 근처에 있는 사람들을 픽업해서<br />각자 <b>집 앞</b>으로 데려다주는 서비스예요</p>
          </div>
        </div>
      )}
      {noti && <Noti key={noti.id} title={noti.title} body={noti.body} onDone={() => setNoti(null)} />}
    </div>
  )
}

const SHEET_H: Partial<Record<MyView['tag'], number>> = { quote: 400, searching: 300, walking: 350, boarding: 350, onboard: 300, arrived: 500 }

type Car = ReturnType<typeof vehiclePins>[number] & { heading: number; track?: Track }
function mapFor(v: MyView, w: World, trip: World['trips'][string] | undefined, routeLegs: LatLng[][] | undefined, cars: Car[], origin: LatLng, mePos: LatLng, dest: Place, walkPath: LatLng[]) {
  const f: Feature[] = []
  const myCar = cars.find((c) => c.id === trip?.vehicleId)
  const car = (c: Car): Feature => ({ id: `car-${c.id}`, kind: 'car', pos: c.pos, heading: c.heading, track: c.track, mine: c.id === trip?.vehicleId })
  const carsAll = () => cars.forEach((c) => f.push(car(c)))
  switch (v.tag) {
    case 'searching': {
      f.push({ id: 'radar', kind: 'radar', pos: origin })
      for (const id of trip?.riderIds ?? []) {
        const r = w.riders[id]
        if (!r.isMe) f.push({ id: `rider-${id}`, kind: 'rider', pos: r.request.origin })
      }
      f.push({ id: 'me', kind: 'me', pos: origin })
      return { features: f, fit: [origin], fitKey: 'search' }
    }
    case 'walking':
    case 'boarding': {
      f.push({ id: 'walk', kind: 'walk', path: walkPath })
      if (myCar) f.push(car(myCar))
      f.push({ id: 'spot', kind: 'spot', pos: v.spot.pos, label: '여기서 타요' })
      f.push({ id: 'me', kind: 'me', pos: mePos })
      // 배차된 차가 쉬는 자리에서 달려오는 모습이 보이게 차도 화면에 넣는다
      return { features: f, fit: [origin, v.spot.pos, ...(myCar ? [myCar.pos] : [])], fitKey: `walk-${v.spot.id}-${myCar?.id ?? ''}` }
    }
    case 'onboard': {
      const drops = trip!.dropOrder.map((id) => w.riders[id].request.dest.pos)
      const legs = routeLegs ?? drops.map((p, i) => [i ? drops[i - 1] : trip!.spot.pos, p])
      const path = legs.flat()
      // 내가 내리는 곳까지는 파랗게, 그 뒤로 다른 사람을 내려 주러 가는 길은 회색
      const mine = trip!.dropOrder.findIndex((id) => w.riders[id].isMe)
      f.push({ id: 'route', kind: 'route', path: legs.slice(0, mine + 1).flat() })
      if (mine < legs.length - 1) f.push({ id: 'route-rest', kind: 'route', path: [legs[mine].at(-1)!, ...legs.slice(mine + 1).flat()], muted: true })
      for (const id of trip?.dropOrder ?? []) {
        const r = w.riders[id]
        f.push(r.isMe ? { id: 'dest', kind: 'dest', pos: r.request.dest.pos } : { id: `drop-${id}`, kind: 'other', pos: r.request.dest.pos })
      }
      if (myCar) f.push(car(myCar))
      return { features: f, fit: path, fitKey: `ride-${trip?.id}-${path.length}` }
    }
    case 'arrived':
      f.push({ id: 'me', kind: 'me', pos: dest.pos })
      return { features: f, fit: [dest.pos], fitKey: 'arrived' }
    default:
      carsAll()
      f.push({ id: 'me', kind: 'me', pos: origin })
      // 쉬는 차(내 위치 1.5km 안)도 화면에 넣는다. 차는 역에서 0.6~0.9km 떨어진 자리에서 쉰다
      return { features: f, fit: [origin, ...cars.filter((c) => !c.busy && Math.hypot(c.pos.lat - origin.lat, (c.pos.lng - origin.lng) * 0.79) < 0.0135).map((c) => c.pos)], fitKey: `home-${origin.lat}` }
  }
}

function Top({ v, cars, walkLeft, onBack, onMenu }: { v: MyView; cars: number; walkLeft: number; onBack: () => void; onMenu: () => void }) {
  const chip = (icon: ReactNode, text: string) => <span className="chip float">{icon}{text}</span>
  switch (v.tag) {
    case 'searching':
      return <div className="top"><button className="ico circ float" aria-label="호출 취소" onClick={onBack}><ChevronLeft size={20} /></button></div>
    case 'walking':
      return <div className="top">{chip(<Footprints size={16} />, walkLeft < 0.02 ? '승차 지점 도착' : `도보 ${Math.max(1, Math.ceil(v.walkMin * walkLeft))}분`)}</div>
    case 'boarding':
      return <div className="top"><span className="chip arrived"><i />차가 도착했어요 · 지금 타세요</span></div>
    case 'onboard':
      return <div className="top">{chip(<Users size={16} />, `지금 ${v.riders}명 탑승`)}</div>
    case 'arrived':
      return null
    default:
      return <div className="top"><button className="ico circ float" aria-label="메뉴" onClick={onMenu}><Menu size={20} /></button>{chip(<Moon size={16} />, `홍대 ${cars}대 운행 중`)}</div>
  }
}

const Van = () => <span className="van-ico" dangerouslySetInnerHTML={{ __html: VAN_SVG }} />
const Verified = () => <span className="verified"><BadgeCheck size={15} fill="var(--ac)" color="#fff" />인증 기사</span>

type SheetProps = {
  v: MyView; origin: Place; dest: Place; onPickOrigin: () => void; onPick: () => void; onCall: () => void; onNav: () => void; walkLeft: number
  send: (...a: Action[]) => void; home: () => void; stars: number; setStars: (n: number) => void; riders: number
}

function Sheet({ v, origin, dest, onPickOrigin, onPick, onCall, onNav, walkLeft, send, home, stars, setStars, riders }: SheetProps) {
  switch (v.tag) {
    case 'idle':
    case 'quote':
    case 'noService':
      return (
        <>
          <div className="where">
            <button className="row sm plain" onClick={onPickOrigin}><CircleDot size={18} color="var(--ac)" /><span className="sub">출발</span><b className="end">{origin.name}</b></button>
            <div className="hr tight" />
            <button className="row sm plain" onClick={onPick}><House size={18} /><span className="sub">도착</span><b className="end">{dest.name}</b></button>
          </div>
          {v.tag === 'quote' ? (
            <button className="btn" onClick={() => send({ type: 'reserve' })} style={{ marginTop: 12 }}>같이 탈 사람 찾기</button>
          ) : v.tag === 'noService' ? (
            <>
              <p className="msg">근처 250m 안에 승차 지점이 없어요. 출발 위치를 바꿔 보세요.</p>
              <button className="btn" onClick={onPickOrigin}>출발 위치 바꾸기</button>
            </>
          ) : (
            <button className="btn" onClick={onPick} style={{ marginTop: 12 }}>어디로 가세요?</button>
          )}
        </>
      )
    case 'searching': {
      const pct = Math.min(100, (v.elapsedSec / v.maxSec) * 100)
      return (
        <>
          <p className="title">{short(v.dest.name)} 방향으로 가는<br />사람을 찾고 있어요</p>
          <div className="row sp sm" style={{ margin: '14px 0 6px' }}><span className="sub">찾는 시간</span><b className="num">{mmss(v.elapsedSec)} / 최대 {mmss(v.maxSec)}</b></div>
          <div className="bar"><i style={{ width: `${pct}%` }} /></div>
          <div className="row sp found">
            <div className="row avatars">
              {Array.from({ length: v.found }, (_, i) => <span key={i} className="ico circ s34 pop"><User size={18} /></span>)}
            </div>
            <span className="sm">같은 방향 <b>{v.found}명</b> 찾음</span>
          </div>
          <p className="sm sub" style={{ marginBottom: 12 }}>
            {v.freeCancelSec > 0 ? `${Math.ceil(v.freeCancelSec)}초 안에 취소하면 요금이 없어요.` : '1분 안에 취소하면 요금이 없어요. 지금은 요금의 50%가 나가요.'}
          </p>
          <button className="btn ghost" onClick={() => send({ type: 'cancel' })}>호출 취소</button>
        </>
      )
    }
    case 'walking':
    case 'boarding': {
      const tags = v.spot.safety.map((t) => SAFETY[t]).join(' · ')
      const walking = v.tag === 'walking'
      return (
        <>
          {walking ? <p className="lead">승차 지점까지 걸어가세요</p> : <p className="count">{mmss(v.secondsLeft)}<span>뒤에 출발해요</span></p>}
          <p className="title" style={{ marginTop: 2 }}>{v.spot.name}</p>
          <p className="sm sub">{walking ? `${Math.round(v.distM * walkLeft)}m 남음 · ` : ''}{tags || '큰길 쪽 승차 지점'}</p>
          <div className="hr" />
          <div className="row">
            <Van />
            {v.vehicle ? (
              <div className="grow"><b>{v.vehicle.plate}</b><div className="sm sub row driver">노란색 승합차 · {v.vehicle.driver}<Verified /></div></div>
            ) : (
              <div className="grow"><b>차를 배정하고 있어요</b><div className="sm sub">가장 빨리 오는 차를 붙여요</div></div>
            )}
            <div style={{ textAlign: 'right' }}>
              {walking
                ? (v.vehicleInMin === null ? <b className="ac">배차 중</b> : v.vehicleInMin < 0.5 ? <b className="ac">도착</b> : <><b className="ac">{Math.ceil(v.vehicleInMin)}분 후</b><div className="sm sub">도착</div></>)
                : <><b className="ac">도착</b><div className="sm sub">기다리는 중</div></>}
            </div>
          </div>
          <p className="sm sub" style={{ margin: '12px 0' }}>{walking ? '차는 도착하고 2분 기다린 뒤 출발해요.' : '2분 안에 타 주세요. 안 타면 노쇼로 요금 전액이 나가요.'}</p>
          {walking ? (
            <div className="row" style={{ gap: 8 }}>
              <button className="btn ghost" style={{ flex: 1 }} onClick={onCall} disabled={!v.vehicle}><Phone size={18} />전화</button>
              <button className="btn" style={{ flex: 2 }} onClick={onNav}><Navigation size={18} />길 안내</button>
            </div>
          ) : (
            <div className="row" style={{ gap: 8 }}>
              <button className="btn ghost" style={{ flex: 1 }} onClick={onCall}><Phone size={18} />전화</button>
              <button className="btn" style={{ flex: 2 }} onClick={() => send({ type: 'board' })}>탔어요</button>
            </div>
          )}
          <button className="link" onClick={() => send({ type: 'cancel' })}>호출 취소{v.cancelFee > 0 ? ` (${won(v.cancelFee)})` : ''}</button>
        </>
      )
    }
    case 'onboard': {
      const myIdx = v.stops.filter((s) => s.kind === 'drop').findIndex((s) => s.me) + 1
      return (
        <>
          <div className="row sp"><p className="title">{clock(v.arriveAt)} 도착 예정</p><span className="chip">약 {Math.max(1, Math.round(v.rideMin))}분</span></div>
          <div className="stops">
            {v.stops.map((s, i) => (
              <div key={i} className={`row ${s.done && !s.me ? 'sub' : ''}`}>
                {s.kind === 'board' || (s.done && !s.me) ? <CircleCheck size={19} color="#fff" fill="#12B76A" /> : s.me ? <MapPin size={18} color="var(--ac)" /> : <CircleDot size={18} color="var(--sub)" />}
                {s.me && s.kind === 'drop'
                  ? <b className="grow">{short(s.label)} · 나는 {myIdx}번째 하차</b>
                  : <span className={`grow ${s.kind === 'board' ? 'sub' : ''}`}>{short(s.label)} · {s.kind === 'board' ? '탑승' : '1명 하차'}</span>}
                {s.me && s.kind === 'drop' ? <b>{clock(s.at)}</b> : <span className="sub">{clock(s.at)}</span>}
              </div>
            ))}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn ghost sm14"><Share2 size={18} />위치 공유</button>
            <button className="btn ghost sm14 danger"><Siren size={18} />긴급 신고</button>
          </div>
        </>
      )
    }
    case 'arrived': {
      const r = v.receipt
      const saved = r.soloTaxiFare - r.fare
      return (
        <>
          <p className="title">{short(dest.name)}에 내렸어요</p>
          {saved > 0 && (
            <div className="save"><span className="sm">혼자 택시였다면 <s>{won(r.soloTaxiFare)}</s></span><b>{won(saved)} 아꼈어요</b></div>
          )}
          <div className="paybox">
            <div className="row sp"><span className="sm">결제 금액</span><b style={{ fontSize: 18 }}>{won(r.fare)}</b></div>
            <div className="row sp sm sub" style={{ marginTop: 4 }}><span>거리 {r.km.toFixed(1)}km</span><span>{r.distanceFare > 0 ? `기본 ${won(r.baseFare)} + 거리 ${won(r.distanceFare)}` : '기본요금 (4km까지)'}</span></div>
            <div className="row sp sm sub" style={{ marginTop: 4 }}><span>홍대 {clock(r.boardAt)} → {short(dest.name)} {clock(r.dropAt)}</span><span>카드 ••12</span></div>
            <div className="row sp sm sub" style={{ marginTop: 4 }}><span>서울시 심야 귀가 지원 · {riders}명 탑승</span><span>{subsidyFor(riders) > 0 ? won(subsidyFor(riders)) : '없음 (6.3명 이상)'}</span></div>
          </div>
          <p className="rate">이번 이동은 어땠나요?</p>
          <div className="row stars">
            {[1, 2, 3, 4, 5].map((n) => <button key={n} className="plain" aria-label={`${n}점`} onClick={() => setStars(n)}><Star size={34} fill={n <= stars ? '#F5B400' : 'none'} color={n <= stars ? '#F5B400' : '#C9CDD6'} /></button>)}
          </div>
          <button className="btn" onClick={() => { setStars(0); home() }}>확인</button>
        </>
      )
    }
    case 'unmatched':
      return (
        <>
          <p className="title">같이 갈 사람을 찾지 못했어요</p>
          <p className="sm sub" style={{ margin: '6px 0 14px' }}>7분 동안 {short(v.dest.name)} 방향으로 3명이 모이지 않았어요. 요금은 나가지 않아요.</p>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn ghost" style={{ flex: 1 }} onClick={home}>처음으로</button>
            <button className="btn" style={{ flex: 2 }} onClick={() => { home(); send({ type: 'reserve' }) }}>다시 찾기</button>
          </div>
        </>
      )
    case 'cancelled':
      return v.reason === 'noShow' ? (
        <>
          <p className="title">차가 출발했어요</p>
          <p className="sm sub" style={{ margin: '6px 0 14px' }}>요금 {won(v.fee)}이 결제됐어요. 최근 30일 노쇼 {v.noShows}회예요.{v.noShows >= 2 ? ' 3회면 7일 동안 이용이 제한돼요.' : ''}</p>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn ghost" style={{ flex: 1 }}>사정이 있었어요</button>
            <button className="btn" style={{ flex: 2 }} onClick={home}>다음 차 부르기</button>
          </div>
        </>
      ) : (
        <>
          <p className="title">호출을 취소했어요</p>
          <p className="sm sub" style={{ margin: '6px 0 14px' }}>{v.fee > 0 ? `늦은 취소라 요금의 50%, ${won(v.fee)}이 결제됐어요.` : '1분 안에 취소해서 요금이 없어요.'}</p>
          <button className="btn" onClick={home}>확인</button>
        </>
      )
    case 'blocked':
      return (
        <>
          <p className="title">이용이 잠시 제한됐어요</p>
          <p className="sm sub" style={{ margin: '6px 0 14px' }}>최근 30일 노쇼 {v.noShows}회라 내일 낮 12시부터 7일 동안 호출할 수 없어요. 본인 잘못이 아니면 이의를 신청해 주세요.</p>
          <button className="btn ghost">사정이 있었어요</button>
        </>
      )
  }
}

function Picker({ mode, onPick, onClose }: { mode: 'origin' | 'dest'; onPick: (p: Place) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Place[]>([])
  useEffect(() => {
    const t = setTimeout(() => { searchPlaces(q).then(setHits) }, 250)
    return () => clearTimeout(t)
  }, [q])
  const list = q.trim() ? hits : mode === 'origin' ? ORIGINS : PRESETS
  return (
    <div className="picker">
      <div className="row" style={{ gap: 6 }}>
        <button className="ico circ plain" aria-label="닫기" onClick={onClose}><ChevronLeft size={22} /></button>
        <label className="search grow"><Search size={18} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === 'origin' ? '어디서 타세요?' : '어디로 가세요?'} /></label>
      </div>
      <p className="sm sub" style={{ margin: '16px 4px 6px' }}>{q.trim() ? '검색 결과 (서울 안)' : mode === 'origin' ? '내 주변' : '자주 가는 곳'}</p>
      {list.map((p) => (
        <button key={`${p.name}${p.pos.lat}`} className="hit" onClick={() => onPick(p)}>
          {p === HERE ? <CircleDot size={18} color="var(--ac)" /> : <MapPin size={18} color="var(--sub)" />}<span className="grow">{p.name}</span>
        </button>
      ))}
      {q.trim() && hits.length === 0 && <p className="sm sub" style={{ margin: '8px 4px' }}>결과가 없어요. 다른 이름으로 찾아 보세요.</p>}
    </div>
  )
}

const MENU: [PageId, string, typeof House][] = [
  ['history', '이용내역', Receipt], ['pay', '결제 수단', CreditCard], ['benefits', '쿠폰·혜택', Ticket],
  ['safety', '안심 설정', ShieldCheck], ['rules', '취소·노쇼 규정', FileText], ['help', '고객센터', Headphones], ['me', '내 정보·설정', Settings],
]

function Drawer({ go, onClose }: { go: (p: PageId) => void; onClose: () => void }) {
  // 바탕을 누르거나 왼쪽으로 끌면 부드럽게 닫힌다
  const [out, setOut] = useState(false)
  const [dx, setDx] = useState(0)
  const drag = useRef<{ x: number; on: boolean } | null>(null)
  const dragged = useRef(false)
  const close = () => { setDx(0); setOut(true); setTimeout(onClose, 230) }
  return (
    <div className={`dim ${out ? 'out' : ''}`} onClick={close}>
      <aside className="drawer" style={dx ? { transform: `translateX(${dx}px)`, transition: 'none' } : undefined}
        onClick={(e) => e.stopPropagation()}
        onClickCapture={(e) => { if (dragged.current) { e.stopPropagation(); dragged.current = false } }}
        onPointerDown={(e) => { drag.current = { x: e.clientX, on: false } }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          const m = e.clientX - d.x
          if (!d.on && m < -6) { d.on = true; dragged.current = true; e.currentTarget.setPointerCapture(e.pointerId) }
          if (d.on) setDx(Math.min(0, m))
        }}
        onPointerUp={() => { const on = drag.current?.on; drag.current = null; if (on && dx < -60) close(); else setDx(0) }}
      >
        <div className="row who">
          <span className="ico circ s48"><User size={24} /></span>
          <div><b>올빼미 회원님</b><p className="sm sub row" style={{ gap: 4 }}><BadgeCheck size={14} fill="var(--ac)" color="#fff" />본인 인증 완료</p></div>
        </div>
        {MENU.map(([id, label, Icon]) => (
          <button key={id} className="hit" onClick={() => go(id)}><Icon size={19} color="var(--sub)" /><span className="grow">{label}</span><ChevronRight size={18} color="var(--sub)" /></button>
        ))}
      </aside>
    </div>
  )
}

const TITLES: Record<PageId, string> = { history: '이용내역', benefits: '혜택', me: '내 정보', pay: '결제 수단', safety: '안심 설정', rules: '취소·노쇼 규정', help: '고객센터' }

function Toggle({ label, sub, on: init }: { label: string; sub: string; on: boolean }) {
  const [on, setOn] = useState(init)
  return (
    <button className="hit" onClick={() => setOn(!on)} aria-pressed={on}>
      <span className="grow"><span style={{ display: 'block' }}>{label}</span><span className="sm sub">{sub}</span></span>
      <span className={`toggle ${on ? 'on' : ''}`}><i /></span>
    </button>
  )
}

function Page({ id, history, onBack, go, tabbed, notify }: { id: PageId; history: Past[]; onBack: () => void; go: (p: PageId) => void; tabbed: boolean; notify: (t: string, b: string) => void }) {
  const body: Record<PageId, ReactNode> = {
    history: <History history={history} />,
    benefits: <Benefits notify={notify} />,
    me: (
      <>
        <div className="row who card">
          <span className="ico circ s48"><User size={24} /></span>
          <div className="grow"><b>올빼미 회원님</b><p className="sm sub row" style={{ gap: 4 }}><BadgeCheck size={14} fill="var(--ac)" color="#fff" />신분증 본인 인증 완료</p></div>
        </div>
        <div className="stat3">
          <div><b>{history.filter((h) => h.kind === 'ride').length}회</b><span>이용</span></div><div><b>0회</b><span>최근 30일 노쇼</span></div><div><b>4.9</b><span>매너 점수</span></div>
        </div>
        {(['pay', 'safety', 'rules', 'help'] as PageId[]).map((p) => (
          <button key={p} className="hit" onClick={() => go(p)}><span className="grow">{TITLES[p]}</span><ChevronRight size={18} color="var(--sub)" /></button>
        ))}
        <p className="credit">© 2026 CRAVE · Owly</p>
      </>
    ),
    pay: (
      <>
        <div className="card pay"><CreditCard size={22} /><div className="grow"><b>신한카드 ••12</b><p className="sm sub">기본 결제 수단 · 내리면 자동 결제</p></div><span className="chip">기본</span></div>
        <button className="btn ghost">+ 카드 추가</button>
      </>
    ),
    safety: (
      <>
        <Toggle label="탈 때 보호자에게 위치 보내기" sub="엄마 · 010-****-1234" on />
        <Toggle label="동성끼리만 타기" sub="같은 성별 승객끼리만 묶어요. 기다림이 길어질 수 있어요" on={false} />
        <Toggle label="내릴 때 도착 알림 보내기" sub="보호자에게 하차 시각과 위치를 보내요" on />
        <p className="sm sub" style={{ marginTop: 14 }}>모든 기사님은 운수사 인증과 보험 가입을 마쳤어요. 차 안에서 위험하면 긴급 신고를 누르세요.</p>
      </>
    ),
    rules: (
      <div className="rules">
        <p><b>호출 1분 안 취소</b><span>무료</span></p>
        <p><b>1분 뒤 취소</b><span>요금의 50%</span></p>
        <p><b>차가 온 뒤 2분 안에 안 타면 (노쇼)</b><span>요금 전액</span></p>
        <p><b>30일 안에 노쇼 3회</b><span>7일 이용 정지</span></p>
        <p><b>같이 갈 사람이 7분 안에 3명 안 모이면</b><span>요금 없음</span></p>
      </div>
    ),
    help: <Help history={history} notify={notify} />,
  }
  return (
    <div className={`page ${tabbed ? 'tabbed' : ''}`}>
      <div className="row page-head">
        {!tabbed && <button className="ico circ plain" aria-label="뒤로" onClick={onBack}><ChevronLeft size={22} /></button>}
        <b className="title">{TITLES[id]}</b>
      </div>
      {body[id]}
    </div>
  )
}

/** 이용내역: 결제 내역 화면처럼 검색, 종류·기간 거르기, 달마다 묶기 */
function History({ history }: { history: Past[] }) {
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<'all' | Past['kind']>('all')
  const [months, setMonths] = useState(3)
  const since = new Date(TODAY)
  since.setMonth(since.getMonth() - months)
  const list = history.filter((h) => (kind === 'all' || h.kind === kind) && (months === 0 || h.at >= since)
    && (!q.trim() || `${h.from} ${h.to}`.includes(q.trim())))
  const month = (d: Date) => `${d.getFullYear()}년 ${d.getMonth() + 1}월`
  const thisMonth = history.filter((h) => month(h.at) === month(new Date(TODAY)))
  return (
    <>
      <div className="card soft"><span className="sm sub">이번 달 택시 대신 아낀 돈</span><b className="big ac">{won(thisMonth.reduce((a, h) => a + h.saved, 0))}</b>
        <span className="sm sub">{thisMonth.filter((h) => h.kind === 'ride').length}번 같이 탔어요</span></div>
      <label className="search sm-search"><Search size={17} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="장소로 찾기 (예: 연희동)" />
        {q && <button className="plain x-btn" aria-label="지우기" onClick={() => setQ('')}><X size={16} /></button>}</label>
      <div className="row filters">
        {([['all', '전체'], ['ride', '이용'], ['cancel', '취소·노쇼']] as const).map(([k, label]) => (
          <button key={k} className={`fchip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{label}</button>
        ))}
        <select className="fchip end" value={months} onChange={(e) => setMonths(Number(e.target.value))} aria-label="기간">
          <option value={1}>최근 1개월</option><option value={3}>최근 3개월</option><option value={0}>전체 기간</option>
        </select>
      </div>
      {list.length === 0 && <p className="empty">{q.trim() ? `'${q.trim()}' 이용내역이 없어요` : '이 기간에 이용내역이 없어요'}</p>}
      {list.map((h, i) => (
        <div key={`${h.at.getTime()}${h.kind}`}>
          {(i === 0 || month(list[i - 1].at) !== month(h.at)) && <p className="month">{month(h.at)}</p>}
          <div className="trip">
            <div className="row sp sm sub"><span>{when(h.at)}</span><span>{h.kind === 'ride' ? '같이 타기' : '늦은 취소'} · 카드 ••12</span></div>
            <div className="row sp"><b>{h.from} → {h.to}</b><b className={h.kind === 'cancel' ? 'fee' : ''}>{won(h.fare)}</b></div>
            {h.kind === 'ride' && h.saved > 0 && <span className="sm save-t">택시보다 {won(h.saved)} 아낌</span>}
            {h.kind === 'cancel' && <span className="sm sub">호출 1분 뒤 취소 · 요금의 50%</span>}
          </div>
        </div>
      ))}
    </>
  )
}

const STAMPS = 3 // 이번 달 탄 횟수 (데모)
/** 혜택: 스탬프, 쿠폰 등록, 내 쿠폰, 밤 가게 혜택. 가게·광고는 시안용 예시 */
function Benefits({ notify }: { notify: (t: string, b: string) => void }) {
  const [code, setCode] = useState('')
  const [coupons, setCoupons] = useState([
    { won: '1,000원', title: '첫 이용 할인', note: '다음 호출에 자동 적용', until: '12.31까지', dday: 12 },
    { won: '무료 1회', title: '광화문 마켓 귀가', note: '광화문광장 출발 · 광고', until: '1.10까지', dday: 22, ad: true },
    { won: '2,000원', title: '친구 초대 보상', note: '초대한 친구가 처음 타면 둘 다', until: '받을 때마다', dday: null },
  ])
  const [err, setErr] = useState('')
  const add = () => {
    if (code.trim().toUpperCase() !== 'OWLY2026') { setErr('쿠폰 번호를 다시 확인해 주세요. (시연용 번호: OWLY2026)'); return }
    setCoupons((c) => [{ won: '50%', title: '연말 심야 할인', note: '1회 · 최대 2,000원', until: '12.31까지', dday: 12 }, ...c])
    setCode(''); setErr('')
    notify('쿠폰 등록 완료', '연말 심야 할인 50% 쿠폰이 들어왔어요')
  }
  return (
    <>
      <div className="stamp">
        <div className="row sp"><b>올빼미 스탬프</b><span className="sm">5번 타면 다음 1번 무료</span></div>
        <div className="row dots">{[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= STAMPS ? 'on' : ''}>{n <= STAMPS ? <Moon size={15} /> : n}</i>)}</div>
        <span className="sm">이번 달 {STAMPS}번 탔어요 · {5 - STAMPS}번 더 타면 1회 무료</span>
      </div>
      <div className="row code">
        <input value={code} onChange={(e) => { setCode(e.target.value); setErr('') }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) add() }} placeholder="쿠폰 번호 입력" />
        <button className="btn send" onClick={add} disabled={!code.trim()}>등록</button>
      </div>
      {err && <p className="sm err">{err}</p>}
      <p className="section">내 쿠폰 {coupons.length}장</p>
      {coupons.map((c) => (
        <div key={c.title} className={`ticket ${c.ad ? 'gold' : ''}`}>
          <div className="amt"><b>{c.won}</b>{c.dday !== null && <span>D-{c.dday}</span>}</div>
          <div className="grow"><b>{c.title}</b><p className="sm sub">{c.note}</p><p className="sm sub">{c.until}</p></div>
        </div>
      ))}
      <p className="section">내려서 쓰는 밤 가게 혜택 <span className="sm sub">· 시안용 예시</span></p>
      {[
        ['연남동 달빛야장', 'Owly 하차 화면을 보여 주면 음료 1,000원 할인', '02:00까지'],
        ['망원 24시 국밥', '같이 탄 날 새벽 식사 10% 할인', '24시간'],
        ['연희동 동네 편의점', '하차 지점 근처 · 따뜻한 음료 1+1', '오늘 밤'],
      ].map(([name, what, hours]) => (
        <div key={name} className="shop"><span className="ico circ s34"><Store size={17} /></span><div className="grow"><b>{name}</b><p className="sm sub">{what}</p></div><span className="sm sub">{hours}</span></div>
      ))}
      <div className="event"><Sparkles size={18} /><div className="grow"><b>12월 금·토 밤, 같이 탈수록 스탬프 2배</b><p className="sm">00시–04시 출발 · 자동 적립</p></div></div>
    </>
  )
}

const FAQ: [string, string | null][] = [
  ['요금은 어떻게 정해지나요?', '내 출발지에서 도착지까지 거리로 정해요. 4km까지 3,000원, 그 뒤로 1km마다 350원이에요. 같이 타느라 길이 돌아가도 요금은 오르지 않아요.'],
  ['같이 탄 사람이 불편하게 하면 어떻게 하나요?', '타고 가는 화면의 긴급 신고를 누르면 기사님과 Owly 상황실에 바로 알려요. 내린 뒤에는 이용내역에서 신고할 수 있고, 신고한 사람과는 다시 같은 차에 묶이지 않아요.'],
  ['물건을 두고 내렸어요', null],
  ['노쇼 처리가 억울해요', '차가 온 뒤 2분 안에 타지 않으면 노쇼예요. 차가 승차 지점이 아닌 곳에 섰거나 앱 오류였다면 1:1 상담으로 이의를 신청해 주세요. 운행 기록을 보고 하루 안에 답해요.'],
]

function Help({ history, notify }: { history: Past[]; notify: (t: string, b: string) => void }) {
  const [open, setOpen] = useState<number | null>(null)
  const [lost, setLost] = useState({ trip: 0, what: '', sent: false })
  const [chat, setChat] = useState<{ me: boolean; t: string }[] | null>(null)
  const [msg, setMsg] = useState('')
  const sendMsg = () => {
    if (!msg.trim()) return
    setChat((c) => [...(c ?? []), { me: true, t: msg.trim() }])
    setMsg('')
    setTimeout(() => setChat((c) => [...(c ?? []), { me: false, t: '확인해 볼게요. 이용내역의 날짜와 출발지를 알려 주시면 운행 기록을 바로 찾아 드릴게요.' }]), 1200)
  }
  return (
    <>
      {FAQ.map(([q, a], i) => (
        <div key={q} className="faq">
          <button className="hit" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
            <span className="grow">{q}</span><ChevronRight size={18} color="var(--sub)" style={{ transform: open === i ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }} />
          </button>
          <div className={`ans-wrap ${open === i ? 'open' : ''}`}><div>{a ? <p className="ans">{a}</p> : lost.sent ? (
            <p className="ans">기사님께 전달했어요. 찾으면 알림으로 알려 드리고, 다음 날 낮에 받을 곳을 정해요.</p>
          ) : (
            <div className="ans form">
              <label className="sm sub">어느 이동이었나요?</label>
              <select value={lost.trip} onChange={(e) => setLost({ ...lost, trip: Number(e.target.value) })}>
                {history.map((h, j) => <option key={j} value={j}>{when(h.at)} · {h.from} → {h.to}</option>)}
              </select>
              <label className="sm sub">무엇을 두고 내렸나요?</label>
              <textarea value={lost.what} onChange={(e) => setLost({ ...lost, what: e.target.value })} placeholder="예: 검은색 카드지갑, 뒷좌석 오른쪽" />
              <button className="btn" disabled={!lost.what.trim()} onClick={() => {
                setLost({ ...lost, sent: true })
                notify('분실물 접수', `${history[lost.trip]?.to ?? ''} 이동 · 기사님께 전달했어요`)
              }}>접수하기</button>
            </div>
          )}</div></div>
        </div>
      ))}
      {chat === null ? (
        <button className="btn" style={{ marginTop: 16 }} onClick={() => setChat([{ me: false, t: '안녕하세요, Owly 상담원이에요. 무엇을 도와드릴까요?' }])}><Headphones size={18} />1:1 상담 (24시간)</button>
      ) : (
        <div className="chat">
          {chat.map((c, i) => <p key={i} className={c.me ? 'me' : ''}>{c.t}</p>)}
          <div className="row" style={{ gap: 6 }}>
            <input value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) sendMsg() }} placeholder="메시지 입력" />
            <button className="btn send" onClick={sendMsg}>보내기</button>
          </div>
        </div>
      )}
    </>
  )
}

/** 아이폰 알림 배너. 4.5초 뒤 스스로 올라간다 */
function Noti({ title, body, onDone }: { title: string; body: string; onDone: () => void }) {
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    const t = setTimeout(() => done.current(), 4600)
    return () => clearTimeout(t)
  }, [])
  return (
    <div className="noti" role="status" onClick={() => done.current()}>
      <span className="app-icon s38"><img src="/img/olly-lantern.png" alt="" /></span>
      <div className="grow">
        <div className="row sp"><b>Owly</b><span className="when">지금</span></div>
        <b className="nt">{title}</b>
        <p>{body}</p>
      </div>
    </div>
  )
}

function CallScreen({ vehicle, onEnd }: { vehicle: { plate: string; driver: string } | null; onEnd: () => void }) {
  const [sec, setSec] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setSec((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [])
  return (
    <div className="call">
      <p className="sm" style={{ opacity: 0.7 }}>Owly 안심번호로 연결해요</p>
      <span className="avatar"><User size={46} /></span>
      <p className="name">{vehicle?.driver ?? '기사님'}</p>
      <p className="sm" style={{ opacity: 0.75 }}>{vehicle?.plate} · 노란색 승합차</p>
      <p className="state num">{sec < 2 ? '연결 중…' : mmss(sec - 2)}</p>
      <div className="keys">
        <span><MicOff size={24} />음소거</span><span><Grid3x3 size={24} />키패드</span><span><Volume2 size={24} />스피커</span>
      </div>
      <button className="end" aria-label="통화 끝내기" onClick={onEnd}><PhoneOff size={28} /></button>
      <p className="sm" style={{ opacity: 0.55 }}>서로의 전화번호는 보이지 않아요</p>
    </div>
  )
}

function NavScreen({ from, path, v, onClose }: { from: LatLng; path: LatLng[]; v: Extract<MyView, { tag: 'walking' }>; onClose: () => void }) {
  const features: Feature[] = [
    { id: 'walk', kind: 'walk', path },
    { id: 'spot', kind: 'spot', pos: v.spot.pos, label: '여기서 타요' },
    { id: 'me', kind: 'me', pos: from },
  ]
  return (
    <div className="navs">
      <MapView features={features} fit={[from, v.spot.pos]} fitKey="nav" padBottom={260} />
      <div className="top">
        <button className="ico circ float" aria-label="닫기" onClick={onClose}><ChevronLeft size={20} /></button>
        <span className="chip float"><Footprints size={16} />도보 {Math.max(1, Math.round(v.walkMin))}분 · {v.distM}m</span>
      </div>
      <div className="sheet">
        <p className="lead">{v.spot.name}까지 길 안내</p>
        <div className="steps">
          <p><i>1</i>큰길 쪽으로 {v.distM}m 걸어가세요</p>
          <p><i>2</i>{v.spot.name}에서 기다려요</p>
          <p><i>3</i>노란 승합차 {v.vehicle?.plate ?? ''} 번호를 확인하고 타요</p>
        </div>
        <button className="btn" onClick={onClose}>안내 닫기</button>
      </div>
    </div>
  )
}

function Splash({ stage }: { stage: 'logo' | 'ad' | 'fold' }) {
  // fold: 전체 광고가 홈 배너 자리로 줄어든다 (05 시안의 전환)
  const [box, setBox] = useState<CSSProperties>({ top: 0, left: 0, width: '100%', height: '100%' })
  useLayoutEffect(() => {
    if (stage !== 'fold') return
    const mini = document.querySelector('.mini')?.getBoundingClientRect()
    const app = document.querySelector('.app')?.getBoundingClientRect()
    requestAnimationFrame(() => setBox(mini && app
      ? { top: mini.top - app.top, left: mini.left - app.left, width: mini.width, height: mini.height, borderRadius: 14 }
      : { top: 0, left: 0, width: '100%', height: '100%', opacity: 0 }))
  }, [stage])
  return (
    <div className="boot" data-stage={stage}>
      {stage !== 'logo' && (
        <div className="evfull" style={box}>
          <div className="full">
            <img className="ev-art" src="/img/gm-poster.jpg" alt="" />
            <div className="ev-stack">
              <p className="ev-eye">2026 서울윈터페스티벌</p>
              <p className="ev-name">광화문 마켓</p>
              <p className="ev-date">12.11 – 1.10</p>
              <p className="ev-sub">2026.12.11(금) – 2027.01.10(일) · 광화문광장</p>
            </div>
            <p className="ev-note">시안용 예시 광고 · 실제 광고·제휴 아님</p>
          </div>
        </div>
      )}
      {stage !== 'fold' && (
        <div className="logo">
          <svg className="sky" viewBox="0 0 286 606" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <path d="M236 58 a26 26 0 1 0 22 40 a21 21 0 1 1 -22 -40z" fill="#FFF1D2" />
            <g fill="#FFF1D2"><circle cx="40" cy="92" r="1.8" opacity=".9" /><circle cx="92" cy="54" r="1.4" opacity=".7" /><circle cx="168" cy="40" r="1.6" opacity=".8" /><circle cx="30" cy="190" r="1.3" opacity=".6" /><circle cx="262" cy="160" r="1.5" opacity=".7" /><circle cx="120" cy="120" r="1.1" opacity=".5" /><circle cx="250" cy="250" r="1.2" opacity=".5" /></g>
          </svg>
          <svg className="street" viewBox="0 0 286 150" aria-hidden="true">
            <defs>
              <linearGradient id="st-trail" x1="1" x2="0"><stop offset="0" stopColor="#FF4D4D" stopOpacity=".9" /><stop offset="1" stopColor="#FF4D4D" stopOpacity="0" /></linearGradient>
              <linearGradient id="st-beam" x1="0" x2="1"><stop offset="0" stopColor="#FFF3C4" stopOpacity=".85" /><stop offset="1" stopColor="#FFF3C4" stopOpacity="0" /></linearGradient>
            </defs>
            <path className="bld" d="M0 96 V62 h18 v-16 h22 v26 h14 V40 h24 v32 h16 V56 h26 v40 z M118 96 V48 h20 v-12 h18 v36 h20 V58 h24 v38 z M200 96 V66 h16 V34 h26 v26 h16 v-14 h28 v50 z" />
            <g className="win"><rect x="24" y="52" width="4" height="5" /><rect x="62" y="48" width="4" height="5" /><rect x="66" y="62" width="4" height="5" /><rect x="102" y="64" width="4" height="5" /><rect x="142" y="44" width="4" height="5" /><rect x="146" y="58" width="4" height="5" /><rect x="184" y="66" width="4" height="5" /><rect x="224" y="42" width="4" height="5" /><rect x="228" y="56" width="4" height="5" /><rect x="266" y="54" width="4" height="5" /></g>
            <rect className="road" x="0" y="96" width="286" height="54" />
            <rect className="edge" x="0" y="96" width="286" height="2" />
            <path className="lane" d="M0 124 H286" strokeWidth="2" strokeDasharray="12 10" />
            <g className="zoom"><g transform="translate(0 127)">
              <rect x="-90" y="7" width="90" height="2.5" fill="url(#st-trail)" />
              <rect x="-60" y="11" width="60" height="1.2" fill="url(#st-trail)" opacity=".6" />
              <path d="M40 7 L96 1 L96 17 Z" fill="url(#st-beam)" />
              <path className="car" d="M0 14 V8 Q0 6 3 5 L10 4 L15 0 H28 L34 4 L38 5.5 Q40 6.5 40 9 V14 Z" />
              <path d="M16 1.6 H27 L31 4.4 H13.5 Z" fill="#FFE08A" />
              <rect x="0" y="7" width="2" height="3" fill="#FF4D4D" />
              <rect x="38" y="7.5" width="2.2" height="2.2" fill="#FFF6C8" />
              <circle cx="9" cy="14" r="3" fill="#000" /><circle cx="31" cy="14" r="3" fill="#000" />
            </g></g>
          </svg>
          <div className="olly"><span className="halo" /><img src="/img/olly-lantern.png" alt="택시 랜턴을 든 올리" width={480} height={465} /></div>
          <b className="disp">Owly</b>
          <small>막차 끊겨도, Owly</small>
        </div>
      )}
    </div>
  )
}
