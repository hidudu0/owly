// 지도. 카카오맵이 뜨면 카카오맵 위에, 안 뜨면(키·도메인 문제) 그린 지도 위에 같은 표시를 올린다.
import { useEffect, useRef, useState } from 'react'
import type { LatLng } from './core/index.ts'
import { loadKakaoMaps } from './kakao/index.ts'

export type Feature = { id: string } & (
  | { kind: 'me'; pos: LatLng }
  | { kind: 'car'; pos: LatLng; mine?: boolean; heading?: number } // heading: 북쪽 0°, 시계 방향
  | { kind: 'spot'; pos: LatLng; label: string }
  | { kind: 'dest'; pos: LatLng }
  | { kind: 'other'; pos: LatLng }
  | { kind: 'rider'; pos: LatLng } // 찾는 중에 새로 잡힌 같은 방향 승객
  | { kind: 'walk'; path: LatLng[] }
  | { kind: 'route'; path: LatLng[] }
  | { kind: 'radar'; pos: LatLng }
)

type Props = { features: Feature[]; fit: LatLng[]; fitKey: string; padBottom: number }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

// 노란 승합차 옆모습. 지붕 위 파란 등 = Owly
export const VAN_SVG =
  '<svg width="48" height="28" viewBox="0 0 48 28" aria-hidden="true">' +
  '<rect x="18" y="1" width="10" height="3.5" rx="1.2" fill="#1D5CF0"/>' +
  '<path d="M3 20.5V9.5Q3 4.5 8 4.5H32Q35 4.5 37 6.8L43 13Q45 14.2 45 17V20.5Q45 22.5 43 22.5H5Q3 22.5 3 20.5Z" fill="#FFC21A" stroke="#8A6400" stroke-width="1"/>' +
  '<path d="M8.5 7.5H15V12.5H7V9Q7 7.5 8.5 7.5Z" fill="#26324A"/><rect x="17" y="7.5" width="8.5" height="5" rx="1" fill="#26324A"/>' +
  '<path d="M27.5 7.5H31.5Q33.5 7.5 34.6 8.8L38 12.5H27.5Z" fill="#26324A"/>' +
  '<rect x="3.5" y="15.5" width="41" height="1.6" fill="#26324A" opacity=".85"/>' +
  '<rect x="42.4" y="14" width="2.4" height="2" rx="1" fill="#FFF6C8"/><rect x="3" y="11.5" width="1.6" height="3" fill="#E53935"/>' +
  '<circle cx="12" cy="22.5" r="3.8" fill="#1B1B1B"/><circle cx="12" cy="22.5" r="1.6" fill="#C9CCD3"/>' +
  '<circle cx="36" cy="22.5" r="3.8" fill="#1B1B1B"/><circle cx="36" cy="22.5" r="1.6" fill="#C9CCD3"/></svg>'

// 지도 위 노란 승합차 (위에서 본 모습, 앞이 위쪽). 도로 방향대로 돌린다
const TOP_VAN_SVG =
  '<svg class="van-top" width="22" height="38" viewBox="0 0 22 38" aria-hidden="true">' +
  '<rect x="1" y="1" width="20" height="36" rx="6" fill="#FFC21A" stroke="#8A6400"/>' +
  '<path d="M4 9Q11 6 18 9L17 14H5Z" fill="#26324A"/>' +
  '<rect x="4.5" y="16" width="13" height="13" rx="2" fill="#F2B000"/>' +
  '<rect x="8" y="20.5" width="6" height="3" rx="1" fill="#1D5CF0"/>' +
  '<path d="M5 31H17L17.5 35Q11 36.5 4.5 35Z" fill="#26324A"/>' +
  '<rect x="2.5" y="2" width="4" height="2" rx="1" fill="#FFF6C8"/><rect x="15.5" y="2" width="4" height="2" rx="1" fill="#FFF6C8"/></svg>'

function html(f: Feature): string {
  switch (f.kind) {
    case 'me':
      return '<div class="mk-me"><i></i></div>'
    case 'car':
      return `<div class="mk-car${f.mine ? ' mine' : ''}">${TOP_VAN_SVG}${f.mine ? '<span>내 차</span>' : ''}</div>`
    case 'spot':
      return `<div class="mk-spot"><span>${f.label}</span><i></i></div>`
    case 'dest':
      return '<div class="mk-dest"></div>'
    case 'other':
      return '<div class="mk-other"></div>'
    case 'rider':
      return '<div class="mk-rider"><i></i></div>'
    case 'radar':
      return '<div class="mk-radar"><i></i><i></i></div>'
    default:
      return ''
  }
}

