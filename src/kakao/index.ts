// 카카오 어댑터. 키가 없거나 Node에서 돌면 core 추정값으로 대신한다. 근거: docs/research.md 3장·4장
// - 길찾기: /api/route (Vercel 함수가 서버의 KAKAO_REST_KEY로 카카오모빌리티 다중 경유지 길찾기를 부른다)
// - 지도·장소 검색: JS SDK + VITE_KAKAO_JS_KEY (도메인에 잠긴 키라 번들에 넣어도 된다)
// - 걷는 길: 카카오모빌리티에 도보 길찾기가 없어 OpenStreetMap 보행 경로(routing.openstreetmap.de, 키 없음)를 쓴다
import { DEFAULT_CONFIG, type Config } from '../core/config.ts'
import { cumKm, driveMin } from '../core/geo.ts'
import type { LatLng, Place } from '../core/types.ts'

/** legs[i] = points[i] → points[i+1] 구간의 길. path = legs를 이은 전체 길 */
export type Route = { source: 'kakao' | 'estimate'; km: number; min: number; path: LatLng[]; legs: LatLng[][] }

type KakaoRoutes = {
  routes?: {
    result_code: number
    result_msg: string
    summary: { distance: number; duration: number } // 미터, 초
    sections: { roads: { vertexes: number[] }[] }[] // vertexes = [x1, y1, x2, y2, ...] (x = 경도)
  }[]
}

const xy = (p: LatLng) => ({ x: p.lng, y: p.lat })

async function kakaoRoute(points: LatLng[]): Promise<Route> {
  const res = await fetch('/api/route', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ origin: xy(points[0]), destination: xy(points.at(-1)!), waypoints: points.slice(1, -1).map(xy) }),
  })
  if (!res.ok) throw new Error(`route ${res.status}`)
  const r = ((await res.json()) as KakaoRoutes).routes?.[0]
  if (r?.result_code !== 0) throw new Error(r?.result_msg ?? 'no route')
  const legs = r.sections.map((s) => {
    const leg: LatLng[] = []
    for (const road of s.roads)
      for (let i = 0; i + 1 < road.vertexes.length; i += 2) leg.push({ lat: road.vertexes[i + 1], lng: road.vertexes[i] })
    return leg
  })
  return { source: 'kakao', km: r.summary.distance / 1000, min: r.summary.duration / 60, path: legs.flat(), legs }
}

/** points[0] 출발, 마지막 도착, 사이는 경유지(최대 30개). 브라우저에서 카카오 경로를 먼저 시도하고, 실패하면 추정값 */
export async function getRoute(points: LatLng[], cfg: Config = DEFAULT_CONFIG): Promise<Route> {
  if (typeof window !== 'undefined' && points.length >= 2) {
    try {
      return await kakaoRoute(points)
    } catch {
      // 키 없음(503), vite dev라 /api 없음(404), 쿼터 초과, 네트워크 오류 → 추정값
    }
  }
  const km = points.length < 2 ? 0 : cumKm(points[0], points.slice(1), cfg).at(-1)!
  return { source: 'estimate', km, min: driveMin(km, cfg), path: points, legs: points.slice(1).map((p, i) => [points[i], p]) }
}

// SDK 전역 객체는 타입 패키지 없이 쓴다 (새 의존성 금지)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type KakaoMaps = any
let sdk: Promise<KakaoMaps | null> | undefined

/** 카카오맵 JS SDK(services 포함)를 한 번만 불러와 kakao.maps를 돌려준다. 키가 없거나 브라우저가 아니면 null */
export function loadKakaoMaps(): Promise<KakaoMaps | null> {
  const key = typeof document === 'undefined' ? undefined : import.meta.env?.VITE_KAKAO_JS_KEY
  if (!key) return Promise.resolve(null)
  return (sdk ??= new Promise((resolve) => {
    const s = document.createElement('script')
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${key}&libraries=services&autoload=false`
    s.onload = () => {
      const maps = (window as unknown as { kakao: { maps: KakaoMaps } }).kakao.maps
      maps.load(() => resolve(maps))
    }
    s.onerror = () => {
      sdk = undefined // 다음 호출에서 다시 시도
      resolve(null)
    }
    document.head.appendChild(s)
  }))
}

// 서울 사각형. 고양·부천 등이 섞여 주소로 한 번 더 거른다. docs/research.md 3-4
const SEOUL_RECT = '126.76,37.41,127.19,37.72'
type PlaceDoc = { place_name: string; address_name: string; x: string; y: string }

/** 서울 안 키워드 장소 검색. 키가 없으면 빈 배열 */
export async function searchPlaces(keyword: string): Promise<Place[]> {
  const maps = await loadKakaoMaps()
  if (!maps || !keyword.trim()) return []
  return new Promise((resolve) => {
    new maps.services.Places().keywordSearch(
      keyword,
      (result: PlaceDoc[], status: string) =>
        resolve(
          status !== maps.services.Status.OK
            ? []
            : result
                .filter((d) => d.address_name.startsWith('서울'))
                .map((d) => ({ name: d.place_name, pos: { lat: Number(d.y), lng: Number(d.x) } })),
        ),
      { rect: SEOUL_RECT },
    )
  })
}

/** 걷는 길 (보도·골목). 안 되면 직선 */
export async function getWalk(from: LatLng, to: LatLng): Promise<LatLng[]> {
  try {
    const res = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`)
    const c = ((await res.json()) as { routes: { geometry: { coordinates: [number, number][] } }[] }).routes[0].geometry.coordinates
    return [from, ...c.map(([lng, lat]) => ({ lat, lng })), to]
  } catch {
    return [from, to]
  }
}
