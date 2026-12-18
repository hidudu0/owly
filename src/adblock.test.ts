// 광고 차단기(EasyList·AdGuard: ##.adfull, ##.ad-stack, ##.ad-note 등)는 이름에 ad가 들어간 class를 숨긴다.
// 2026-12-19 차단기를 켠 사람에게 광고 화면이 통째로 안 보였다. 화면 class와 사진 주소에 그런 이름을 다시 쓰지 않게 막는다
import { expect, test } from 'vitest'
import app from './App.tsx?raw'
import css from './index.css?raw'
import map from './MapView.tsx?raw'
import phone from './Phone.tsx?raw'

const AD = /^(ad|ads|adv\w*|ad[-_]\w+|adfull|\w+[-_]ad)$/i

test('화면 class 이름에 광고 차단기가 숨기는 ad 꼴이 없다', () => {
  const classes = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]))
  for (const src of [app, phone, map]) {
    for (const m of src.matchAll(/className=(?:"([^"]+)"|\{`([^`]+)`\})/g))
      for (const c of (m[1] ?? m[2]).replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) if (c) classes.add(c)
    for (const m of src.matchAll(/\? '([\w-]+)' : ''/g)) classes.add(m[1])
  }
  expect([...classes].filter((c) => AD.test(c))).toEqual([])
})

test('사진 주소가 /img/ad로 시작하지 않는다', () => {
  const imgs = Object.keys(import.meta.glob('../public/img/*', { query: '?url' }))
  expect(imgs.length).toBeGreaterThan(0)
  expect(imgs.filter((f) => /\/img\/ad[-_.]/i.test(f))).toEqual([])
  expect([app, css].join('\n').match(/\/img\/ad[-_.][^\s"')]*/g) ?? []).toEqual([])
})
