// PC에서는 화면 가운데 아이폰을 그리고, 홈 화면의 Owly 아이콘을 눌러 앱을 연다.
// 폰(좁은 화면)에서는 틀 없이 앱만 띄운다. ?embed = 피드백 모드용: 아이폰 화면만 (몸체는 feedback.html이 그린다)
import { Search } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import App from './App.tsx'

const EMBED = new URLSearchParams(location.search).has('embed')
const WIDE = '(min-width: 640px) and (min-height: 600px)'
const sizeFor = () => {
  const h = Math.min(844, Math.max(620, window.innerHeight - 90))
  return { h, w: Math.round((h * 390) / 844) }
}

export default function Phone() {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches)
  useEffect(() => {
    const m = matchMedia(WIDE)
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  if (EMBED) return <Device embed />
  if (!wide || window.self !== window.top) return <App />
  return <Device />
}

type State = 'home' | 'launch' | 'app' | 'closing'

function Device({ embed = false }: { embed?: boolean }) {
  const [size, setSize] = useState(sizeFor)
  const [state, setState] = useState<State>('home')
  const [clock, setClock] = useState('1:05')
  const [from, setFrom] = useState<CSSProperties | null>(null)
  const [grow, setGrow] = useState(false)
  const screen = useRef<HTMLDivElement>(null)
  const icon = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const on = () => setSize(sizeFor())
    addEventListener('resize', on)
    return () => removeEventListener('resize', on)
  }, [])

  // 아이콘 자리에서 화면 전체로 커지며 열린다 (0.42초). 다 커지면 앱이 첫 화면(로고)부터 돈다
  const open = () => {
    const s = screen.current!.getBoundingClientRect()
    const r = icon.current!.getBoundingClientRect()
    setFrom({ top: r.top - s.top, left: r.left - s.left, width: r.width, height: r.height })
    setGrow(false)
    setState('launch')
    setTimeout(() => setState('app'), 440)
  }
  useLayoutEffect(() => {
    if (state !== 'launch') return
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setGrow(true)))
    return () => cancelAnimationFrame(id)
  }, [state])
  const close = () => {
    if (state !== 'app') return
    setState('closing')
    setTimeout(() => { setState('home'); setClock('1:05') }, 320)
  }

  const shown = (
    <div className={`screen ${embed ? 'embed' : ''}`} ref={screen} style={{ '--st': '50px', '--sb': '22px' } as CSSProperties}>
      {(state === 'home' || state === 'launch') && (
        <div className="home-scr" data-screen="iphone-home">
          <div className="icons">
            <button className="app-btn" onClick={open} aria-label="Owly 열기" style={state === 'launch' ? { visibility: 'hidden' } : undefined}>
              <span ref={icon} className="app-icon big"><img src="/img/olly-lantern.png" alt="" /></span>
              <span className="lbl">Owly</span>
            </button>
          </div>
          <div className="spot-search"><Search size={13} />검색</div>
        </div>
      )}
      {(state === 'app' || state === 'closing') && (
        <div className={`app-wrap ${state === 'closing' ? 'closing' : ''}`}><App onClock={setClock} /></div>
      )}
      {state === 'launch' && from && (
        <div className={`launch ${grow ? 'grow' : ''}`} style={grow ? undefined : from}><img src="/img/olly-lantern.png" alt="" /></div>
      )}
      <div className="status" aria-hidden="true">
        <span className="time">{clock}</span>
        <span className="sicons">
          <svg width="18" height="12" viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1" /><rect x="5" y="5.5" width="3" height="6.5" rx="1" /><rect x="10" y="3" width="3" height="9" rx="1" /><rect x="15" y="0" width="3" height="12" rx="1" /></svg>
          <svg width="16" height="12" viewBox="0 0 16 12"><path d="M8 2.2c2.4 0 4.6.9 6.2 2.5l1.2-1.2A10.4 10.4 0 0 0 8 .5 10.4 10.4 0 0 0 .6 3.5l1.2 1.2A8.7 8.7 0 0 1 8 2.2Zm0 3.4c1.5 0 2.8.6 3.8 1.5L13 5.9A7 7 0 0 0 8 3.9a7 7 0 0 0-5 2l1.2 1.2c1-.9 2.3-1.5 3.8-1.5Zm0 3.4c.6 0 1.1.2 1.5.6L8 11.1 6.5 9.6c.4-.4.9-.6 1.5-.6Z" /></svg>
          <svg width="27" height="13" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23" height="12" rx="3.5" fill="none" stroke="currentColor" opacity=".4" /><rect x="2" y="2" width="17" height="9" rx="2" /><path d="M25 4.5v4c.8-.3 1.3-1.1 1.3-2s-.5-1.7-1.3-2Z" opacity=".5" /></svg>
        </span>
      </div>
      <span className="island" />
      <button className="homebar" aria-label="홈 화면으로" onClick={close} />
    </div>
  )
  if (embed) return shown
  return (
    <div className="desk">
      <div className="iphone" style={{ width: size.w + 24, height: size.h + 24 }}>
        <span className="side s1" /><span className="side s2" /><span className="side s3" /><span className="side s4" />
        {shown}
      </div>
      <p className="desk-note">아이폰 속 <b>Owly</b>를 눌러 시작하세요 · 아래 막대를 누르면 홈 화면으로 · Made by <b>CRAVE</b></p>
    </div>
  )
}
