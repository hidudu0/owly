# Owly

**막차 끊겨도, Owly.** 0~4시, 같은 방향 귀가객을 7~9인승 승합차에 모아 집 근처까지 데려다주는 심야 DRT. 2026 서울 야간경제 해커톤 팀 CRAVE.

- 데모: https://owly-seoul.vercel.app
- 이 저장소: 배차·정산 core, 시뮬레이터 데이터, 카카오 어댑터, KPI 리포트, 앱 껍데기(Vite + React)

## 실행법

Node 24에서 확인했다. TypeScript 파일을 `node`로 바로 실행한다.

```bash
npm install
npm run dev              # 개발 서버 (Vite)
npm test                 # 단위 테스트 (Vitest)
npm run build            # 타입 검사 + 빌드
node scripts/kpi.ts      # 배차 규칙·도보 한도·차량 대수별 하룻밤 결과 → docs/kpi.md
node scripts/score.ts    # 저장소 검사표
python3 scripts/build_data.py   # src/data/*.json 다시 만들기 (docs/data.md)
```

환경 변수. 없어도 돌아간다. 키가 없으면 지도·장소 검색은 비고, 경로는 core 추정값(직선 × 1.3, 시속 30km)을 쓴다.

| 변수 | 어디서 | 쓰임 |
|---|---|---|
| `VITE_KAKAO_JS_KEY` | 브라우저 번들 | 카카오 지도·장소 검색 (도메인에 잠긴 키) |
| `KAKAO_REST_KEY` | 서버 (`api/route.ts`, Vercel 함수) | 카카오모빌리티 다중 경유지 길찾기. 키를 브라우저에 내보내지 않는다 |

`vite dev`는 `api/`를 돌리지 않는다. 길찾기 프록시까지 띄우려면 `vercel dev`를 쓴다.

## 폴더

| 경로 | 내용 |
|---|---|
| `src/core/` | 배차·정산 core. 화면은 `src/core/index.ts`의 이름만 쓴다. 결정값은 `config.ts` 한 곳에 있다 |
| `src/data/` | 시뮬레이터 데이터 (핫플, 목적지 분포, 만남 스팟) |
| `src/kakao/` | 카카오 어댑터. 키나 네트워크가 없으면 core 추정값으로 대신한다 |
| `api/route.ts` | 카카오 길찾기 프록시 |
| `docs/` | 데이터 출처(`data.md`), 조사 결과(`research.md`), KPI 표(`kpi.md`) |

## 운영 규칙 (확정, `src/core/config.ts`)

- 호출: 예약 없이 바로 호출. 같은 방향 사람을 최대 7분 모으고, 3명 이상이면 출발. 3명이 안 되면 매칭 실패(요금 없음).
- 승차: 내 위치에서 250m 안 승차 지점(지하철 출구·편의점 앞). 차는 도착하고 2분 기다린다.
- 묶는 기준: 누구의 차 안 시간도 15분 넘게 늘지 않는 사람끼리.
- 취소·노쇼: 호출하고 1분 안 취소 무료, 그 뒤 요금의 50%, 노쇼 100%. 노쇼 3회면 이용 제한.
- 차량: 7~9인승 승합(승객 8석), 첫 실증 홍대 3대.

## 요금 구조 (확정)

- 승객: 심야 택시의 1/3. 4km까지 3,000원, 그 뒤 1km마다 350원 (거리 요금은 100원 단위 반올림). 거리는 내 출발지 → 도착지. 3km 3,000원, 10km 5,100원, 홍대 평균 12.3km 5,900원.
- 기사·운수사: 차량 1대 시간당 37,500원 (야간 택시 시간당 매출 25,000원 추론값 × 1.5, 차량·연료 포함).
- 서울시: 기사 지급액 − 승객 요금 합. 차 1대가 시간당 약 6.3명을 태우면 지원 0원.

## 화면 연결 (UI 개발자용)

- 화면 시안: `docs/ui-mockup/index.html` (A 지도 중심 시안. 브라우저로 열어 본다. 광고 사진은 저작권 때문에 저장소에 넣지 않았다)
- 캐릭터 올리(택시 랜턴): `public/olly-lantern.png` (배경 투명, 앱에서는 `/olly-lantern.png`)
- 디자인 확정값: 밤 배경(`--navy #0d0b33`) + 은은한 빛, 글꼴 Wanted Sans, 스플래시 로고 3.0초 → 광고 2.0초, Owly 글씨 42px, 한 줄 소개 "막차 끊겨도, Owly"
- 카카오 지도 키: `.env.local`에 `VITE_KAKAO_JS_KEY=...` (팀에게 따로 받는다. git에 올리지 않는다). `npm run dev`에서는 `/api/route`가 없어 길찾기는 추정 경로로 대신한다. 배포 주소에서는 카카오 길찾기를 쓴다

화면은 `src/core/index.ts`만 import 한다. 상태 하나(`World`)를 `reduce`로 바꾸고, `myView(world)`가 돌려주는 값 하나로 화면 하나를 그린다.

