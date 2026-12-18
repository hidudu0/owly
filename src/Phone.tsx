// PC에서는 화면 가운데 아이폰을 그리고, 홈 화면의 Owly 아이콘을 눌러 앱을 연다.
// 아이폰 화면은 ?embed(화면만)를 iframe으로 띄워 늘 393×852로 그리고, 아이폰을 통째로 창 크기에 맞춰 줄이거나 키운다.
// 그래서 브라우저 확대·축소나 창 크기가 달라도 화면 속 배치가 같고, 창에서 차지하는 비율도 같다.
// iframe 안은 자기 좌표를 써서 배율이 지도 끌기·앱 여는 애니메이션의 계산을 흐트러뜨리지 않는다.
// 폰에서는 틀 없이 앱만 띄운다. feedback.html도 같은 ?embed 화면을 쓴다
// 치수는 iPhone 15·16 (393×852pt): 위 안전 영역 59, 상태 표시줄 54, 아래 34, 다이내믹 아일랜드 126×37 (위에서 11)
import { Search } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import App from './App.tsx'

const EMBED = new URLSearchParams(location.search).has('embed')
// 폰 = 손가락이 주 입력이고 화면이 작은 기기. 창 크기로 고르면 브라우저를 확대만 해도 폰 화면으로 바뀌어서 기기로 고른다
const PHONE = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600
// 아이폰(화면 393×852 + 테두리 12씩)과 아래 안내 문구가 창의 95%에 들어가는 배율. 여백도 비율이라 확대·축소해도 크기가 같다
const fit = () => 0.95 * Math.min(innerHeight / (852 + 24 + 46), innerWidth / (393 + 24 + 20))

export default function Phone() {
  if (EMBED) return <Device />
  if (PHONE || window.self !== window.top) return <App />
  return <Desk />
}

function Desk() {
  const [k, setK] = useState(fit)
  useEffect(() => {
    const on = () => setK(fit())
    addEventListener('resize', on)
    return () => removeEventListener('resize', on)
  }, [])
  return (
    <div className="desk">
      <div className="desk-body" style={{ transform: `translate(-50%, -50%) scale(${k})` }}>
        <div className="iphone">
          <span className="side s1" /><span className="side s2" /><span className="side s3" /><span className="side s4" />
          <iframe src="/?embed" title="Owly" />
        </div>
        <p className="desk-note">아이폰 속 <b>Owly</b>를 눌러 시작하세요 · 아래 막대를 누르면 홈 화면으로 · Made by <b>CRAVE</b></p>
      </div>
    </div>
  )
}

type State = 'home' | 'launch' | 'app' | 'closing'
const EASE = 'cubic-bezier(.3,.8,.2,1)'

function Device() {
  const [state, setState] = useState<State>('home')
  const [clock, setClock] = useState('1:05')
  const [zoom, setZoom] = useState<{ style: CSSProperties; cut: number; w: number } | null>(null)
  const screen = useRef<HTMLDivElement>(null)
  const icon = useRef<HTMLSpanElement>(null)

  // 실제 아이폰처럼 앱 화면이 아이콘 자리에서 커진다. 앱은 처음부터 떠 있어서 첫 화면(로고)이 그대로 커지고, 아이콘은 그 위에서 사라진다
  const open = () => {
    const s = screen.current!.getBoundingClientRect()
    const r = icon.current!.getBoundingClientRect()
    const k = r.width / s.width
    const cut = (s.height - s.width) / 2 // 화면 가운데 정사각형만 아이콘 크기로 보인다
    setZoom({
      cut, w: s.width,
      style: { transformOrigin: '0 0', transform: `translate(${r.left - s.left}px, ${r.top - s.top - cut * k}px) scale(${k})`, clipPath: `inset(${cut}px 0px round ${15 / k}px)` },
    })
    setState('launch')
    setTimeout(() => { setState('app'); setZoom(null) }, 480)
  }
  useLayoutEffect(() => {
    if (state !== 'launch') return
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setZoom((z) => z && {
      ...z, style: { transformOrigin: '0 0', transform: 'none', clipPath: 'inset(0px 0px round 55px)', transition: `transform .45s ${EASE}, clip-path .45s ${EASE}` },
    })))
    return () => cancelAnimationFrame(id)
  }, [state])
  const close = () => {
    if (state !== 'app') return
    setState('closing')
    setTimeout(() => { setState('home'); setClock('1:05') }, 320)
  }

  return (
    <div className="screen" ref={screen} style={{ '--st': '59px', '--sb': '34px' } as CSSProperties}>
      {(state === 'home' || state === 'launch') && (
        <div className="home-scr" data-screen={state === 'home' ? 'iphone-home' : undefined}>
          <div className="icons">
            <button className="app-btn" onClick={open} aria-label="Owly 열기">
              <span ref={icon} className="app-icon big"><img src="/img/olly-lantern.png" alt="" /></span>
              <span className="lbl">Owly</span>
            </button>
          </div>
          <div className="spot-search"><Search size={13} />검색</div>
        </div>
      )}
      {state !== 'home' && (
        <div className={`app-wrap ${state === 'closing' ? 'closing' : ''}`} style={zoom?.style}>
          <App onClock={setClock} />
          {zoom && <span className="app-icon launch-icon" style={{ top: zoom.cut, height: zoom.w }}><img src="/img/olly-lantern.png" alt="" /></span>}
        </div>
      )}
      <div className="status" aria-hidden="true">
        <span className="ear"><span className="time">{clock}</span></span>
        <span className="ear">
          <svg width="18" height="12" viewBox="0 0 18 12"><rect x="0" y="7.5" width="3.2" height="4.5" rx="1" /><rect x="4.7" y="5.2" width="3.2" height="6.8" rx="1" /><rect x="9.4" y="2.8" width="3.2" height="9.2" rx="1" /><rect x="14.1" y="0" width="3.2" height="12" rx="1" /></svg>
          <svg width="16" height="12" viewBox="0 0 15.3 11.2"><path stroke="currentColor" strokeWidth=".7" strokeLinejoin="round" d="M7.65 10.60L5.28 8.31A3.3 3.3 0 0 1 10.02 8.31ZM2.54 5.67A7.1 7.1 0 0 1 12.76 5.67L11.25 7.13A5 5 0 0 0 4.05 7.13ZM0.02 3.24A10.6 10.6 0 0 1 15.28 3.24L13.98 4.49A8.8 8.8 0 0 0 1.32 4.49Z" /></svg>
          <svg width="27" height="13" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23.5" height="12" rx="3.8" fill="none" stroke="currentColor" opacity=".35" /><rect x="2" y="2" width="16.5" height="9" rx="2.2" /><path d="M25.4 4.4v4.2c.9-.4 1.4-1.2 1.4-2.1s-.5-1.7-1.4-2.1Z" opacity=".4" /></svg>
        </span>
      </div>
      <span className="island" />
      <button className="homebar" aria-label="홈 화면으로" onClick={close} />
    </div>
  )
}
