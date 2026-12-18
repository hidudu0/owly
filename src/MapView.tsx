// 지도. 카카오맵이 뜨면 카카오맵 위에, 안 뜨면(키·도메인 문제) 그린 지도 위에 같은 표시를 올린다.
import { useEffect, useRef, useState } from 'react'
import type { LatLng } from './core/index.ts'
import { loadKakaoMaps } from './kakao/index.ts'

export type Feature =
  | { kind: 'me'; pos: LatLng }
  | { kind: 'car'; pos: LatLng; mine?: boolean }
  | { kind: 'spot'; pos: LatLng; label: string }
  | { kind: 'dest'; pos: LatLng }
  | { kind: 'other'; pos: LatLng }
  | { kind: 'walk'; path: LatLng[] }
  | { kind: 'route'; path: LatLng[] }
  | { kind: 'radar'; pos: LatLng }

type Props = { features: Feature[]; fit: LatLng[]; fitKey: string; padBottom: number }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

const CAR_SVG =
  '<svg width="30" height="20" viewBox="0 0 30 20"><rect x="1" y="1" width="28" height="18" rx="5" fill="#121826"/><rect x="5" y="5" width="7" height="5" rx="1.5" fill="#fff"/><rect x="18" y="5" width="7" height="5" rx="1.5" fill="#fff"/></svg>'

function html(f: Feature): string {
  switch (f.kind) {
    case 'me':
      return '<div class="mk-me"><i></i></div>'
    case 'car':
      return `<div class="mk-car${f.mine ? ' mine' : ''}">${CAR_SVG}</div>`
    case 'spot':
      return `<div class="mk-spot"><span>${f.label}</span><i></i></div>`
    case 'dest':
      return '<div class="mk-dest"></div>'
    case 'other':
      return '<div class="mk-other"></div>'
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
  const drawn = useRef<Any[]>([])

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

  // 표시 다시 그리기
  useEffect(() => {
    const m = map.current
    if (!maps || !m) return
    for (const d of drawn.current) d.setMap(null)
    drawn.current = []
    for (const f of features) {
      if (f.kind === 'walk' || f.kind === 'route') {
        if (f.path.length < 2) continue
        drawn.current.push(
          new maps.Polyline({
            map: m,
            path: f.path.map((p) => new maps.LatLng(p.lat, p.lng)),
            strokeWeight: f.kind === 'route' ? 6 : 4,
            strokeColor: f.kind === 'route' ? '#1D5CF0' : '#121826',
            strokeOpacity: f.kind === 'route' ? 0.9 : 0.75,
            strokeStyle: f.kind === 'route' ? 'solid' : 'shortdot',
          }),
        )
        continue
      }
      drawn.current.push(
        new maps.CustomOverlay({
          map: m,
          position: new maps.LatLng(f.pos.lat, f.pos.lng),
          content: html(f),
          yAnchor: f.kind === 'spot' ? 1 : 0.5,
          zIndex: f.kind === 'me' ? 5 : f.kind === 'spot' ? 4 : 3,
        }),
      )
    }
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
          case 'radar':
            return <g key={i}><circle cx={x} cy={y} r={70} fill="#1D5CF0" opacity={0.08} /><circle cx={x} cy={y} r={130} fill="none" stroke="#1D5CF0" opacity={0.35} /></g>
          case 'other':
            return <circle key={i} cx={x} cy={y} r={7} fill="#5A6272" />
          case 'dest':
            return <circle key={i} cx={x} cy={y} r={8} fill="#fff" stroke="#1D5CF0" strokeWidth={4} />
          case 'car':
            return <g key={i} transform={`translate(${x - 15} ${y - 10})`}><rect width={30} height={20} rx={5} fill="#121826" /><rect x={5} y={5} width={7} height={5} rx={1.5} fill="#fff" /><rect x={18} y={5} width={7} height={5} rx={1.5} fill="#fff" /></g>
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