```ts
import { createWorld, reduce, myView, vehiclePins, spotPins } from './core/index.ts'
import hotspots from './data/hotspots.json'
import spots from './data/spots.hongdae.json'
import destinations from './data/destinations.hongdae.json'

let w = createWorld({ seed: 1, startAt: 60, hotspot: hotspots[0], spots, destinations, companions: 3 }) // 01:00, 데모 동행 3명
w = reduce(w, { type: 'search', origin: { lat: 37.5566, lng: 126.9234 }, dest: { name: '연희동', pos: { lat: 37.5665, lng: 126.931 } } })
w = reduce(w, { type: 'reserve' })          // "같이 탈 사람 찾기"
setInterval(() => { w = reduce(w, { type: 'tick', dtMin: 0.5 }) }, 1000) // 1초 = 30초 빨리 감기
```

| `myView(w).tag` | 시안 장면 | 쓸 값 | 버튼 → action |
|---|---|---|---|
| `idle` | 1 호출 전 | – | 목적지 입력 → `search` |
| `quote` | 1 요금 비교 | `fare`, `km`, `totalMin`, `taxi.fare`, `bus.fare` | 같이 탈 사람 찾기 → `reserve` |
| `noService` | 250m 안 승차 지점·차 없음 | – | `reset` |
| `searching` | 2 같이 갈 사람 찾기 | `elapsedSec` / `maxSec`(420), `found`, `needed`(3), `freeCancelSec` | 호출 취소 → `cancel` |
| `walking` | 3 승차 지점까지 걷기 | `spot`, `distM`, `walkMin`, `vehicle`(번호판·기사, 배차 전 `null`), `vehicleInMin`, `leaveNow`, `cancelFee` | `cancel` |
| `boarding` | 3 차 도착, 2분 안에 타기 | `secondsLeft`, `vehicle` | 탔어요 → `board` |
| `onboard` | 4 타고 가기 | `riders`, `arriveAt`, `rideMin`, `stops[]`(board/drop, `me`, `done`) | – |
| `arrived` | 5 하차·결제 | `receipt`(`fare` = `baseFare` + `distanceFare`, `km`, `spotName`, `boardAt`, `dropAt`, `soloTaxiFare`, `subsidy`) | 확인 → `reset` |
| `unmatched` | 7분 안에 3명 안 모임 | `dest` | 다시 찾기 → `reset` 후 `search` |
| `cancelled` | 취소·노쇼 | `reason`, `fee`, `noShows` | `reset` |
| `blocked` | 노쇼 3회 | `noShows` | – |

- 시각(`Min`)은 토요일 00:00부터 지난 분이다. 60 = 01:00. `arriveAt`, `boardAt` 같은 값을 시계로 바꿀 때 쓴다.
- 지도: `vehiclePins(w)`는 차 위치, `spotPins(w)`는 모으는 중인 승차 지점. 실제 도로 경로는 `src/kakao`의 `getRoute(points)`.
- `companions`는 데모용이다. 실제 운영 수요로 돌리려면 0으로 두고 `config.demandPerHour`를 쓴다.

## 데이터 출처와 수집 기간

서울 열린데이터광장(https://data.seoul.go.kr) 데이터 6개와 OpenStreetMap을 쓴다. 만든 방법과 한계는 `docs/data.md`에 있다.

| 데이터셋 | 출처 | 수집 기간 | 쓰임 |
|---|---|---|---|
| 서울시 상권분석서비스(추정매출-상권) OA-15572 | 서울 열린데이터광장, 서울신용보증재단 | 2026년 2분기 | 핫플 순위 (00~06시 매출) |
| 서울시 상권분석서비스(영역-상권) OA-15560 | 서울 열린데이터광장, 서울신용보증재단 | 2026-12-18 조회 (분기 갱신) | 상권 중심 좌표, 구 이름 |
| 행정동별 서울시 관내이동 생활인구(250m) OA-22851 | 서울 열린데이터광장, 서울특별시·KT | 2026-11-21, 11-22 01~03시. 비교용 11-18, 11-19 | 목적지 구 비율 |
| 행정동별 서울시 대도시권 생활인구(250m) OA-22850 | 서울 열린데이터광장, 서울특별시·KT | 2026-11-21, 11-22 01~03시 | 서울 밖 거주자 비율 |
| [내국인] 서울 생활인구(250m) OA-22784 | 서울 열린데이터광장, 서울특별시·KT | 2026-11-17, 18, 19, 24, 25 01~03시 | 목적지 250m 격자 (집 분포) |
| 서울시 안심귀갓길 안전시설물 OA-21696 | 서울 열린데이터광장, 서울특별시 | 기준일 2022-11-09 (갱신 2023-04-21) | 만남 스팟 안전 태그 |
| OpenStreetMap (Overpass API) | OpenStreetMap 기여자, ODbL | 2026-12-18 조회 | 지하철 출구 스팟, 핫플 중심(지하철역) |
| 카카오 로컬 API (카테고리 검색) | 카카오 | 2026-12-18 조회 | 편의점 스팟 후보 |

11-21(토)·11-22(일) 01~03시는 금·토요일 밤이다. 지도 데이터 저작자 표시: © OpenStreetMap contributors.
