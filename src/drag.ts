// 마우스로 끌어도 아이폰에서 손가락으로 끄는 것처럼: 화면이 손을 따라오고, 놓으면 관성으로 미끄러지고,
// 끝에서 더 끌면 고무줄처럼 천천히 늘어났다가 튕겨 돌아온다. 터치 기기는 원래 이렇게 돌아서 마우스만 다룬다.
const SKIP = 'input, textarea, select, .map'
const DECEL = 0.998 // iOS 기본 감속 (1ms마다 속도 × 0.998)

const scrollerOf = (el: Element | null): HTMLElement | null => {
  for (let e = el as HTMLElement | null; e && e !== document.body; e = e.parentElement) {
    const o = getComputedStyle(e).overflowY
    if (o === 'auto' || o === 'scroll') return e
  }
  return null
}
// 끝을 넘어 x px 끌었을 때 실제로 늘어나는 양 (iOS 고무줄 공식)
const rubber = (x: number, h: number) => (1 - 1 / ((Math.abs(x) * 0.55) / h + 1)) * h * Math.sign(x)

function pull(el: HTMLElement, y: number, ms = 0) {
  for (const c of el.children as HTMLCollectionOf<HTMLElement>) {
    c.style.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.9,.3,1)` : ''
    c.style.transform = y ? `translateY(${y}px)` : ''
  }
}

export function installDrag(root: Document = document) {
  let raf = 0
  root.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    const t = e.target as Element
    if (t.closest(SKIP)) return
    const el = scrollerOf(t)
    if (!el) return
    cancelAnimationFrame(raf)
    const x0 = e.clientX, y0 = e.clientY, top0 = el.scrollTop
    let on = false, over = 0
    const trail: { y: number; t: number }[] = []
    const move = (m: PointerEvent) => {
      const dy = m.clientY - y0
      if (!on && Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(m.clientX - x0)) on = true
      if (!on) return
      const max = el.scrollHeight - el.clientHeight
      const want = top0 - dy
      over = want < 0 ? -rubber(want, el.clientHeight) : want > max ? -rubber(want - max, el.clientHeight) : 0
      el.scrollTop = Math.max(0, Math.min(max, want))
      pull(el, over)
      trail.push({ y: m.clientY, t: m.timeStamp })
      while (trail.length > 2 && m.timeStamp - trail[0].t > 100) trail.shift()
    }
    const up = (u: PointerEvent) => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      if (!on) return
      // 끈 다음 버튼이 눌리지 않게
      const stop = (c: Event) => { c.stopPropagation(); c.preventDefault() }
      addEventListener('click', stop, { capture: true, once: true })
      setTimeout(() => removeEventListener('click', stop, { capture: true }), 0)
      if (over) { pull(el, 0, 450); return }
      const a = trail[0], dt = u.timeStamp - (a?.t ?? u.timeStamp)
      let v = dt > 0 && u.timeStamp - trail[trail.length - 1].t < 80 ? -(u.clientY - a.y) / dt : 0 // px/ms, 스크롤 방향
      let last = performance.now()
      const glide = (now: number) => {
        const ms = now - last
        last = now
        const max = el.scrollHeight - el.clientHeight
        const next = el.scrollTop + v * ms
        if (next < 0 || next > max) {
          el.scrollTop = Math.max(0, Math.min(max, next))
          // 끝에 부딪히면 남은 속도만큼 살짝 넘어갔다가 돌아온다
          const b = Math.max(-60, Math.min(60, -v * 40))
          pull(el, b, 120)
          setTimeout(() => pull(el, 0, 450), 120)
          return
        }
        el.scrollTop = next
        v *= DECEL ** ms
        if (Math.abs(v) > 0.02) raf = requestAnimationFrame(glide)
      }
      if (Math.abs(v) > 0.05) raf = requestAnimationFrame(glide)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  })
}