export default function MapView({ features, fit, fitKey, padBottom }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [maps, setMaps] = useState<Any | null | undefined>(undefined) // undefined = 불러오는 중, null = 실패
  const map = useRef<Any>(null)
  // obj = 카카오 객체, el = 표시 DOM, shown/from/to/t0 = 부드럽게 옮기는 중인 위치, deg = 지금 돌린 각도
  const drawn = useRef(new Map<string, { sig: string; obj: Any; el?: HTMLElement; shown?: LatLng; from?: LatLng; to?: LatLng; t0?: number; deg?: number }>())

  // 차와 나는 틱(0.25초) 사이를 0.3초 동안 이어 그려 미끄러지듯 움직인다. 멀리 튀면 바로 옮긴다
  useEffect(() => {
    if (!maps) return
    let raf = 0
    const frame = () => {
      const now = performance.now()
      for (const d of drawn.current.values()) {
        if (!d.to || !d.from || d.t0 === undefined) continue
        const k = Math.min(1, (now - d.t0) / 300)
        const p = { lat: d.from.lat + (d.to.lat - d.from.lat) * k, lng: d.from.lng + (d.to.lng - d.from.lng) * k }
        d.obj.setPosition(new maps.LatLng(p.lat, p.lng))
        d.shown = p
        if (k === 1) d.from = d.to
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [maps])

  useEffect(() => {
    let alive = true
    const timer = setTimeout(() => alive && setMaps((m: Any) => (m === undefined ? null : m)), 4000)
    loadKakaoMaps().then((m) => alive && setMaps(m))
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [])

  // 카카오맵 만들기
  useEffect(() => {
    if (!maps || !box.current || map.current) return
    const c = fit[0] ?? { lat: 37.5566, lng: 126.9234 }
    map.current = new maps.Map(box.current, { center: new maps.LatLng(c.lat, c.lng), level: 4 })
  }, [maps, fit])

  // 표시 그리기. 같은 id는 지우지 않고 옮기기만 한다 (매 틱 새로 만들면 드래그 중 경로가 튀고 애니메이션이 처음부터 다시 돈다)
  useEffect(() => {
    const m = map.current
    if (!maps || !m) return
    const live = drawn.current
    const seen = new Set<string>()
    for (const f of features) {
      seen.add(f.id)
      const old = live.get(f.id)
      if (f.kind === 'walk' || f.kind === 'route') {
        const sig = f.path.map((p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`).join(';')
        if (old?.sig === sig) continue
        old?.obj.setMap(null)
        if (f.path.length < 2) { live.delete(f.id); continue }
        live.set(f.id, { sig, obj: new maps.Polyline({
          map: m,
          path: f.path.map((p) => new maps.LatLng(p.lat, p.lng)),
          strokeWeight: f.kind === 'route' ? 6 : 4,
          strokeColor: f.kind === 'route' ? '#1D5CF0' : '#121826',
          strokeOpacity: f.kind === 'route' ? 0.9 : 0.75,
          strokeStyle: f.kind === 'route' ? 'solid' : 'shortdot',
        }) })
        continue
      }
      const sig = html(f)
      const pos = new maps.LatLng(f.pos.lat, f.pos.lng)
      const moving = f.kind === 'car' || f.kind === 'me'
      let d = old
      if (old?.sig === sig) {
        if (!moving) old.obj.setPosition(pos)
      } else {
        old?.obj.setMap(null)
        const el = document.createElement('div')
        el.innerHTML = sig
        d = { sig, el, shown: f.pos, obj: new maps.CustomOverlay({
          map: m, position: pos, content: el,
          yAnchor: f.kind === 'spot' ? 1 : 0.5,
          zIndex: f.kind === 'me' ? 5 : f.kind === 'spot' || f.kind === 'rider' ? 4 : 3,
        }) }
        live.set(f.id, d)
      }
      if (moving && d) {
        const jump = !d.shown || Math.abs(d.shown.lat - f.pos.lat) + Math.abs(d.shown.lng - f.pos.lng) > 0.005
        Object.assign(d, jump ? { from: f.pos, to: f.pos, shown: f.pos, t0: performance.now() } : { from: d.shown, to: f.pos, t0: performance.now() })
      }
      if (f.kind === 'car' && f.heading !== undefined && d?.el) {
        // 359° → 1°를 한 바퀴 돌지 않게 가장 가까운 각도로
        const prev = d.deg ?? f.heading
        const deg = prev + ((((f.heading - prev) % 360) + 540) % 360) - 180
        d.deg = deg
        const svg = d.el.querySelector<SVGElement>('.van-top')
        if (svg) svg.style.transform = `rotate(${deg}deg)`
      }
    }
    for (const [id, d] of live) if (!seen.has(id)) { d.obj.setMap(null); live.delete(id) }
  }, [maps, features])

  // 단계가 바뀌면 보이는 범위 맞추기
  useEffect(() => {
    const m = map.current
    if (!maps || !m || fit.length === 0) return
    m.relayout()
    if (fit.length === 1) {
      m.setLevel(3)
      m.setCenter(new maps.LatLng(fit[0].lat, fit[0].lng))
    } else {
      const b = new maps.LatLngBounds()
      for (const p of fit) b.extend(new maps.LatLng(p.lat, p.lng))
      m.setBounds(b, 70, 40, padBottom + 30, 40)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maps, fitKey])

  return (
    <div className="map" style={{ bottom: 0 }}>
      <div ref={box} style={{ position: 'absolute', inset: 0, display: maps ? 'block' : 'none' }} />
      {maps === null && <DrawnMap features={features} fit={fit} padBottom={padBottom} />}
    </div>
  )
}

/** 카카오맵이 없을 때: 시안처럼 그린 지도 + 같은 표시. 위도·경도를 화면에 곧게 펼친다 */
function DrawnMap({ features, fit, padBottom }: { features: Feature[]; fit: LatLng[]; padBottom: number }) {
  const W = 430
  const H = 900
  const pts = fit.length ? fit : [{ lat: 37.5566, lng: 126.9234 }]
  const lat0 = Math.min(...pts.map((p) => p.lat))
  const lat1 = Math.max(...pts.map((p) => p.lat))
  const lng0 = Math.min(...pts.map((p) => p.lng))
  const lng1 = Math.max(...pts.map((p) => p.lng))
  const kx = Math.cos((((lat0 + lat1) / 2) * Math.PI) / 180)
  const span = Math.max((lat1 - lat0) / (H - padBottom - 160), ((lng1 - lng0) * kx) / (W - 100), 0.004 / 300)
  const cx = (lng0 + lng1) / 2
  const cy = (lat0 + lat1) / 2
  const midY = 100 + (H - padBottom - 100) / 2
  const xy = (p: LatLng) => [W / 2 + ((p.lng - cx) * kx) / span, midY - (p.lat - cy) / span] as const
  const line = (path: LatLng[]) => path.map((p) => xy(p).join(',')).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMin slice" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
      <rect width={W} height={H} fill="#F2F1EC" />
      {[60, 150, 240, 330].map((x) => <line key={`v${x}`} x1={x} y1={0} x2={x} y2={H} stroke="#fff" strokeWidth={10} />)}
      {[120, 260, 400, 540, 680, 820].map((y) => <line key={`h${y}`} x1={0} y1={y} x2={W} y2={y} stroke="#fff" strokeWidth={10} />)}
      <line x1={0} y1={330} x2={W} y2={330} stroke="#FFE7A3" strokeWidth={16} />
      <line x1={200} y1={0} x2={200} y2={H} stroke="#FFE7A3" strokeWidth={16} />
      <line x1={-40} y1={720} x2={W + 40} y2={60} stroke="#D3EACB" strokeWidth={14} />
      {features.map((f, i) => {
        if (f.kind === 'walk' || f.kind === 'route') {
          return f.kind === 'route'
            ? <polyline key={i} points={line(f.path)} fill="none" stroke="#1D5CF0" strokeWidth={6} strokeLinejoin="round" strokeLinecap="round" />
            : <polyline key={i} points={line(f.path)} fill="none" stroke="#121826" strokeWidth={4} strokeDasharray="1 8" strokeLinecap="round" opacity={0.75} />
        }
        const [x, y] = xy(f.pos)
        switch (f.kind) {
          case 'me':
            return <g key={i}><circle cx={x} cy={y} r={20} fill="#1D5CF0" opacity={0.15} /><circle cx={x} cy={y} r={8} fill="#1D5CF0" stroke="#fff" strokeWidth={3} /></g>
          case 'rider':
      return '<div class="mk-rider"><i></i></div>'
    case 'radar':
            return <g key={i}><circle cx={x} cy={y} r={70} fill="#1D5CF0" opacity={0.08} /><circle cx={x} cy={y} r={130} fill="none" stroke="#1D5CF0" opacity={0.35} /></g>
          case 'other':
            return <circle key={i} cx={x} cy={y} r={7} fill="#5A6272" />
          case 'rider':
            return <circle key={i} cx={x} cy={y} r={10} fill="#FF7A1A" stroke="#fff" strokeWidth={3} />
          case 'dest':
            return <circle key={i} cx={x} cy={y} r={8} fill="#fff" stroke="#1D5CF0" strokeWidth={4} />
          case 'car':
            return <g key={i} transform={`translate(${x - 15} ${y - 10})`}><rect width={30} height={20} rx={5} fill="#FFC21A" stroke="#8A6400" /><rect x={5} y={5} width={7} height={5} rx={1.5} fill="#26324A" /><rect x={18} y={5} width={7} height={5} rx={1.5} fill="#26324A" /></g>
          case 'spot':
            return (
              <g key={i}>
                <rect x={x - 40} y={y - 44} width={80} height={28} rx={14} fill="#1D5CF0" />
                <text x={x} y={y - 25} textAnchor="middle" fill="#fff" fontSize={13} fontWeight={700}>{f.label}</text>
                <circle cx={x} cy={y} r={7} fill="#1D5CF0" stroke="#fff" strokeWidth={3} />
              </g>
            )
        }
      })}
    </svg>
  )
}
