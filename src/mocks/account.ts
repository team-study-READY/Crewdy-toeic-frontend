import type { Goal, Me } from '@/features/account/types'
import type { FieldError } from '@/shared/api/client'
import { checkConsentVersion } from './consent'
import { MockError, type MockHandler } from './handler'

/** 가상데이터 4장의 L1. 오늘은 2027-01-13로 고정한다. 저장한 목표는 새로고침하면 처음으로 돌아간다. */
export const me: Me = {
  accountId: 1,
  name: '김토익',
  role: 'LEARNER',
  aiConsent: true,
  goal: null,
  today: '2027-01-13',
  demo: false,
}

/** 관리자는 학습자와 다른 계정이고 목표가 없다 */
export const getMockMe = (): Me => (me.role === 'LEARNER' ? me : { ...me, accountId: 9, name: '박관리', goal: null })

export const dayFromToday = (days: number) => new Date(Date.parse(me.today) + days * 86_400_000).toISOString().slice(0, 10)

function saveGoal(changes: Partial<Goal>): Me {
  const { targetScore, examDate, dailyCount } = changes
  const fields: FieldError[] = []
  if (targetScore != null && !(targetScore >= 10 && targetScore <= 990 && targetScore % 5 === 0)) {
    fields.push({ name: 'targetScore', message: '10점부터 990점까지 5점 단위로 넣어 주세요.' })
  }
  if (examDate != null && !(examDate >= me.today)) {
    fields.push({ name: 'examDate', message: '오늘이나 그 뒤의 날짜를 골라 주세요.' })
  }
  if (dailyCount != null && ![10, 20, 30].includes(dailyCount)) {
    fields.push({ name: 'dailyCount', message: '하루 문제 수를 골라 주세요.' })
  }
  if (fields.length) throw new MockError(400, 'INVALID_INPUT', '입력한 내용을 확인해 주세요.', fields)

  const saved = me.goal ?? { targetScore: null, examDate: null, dailyCount: null }
  // 보내지 않은 칸은 그대로 두고, null이면 비운다
  me.goal = {
    targetScore: targetScore === undefined ? saved.targetScore : targetScore,
    examDate: examDate === undefined ? saved.examDate : examDate,
    dailyCount: dailyCount === undefined ? saved.dailyCount : dailyCount,
  }
  return me
}

/** 켤 때만 읽은 글의 버전을 본다 (API명세서 2장) */
function saveAiConsent({ aiConsent, consentVersion }: { aiConsent: boolean; consentVersion?: string }) {
  if (aiConsent) checkConsentVersion(consentVersion)
  return Object.assign(me, { aiConsent })
}

export const accountHandlers: MockHandler[] = [
  { method: 'GET', path: '/api/me', handle: getMockMe },
  { method: 'PUT', path: '/api/me/goal', handle: ({ body }) => saveGoal(body as Partial<Goal>) },
  { method: 'PUT', path: '/api/me/ai-consent', handle: ({ body }) => saveAiConsent(body as { aiConsent: boolean }) },
]
