import type { DispatchRule, VehicleKind } from './types.ts'

// 바뀔 수 있는 결정은 전부 여기 한 곳에 둔다. 멘토링 뒤에는 이 파일만 고친다.

// 승객 좌석. 승합 = 7~9인승(06 최종안 12-18 확정)에서 9인승 기준, 운전석 빼고 8석
export const SEATS: Record<VehicleKind, number> = { taxi: 4, van: 8 }

export type Config = {
  vehicleKind: VehicleKind
  fleetSize: number
  dispatch: DispatchRule
  maxWalkMin: number
  walkKmh: number
  driveKmh: number
  detourFactor: number // 직선거리 → 도로거리
  boardingGraceMin: number
  dropDwellMin: number // 한 사람을 내려 주느라 서 있는 시간
  maxNoShows: number
  maxDetourMin: number // 새 승객을 태울 때 기존 승객이 늦어져도 되는 한도
  maxRideRatio: number // 내 탑승 시간 ≤ 직행 × 이 값 + 5분
  demandPerHour: number
  riderMaxWaitMin: number // 가짜 승객은 출발까지 이보다 오래 기다려야 하면 포기한다
  poolPreferMin: number // 기존 운행 합류가 가장 빠른 안보다 이 분 안쪽으로 늦으면 합류를 먼저 보여 준다
  noShowRate: number
  pricing: {
    driverMultiplier: number
    taxiRevenuePerHour: number
    baseWon: number // 승객 기본요금
    baseKm: number // 기본요금 거리
    perKmWon: number // 그 뒤 1km마다
    roundWon: number
  }
  fees: {
    freeCancelMin: number // 호출하고 이 분 안 취소는 무료
    lateCancelShare: number // 그 뒤 출발 전 취소 = 요금 × 이 비율
    noShowShare: number // 노쇼 = 요금 × 이 비율
  }
  busFare: number // 비교 카드용 심야버스 요금
  taxi: {
    baseWon: number
    baseKm: number
    stepWon: number
    stepM: number
    night: { from: number; to: number; rate: number }[] // 분 (토 00:00 기준, 전날 22시 = -120)
  }
}

export const DEFAULT_CONFIG: Config = {
  vehicleKind: 'van', // 7~9인승 승합 (06 최종안, 12-18 확정)
  fleetSize: 3, // 첫 실증: 홍대 승합 3대
  dispatch: { kind: 'gather', windowMin: 7, minRiders: 3 }, // 확정: 같이 갈 사람 최대 7분 모으고, 3명 이상이면 출발
  maxWalkMin: 3.75, // 확정: 승차 도보 250m 이내 (시속 4km로 3분 45초)
  walkKmh: 4, // 03 대기·노쇼 규칙의 걷는 속도
  driveKmh: 30, // 가정. 카카오 경로가 있으면 그 값을 쓴다
  detourFactor: 1.3, // 가정
  boardingGraceMin: 2, // 확정: 차 도착 뒤 2분 대기
  dropDwellMin: 0.5, // 가정: 내리고 문 닫는 30초 (앱에서 1.5초 멈춤)
  maxNoShows: 3, // 확정: 30일에 3회면 7일 정지 (데모는 3회면 막는다)
  maxDetourMin: 15, // 확정: 누구의 차 안 시간도 15분 넘게 늘지 않는 사람끼리 묶는다
  maxRideRatio: 1.5, // 가정
  demandPerHour: 40, // 가정. kpi.ts가 여러 값으로 돌린다
  noShowRate: 0.03, // 울산 마실고래버스 노쇼 약 3% (03 파일)
  riderMaxWaitMin: 20, // 가정. 가짜 승객이 포기하는 대기
  poolPreferMin: 5, // 가정
  pricing: {
    driverMultiplier: 1.5, // 기사 = 같은 시간 택시로 벌 돈 × 1.5 (12/18 결정)
    // 추론값 (docs/research.md 2번). 법인택시 하루 운송수입 416,616원(2025, https://www.greened.kr/news/articleView.html?idxno=355995)
    // ÷ 2교대 하루 약 21.6시간 = 약 19,300원/시간, 심야(23~03시) 1.33배 = 약 25,600원 → 25,000원
    taxiRevenuePerHour: 25_000,
    // 확정 (06 최종안): 심야 택시의 1/3. 4km까지 3,000원, 이후 1km마다 350원. 홍대 평균 12.3km = 약 5,900원
    baseWon: 3_000,
    baseKm: 4,
    perKmWon: 350,
    roundWon: 100,
  },
  // 확정 (06 최종안, 하남 똑버스와 같은 비율): 1분 안 취소 무료, 늦은 취소 50%, 노쇼 100%
  fees: { freeCancelMin: 1, lateCancelShare: 0.5, noShowShare: 1 },
  busFare: 2_500, // 심야버스(N노선) 성인 카드 요금
  taxi: {
    // 확인 (2026-10-14 수정, 2023-02 이후 동일): https://news.seoul.go.kr/traffic/archives/1659
    // 시간요금(15.72km/h 이하 30초당 100원)은 넣지 않았다. 추정 속도 30km/h에서는 붙지 않는다
    baseWon: 4_800,
    baseKm: 1.6,
    stepWon: 100,
    stepM: 131,
    night: [
      { from: -120, to: -60, rate: 0.2 },
      { from: -60, to: 120, rate: 0.4 },
      { from: 120, to: 240, rate: 0.2 },
    ],
  },
}
