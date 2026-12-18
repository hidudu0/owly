// Owly 승객 앱. 05_UI_시안 A(지도 중심)를 옮겼다. 화면은 myView(world) 하나만 보고 그린다.
import {
  BusFront, ChevronLeft, CircleCheck, CircleDot, Footprints, Gift, House, MapPin, Menu, Moon, Navigation, Phone, Receipt,
  Search, Share2, Siren, Star, User, Users, X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createWorld, myView, reduce, vehiclePins } from './core/index.ts'
import type { Action, LatLng, Min, MyView, Place, SafetyTag, World } from './core/index.ts'
import destinations from './data/destinations.hongdae.json'
import hotspots from './data/hotspots.json'
import spots from './data/spots.hongdae.json'
import { getRoute, searchPlaces } from './kakao/index.ts'
import MapView, { type Feature } from './MapView.tsx'
import type { DestinationPool, Spot } from './core/index.ts'

const HOT = hotspots[0]
const ORIGIN: LatLng = HOT.center // 데모의 "현재 위치" = 홍대입구역 앞 (서교동)
const ORIGIN_NAME = '서교동'
const START: Min = 65 // 01:05
const SPEED = 20 // 1초 = 20초 (7분 모으기 = 21초)
const TICK_MS = 250
const PRESETS: Place[] = [
  { name: '집 · 연희동', pos: { lat: 37.5683, lng: 126.9312 } },
  { name: '망원동', pos: { lat: 37.5556, lng: 126.9015 } },
  { name: '상암동', pos: { lat: 37.5794, lng: 126.8895 } },
  { name: '응암동', pos: { lat: 37.5986, lng: 126.9156 } },
  { name: '아현동', pos: { lat: 37.5547, lng: 126.9566 } },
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
const short = (name: string) => name.replace(/^집 · /, '')

function newWorld(dest: Place): World {
  let w = createWorld({
    seed: Date.now() % 100000, startAt: START - 10, hotspot: HOT, spots: spots as Spot[],
    destinations: destinations as DestinationPool, companions: 3,
  })
  w = reduce(w, { type: 'tick', dtMin: 10 }) // 차와 다른 승객이 움직이는 밤으로 시작
  return reduce(w, { type: 'search', origin: ORIGIN, dest })
}

type Boot = 'logo' | 'ad' | 'home' | 'closed'

export default function App() {
  const [boot, setBoot] = useState<Boot>('logo')
  const [dest, setDest] = useState<Place>(PRESETS[0])
  const destRef = useRef(dest)
  const [w, setW] = useState<World>(() => newWorld(PRESETS[0]))
  const [picking, setPicking] = useState(false)
  const [route, setRoute] = useState<{ trip: string; path: LatLng[] } | null>(null)
  const [stars, setStars] = useState(0)

  // 첫 화면 3초 → 광고 2초 → 홈 (배너로 내려앉음)
  useEffect(() => {
    const a = setTimeout(() => setBoot('ad'), 3000)
    const b = setTimeout(() => setBoot((s) => (s === 'ad' ? 'home' : s)), 5000)
    return () => [a, b].forEach(clearTimeout)
  }, [])

  // 시계. 홈(요금 비교)에 있는 동안은 견적을 계속 새로 낸다
  useEffect(() => {
    const id = setInterval(() => {
      setW((cur) => {
        let n = reduce(cur, { type: 'tick', dtMin: (SPEED * TICK_MS) / 60000 })
        if (n.sim.me.tag === 'quote') n = reduce(n, { type: 'search', origin: ORIGIN, dest: destRef.current })
        return n
      })
    }, TICK_MS)
    return () => clearInterval(id)
  }, [])

  const send = (...actions: Action[]) => setW((cur) => actions.reduce(reduce, cur))
  const home = () => send({ type: 'reset' }, { type: 'search', origin: ORIGIN, dest: destRef.current })
  const pick = (p: Place) => {
    destRef.current = p
    setDest(p)
    setPicking(false)
    send({ type: 'search', origin: ORIGIN, dest: p })
  }

  const v = myView(w)
  const me = w.sim.me.tag === 'rider' ? w.riders[w.sim.me.riderId] : undefined
  const trip = me && 'tripId' in me.status ? w.trips[me.status.tripId] : undefined
  const cars = vehiclePins(w)

  // 타고 가는 길: 카카오 길찾기(배포 환경) 또는 직선
  useEffect(() => {
    if (v.tag !== 'onboard' || !trip || route?.trip === trip.id) return
    const pts = [trip.spot.pos, ...trip.dropOrder.map((id) => w.riders[id].request.dest.pos)]
    setRoute({ trip: trip.id, path: pts })
    getRoute(pts).then((r) => setRoute({ trip: trip.id, path: r.path }))
  }, [v.tag, trip, route, w.riders])

  const { features, fit, fitKey } = useMemo(() => mapFor(v, w, trip, route?.trip === trip?.id ? route?.path : undefined, cars, dest),
    [v, w, trip, route, cars, dest])

  const showTabs = v.tag === 'quote' || v.tag === 'idle' || v.tag === 'noService'
  return (
    <div className={`app ${showTabs ? 'with-tabs' : ''}`}>
      <MapView features={features} fit={fit} fitKey={fitKey} padBottom={SHEET_H[v.tag] ?? 320} />
      <Top v={v} cars={cars.length} onBack={() => send({ type: 'cancel' })} />
      <div className="sheet">
        {showTabs && boot === 'home' && (
          <div className="mini" role="note">
            <span className="thumb" />
            <span className="grow"><b><span className="mn">광화문 마켓</span> · 1.10까지</b><small>12.31은 00:30까지 · 광고</small></span>
            <button className="x" type="button" onClick={() => setBoot('closed')} aria-label="배너 닫기">그만 보기<X size={15} /></button>
          </div>
        )}
        <Sheet v={v} w={w} dest={dest} onPick={() => setPicking(true)} send={send} home={home} stars={stars} setStars={setStars} />
      </div>
      {showTabs && (
        <nav className="tabs" aria-label="아래 메뉴">
          <span className="on"><House size={20} />홈</span><span><Receipt size={20} />이용내역</span><span><Gift size={20} />혜택</span><span><User size={20} />내 정보</span>
        </nav>
      )}
      {picking && <DestPicker onPick={pick} onClose={() => setPicking(false)} />}
      {(boot === 'logo' || boot === 'ad') && <Splash stage={boot} onSkip={() => setBoot('home')} />}
    </div>
  )
}

const SHEET_H: Partial<Record<MyView['tag'], number>> = { quote: 400, searching: 300, walking: 330, boarding: 330, onboard: 300, arrived: 420 }

function mapFor(v: MyView, w: World, trip: World['trips'][string] | undefined, routePath: LatLng[] | undefined, cars: ReturnType<typeof vehiclePins>, dest: Place) {
  const f: Feature[] = []
  const myCar = cars.find((c) => c.id === trip?.vehicleId)
  // 핫플에 서 있는 빈 차는 한 점에 겹치지 않게 조금씩 벌려 그린다
  const carsAll = () => cars.forEach((c, i) => {
    const parked = !c.busy && Math.abs(c.pos.lat - HOT.center.lat) + Math.abs(c.pos.lng - HOT.center.lng) < 1e-6
    const pos = parked ? { lat: c.pos.lat + 0.0012 * Math.cos(i * 2.1 + 0.6), lng: c.pos.lng + 0.0016 * Math.sin(i * 2.1 + 0.6) } : c.pos
    f.push({ kind: 'car', pos, mine: c.id === trip?.vehicleId })
  })
  switch (v.tag) {
    case 'searching': {
      f.push({ kind: 'radar', pos: ORIGIN })
      for (const id of trip?.riderIds ?? []) {
        const r = w.riders[id]
        if (!r.isMe) f.push({ kind: 'other', pos: r.request.origin })
      }
      f.push({ kind: 'me', pos: ORIGIN })
      return { features: f, fit: [ORIGIN], fitKey: 'search' }
    }
    case 'walking':
    case 'boarding': {
      f.push({ kind: 'walk', path: [ORIGIN, v.spot.pos] })
      if (myCar) f.push({ kind: 'car', pos: myCar.pos, mine: true })
      f.push({ kind: 'spot', pos: v.spot.pos, label: '여기서 타요' })
      f.push({ kind: 'me', pos: ORIGIN })
      return { features: f, fit: [ORIGIN, v.spot.pos], fitKey: `walk-${v.spot.id}` }
    }
    case 'onboard': {
      const path = routePath ?? [trip!.spot.pos, ...trip!.dropOrder.map((id) => w.riders[id].request.dest.pos)]
      f.push({ kind: 'route', path })
      for (const id of trip?.dropOrder ?? []) {
        const r = w.riders[id]
        f.push(r.isMe ? { kind: 'dest', pos: r.request.dest.pos } : { kind: 'other', pos: r.request.dest.pos })
      }
      if (myCar) f.push({ kind: 'car', pos: myCar.pos, mine: true })
      return { features: f, fit: path, fitKey: `ride-${trip?.id}-${path.length}` }
    }
    case 'arrived':
      f.push({ kind: 'me', pos: dest.pos })
      return { features: f, fit: [dest.pos], fitKey: 'arrived' }
    default:
      carsAll()
      f.push({ kind: 'me', pos: ORIGIN })
      return { features: f, fit: [ORIGIN], fitKey: 'home' }
  }
}

function Top({ v, cars, onBack }: { v: MyView; cars: number; onBack: () => void }) {
  const chip = (icon: React.ReactNode, text: string) => <span className="chip float">{icon}{text}</span>
  switch (v.tag) {
    case 'searching':
      return <div className="top"><button className="ico circ float" aria-label="호출 취소" onClick={onBack}><ChevronLeft size={20} /></button></div>
    case 'walking':
      return <div className="top">{chip(<Footprints size={16} />, `도보 ${Math.max(1, Math.round(v.walkMin))}분`)}</div>
    case 'boarding':
      return <div className="top">{chip(<BusFront size={16} />, '차가 도착했어요')}</div>
    case 'onboard':
      return <div className="top">{chip(<Users size={16} />, `지금 ${v.riders}명 탑승`)}</div>
    case 'arrived':
      return null
    default:
      return <div className="top"><button className="ico circ float" aria-label="메뉴"><Menu size={20} /></button>{chip(<Moon size={16} />, `홍대 ${cars}대 운행 중`)}</div>
  }
}

type SheetProps = {
  v: MyView; w: World; dest: Place; onPick: () => void; send: (...a: Action[]) => void; home: () => void
  stars: number; setStars: (n: number) => void
}

function Sheet({ v, w, dest, onPick, send, home, stars, setStars }: SheetProps) {
  switch (v.tag) {
    case 'idle':
    case 'quote':
    case 'noService':
      return (
        <>
          <div className="where">
            <div className="row sm"><CircleDot size={18} color="var(--ac)" /><span className="sub">현재 위치</span><b className="end">{ORIGIN_NAME}</b></div>
            <div className="hr tight" />
            <button className="row sm plain" onClick={onPick}><House size={18} /><span className="sub">도착</span><b className="end">{dest.name}</b></button>
          </div>
          {v.tag === 'quote' ? (
            <>
              <div className="fares">
                <div className="fare on"><b className="sm ac">같이 타기</b><div className="sm sub">{v.km.toFixed(1)}km · 약 {Math.round(v.totalMin)}분</div><b>{won(v.fare)}</b></div>
                <div className="fare"><b className="sm">심야버스</b><div className="sm sub">집 근처 X</div><b>{won(v.bus.fare)}</b></div>
                <div className="fare"><b className="sm">택시</b><div className="sm sub">약 {Math.max(1, Math.round(v.taxi.min))}분</div><b>{won(v.taxi.fare)}</b></div>
              </div>
              <p className="sm sub note">거리요금 · 4km까지 3,000원, 이후 1km마다 350원</p>
              <button className="btn" onClick={() => send({ type: 'reserve' })}>같이 탈 사람 찾기</button>
            </>
          ) : v.tag === 'noService' ? (
            <>
              <p className="msg">근처 250m 안에 승차 지점이 없어요</p>
              <button className="btn" onClick={home}>다시 찾기</button>
            </>
          ) : (
            <button className="btn" onClick={onPick} style={{ marginTop: 12 }}>어디로 가세요?</button>
          )}
        </>
      )
    case 'searching': {
      const pct = Math.min(100, (v.elapsedSec / v.maxSec) * 100)
      const slots = Math.max(v.needed - 1, v.found)
      return (
        <>
          <p className="title">{short(v.dest.name)} 방향으로 가는<br />사람을 찾고 있어요</p>
          <div className="row sp sm" style={{ margin: '14px 0 6px' }}><span className="sub">찾는 시간</span><b className="num">{mmss(v.elapsedSec)} / 최대 {mmss(v.maxSec)}</b></div>
          <div className="bar"><i style={{ width: `${pct}%` }} /></div>
          <div className="row" style={{ margin: '14px 0', gap: 6 }}>
            {Array.from({ length: slots }, (_, i) => i < v.found
              ? <span key={i} className="ico circ s34"><User size={18} /></span>
              : <span key={i} className="ico circ s34 empty" />)}
            <span className="sm" style={{ marginLeft: 6 }}>같은 방향 <b>{v.found}명</b> 찾음</span>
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
          <p className="sm ac b">{walking ? '승차 지점까지 걸어가세요' : `${mmss(v.secondsLeft)} 뒤에 출발해요`}</p>
          <p className="title" style={{ marginTop: 2 }}>{v.spot.name}</p>
          <p className="sm sub">{walking ? `${v.distM}m · ` : ''}{tags || '큰길 쪽 승차 지점'}</p>
          <div className="hr" />
          <div className="row">
            <span className="ico"><BusFront size={20} /></span>
            {v.vehicle ? (
              <div className="grow"><b>{v.vehicle.plate}</b><div className="sm sub">흰색 승합차 · {v.vehicle.driver}</div></div>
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
              <button className="btn ghost" style={{ flex: 1 }}><Phone size={18} />전화</button>
              <a className="btn" style={{ flex: 2 }} target="_blank" rel="noreferrer" href={`https://map.kakao.com/link/to/${encodeURIComponent(v.spot.name)},${v.spot.pos.lat},${v.spot.pos.lng}`}><Navigation size={18} />길 안내</a>
            </div>
          ) : (
            <button className="btn" onClick={() => send({ type: 'board' })}>탔어요</button>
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
                {s.kind === 'board' ? <CircleCheck size={18} color="var(--sub)" /> : s.me ? <MapPin size={18} color="var(--ac)" /> : s.done ? <CircleCheck size={18} color="var(--sub)" /> : <CircleDot size={18} color="var(--sub)" />}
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
          <p className="sm sub">혼자 택시였다면 {won(r.soloTaxiFare)}{saved > 0 ? ` · ${won(saved)} 아꼈어요` : ''}</p>
          <div className="paybox">
            <div className="row sp"><span className="sm">결제 금액</span><b style={{ fontSize: 18 }}>{won(r.fare)}</b></div>
            <div className="row sp sm sub" style={{ marginTop: 4 }}><span>거리 {r.km.toFixed(1)}km</span><span>{r.distanceFare > 0 ? `기본 ${won(r.baseFare)} + 거리 ${won(r.distanceFare)}` : '기본요금 (4km까지)'}</span></div>
            <div className="row sp sm sub" style={{ marginTop: 4 }}><span>홍대 {clock(r.boardAt)} → {short(dest.name)} {clock(r.dropAt)}</span><span>카드 ••12</span></div>
            <div className="row sp sm sub" style={{ marginTop: 4 }}><span>서울시 지원</span><span>{r.subsidy > 0 ? won(r.subsidy) : '없음'}</span></div>
          </div>
          <p className="sm" style={{ marginBottom: 8 }}>이번 이동은 어땠나요?</p>
          <div className="row stars">
            {[1, 2, 3, 4, 5].map((n) => <button key={n} className="plain" aria-label={`${n}점`} onClick={() => setStars(n)}><Star size={22} fill={n <= stars ? '#F5B400' : 'none'} color={n <= stars ? '#F5B400' : 'var(--line)'} /></button>)}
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
  void w
}

function DestPicker({ onPick, onClose }: { onPick: (p: Place) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Place[]>([])
  useEffect(() => {
    const t = setTimeout(() => { searchPlaces(q).then(setHits) }, 250)
    return () => clearTimeout(t)
  }, [q])
  const list = q.trim() ? hits : PRESETS
  return (
    <div className="picker">
      <div className="row" style={{ gap: 6 }}>
        <button className="ico circ plain" aria-label="닫기" onClick={onClose}><ChevronLeft size={22} /></button>
        <label className="search grow"><Search size={18} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="어디로 가세요?" /></label>
      </div>
      <p className="sm sub" style={{ margin: '16px 4px 6px' }}>{q.trim() ? '검색 결과 (서울 안)' : '자주 가는 곳'}</p>
      {list.map((p) => (
        <button key={`${p.name}${p.pos.lat}`} className="hit" onClick={() => onPick(p)}><MapPin size={18} color="var(--sub)" /><span className="grow">{p.name}</span></button>
      ))}
      {q.trim() && hits.length === 0 && <p className="sm sub" style={{ margin: '8px 4px' }}>결과가 없어요. 카카오맵이 안 뜨는 환경이면 아래 자주 가는 곳을 써 주세요.</p>}
    </div>
  )
}

function Splash({ stage, onSkip }: { stage: 'logo' | 'ad'; onSkip: () => void }) {
  return (
    <div className="boot" data-stage={stage}>
      {stage === 'ad' && (
        <div className="adfull">
          <img className="ad-art" src="/img/ad-gwanghwamun.jpg" alt="" />
          <button className="skip" onClick={onSkip}>광고 · 건너뛰기</button>
          <div className="ad-stack">
            <p className="ad-eye">2026 서울윈터페스티벌</p>
            <p className="ad-name">광화문 마켓</p>
            <p className="ad-date">12.11 – 1.10</p>
            <p className="ad-sub">2026.12.11(금) – 2027.01.10(일) · 광화문광장</p>
          </div>
          <p className="ad-note">시안용 예시 광고 · 실제 광고·제휴 아님</p>
        </div>
      )}
      {stage === 'logo' && (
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
