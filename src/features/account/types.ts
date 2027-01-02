export type Role = 'LEARNER' | 'CONTENT_ADMIN' | 'OPS_ADMIN'

export interface Goal {
  targetScore: number | null
  examDate: string | null
  dailyCount: 10 | 20 | 30 | null
}

/** GET /api/me (API명세서 2장) */
export interface Me {
  accountId: number
  name: string
  role: Role
  aiConsent: boolean
  /** 목표를 한 번도 저장하지 않았거나 관리자면 null */
  goal: Goal | null
  /** 서버가 준 오늘 날짜. 기기 시계로 계산하지 않는다 */
  today: string
  demo: boolean
}

/** 켤 때만 읽은 글의 버전을 함께 보낸다. 끄는 것은 글을 읽지 못해도 된다 */
export type AiConsentChange = { aiConsent: true; consentVersion: string } | { aiConsent: false }

/** POST /api/auth/signup (API명세서 2장) */
export interface SignupRequest {
  name: string
  email: string
  password: string
  emailCode: string
  consentVersion: string
  aiConsent: boolean
}

/** 로그인 화면으로 가져가는 값. 주소창에는 넣지 않는다 */
export interface LoginState {
  /** 로그인이 끝났을 때 보던 화면 */
  from?: string
  /** 누구였는지 모르면 null. 새로고침하거나 주소로 바로 열었을 때다 */
  accountId?: number | null
  /** 방금 비밀번호를 다시 정했다 */
  passwordChanged?: boolean
}

export type ConsentBlock =
  | { kind: 'TEXT'; text: string }
  | { kind: 'LIST'; items: { text: string; items: string[] }[] }
  | { kind: 'TABLE'; headers: string[]; rows: string[][] }

/** GET /api/auth/consent. 글은 서버가 준 그대로 보이고 화면이 따로 갖고 있지 않는다 (API명세서 2장) */
export interface Consent {
  version: string
  items: {
    code: 'PRIVACY' | 'AGE_18' | 'AI_ANALYSIS'
    required: boolean
    label: string
    description: string | null
    detail: ConsentBlock[] | null
  }[]
}
