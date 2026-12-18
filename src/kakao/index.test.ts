import { afterEach, expect, test, vi } from 'vitest'
import { DEFAULT_CONFIG } from '../core/config.ts'
import { cumKm } from '../core/geo.ts'
import { getRoute, searchPlaces } from './index.ts'

const a = { lat: 37.556, lng: 126.923 }
const b = { lat: 37.6, lng: 127.0 }

afterEach(() => vi.unstubAllGlobals())

test('Node에서는 추정값', async () => {
  const r = await getRoute([a, b])
  expect(r).toEqual({ source: 'estimate', km: cumKm(a, [b], DEFAULT_CONFIG)[0], min: (r.km / DEFAULT_CONFIG.driveKmh) * 60, path: [a, b], legs: [[a, b]] })
  expect(await searchPlaces('홍대')).toEqual([])
})

test('카카오 응답을 km·분·경로로 바꾸고, 실패하면 추정값', async () => {
  vi.stubGlobal('window', {})
  const body = {
    routes: [{
      result_code: 0, result_msg: '길찾기 성공',
      summary: { distance: 12_340, duration: 1_500 },
      sections: [{ roads: [{ vertexes: [126.923, 37.556, 126.95, 37.57] }] }, { roads: [{ vertexes: [127.0, 37.6] }] }],
    }],
  }
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body))))
  expect(await getRoute([a, b])).toEqual({
    source: 'kakao', km: 12.34, min: 25,
    path: [a, { lat: 37.57, lng: 126.95 }, b],
    legs: [[a, { lat: 37.57, lng: 126.95 }], [b]],
  })
  vi.stubGlobal('fetch', vi.fn(async () => new Response('KAKAO_REST_KEY 없음', { status: 503 })))
  expect((await getRoute([a, b])).source).toBe('estimate')
})
