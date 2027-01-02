import type { Role } from '@/features/account/types'
import type { FieldError } from '@/shared/api/client'
import { getMockMe, me } from './account'
import { checkConsentVersion, consent } from './consent'
import { MockError, type MockHandler } from './handler'

/** 앱을 열면 로그인된 채로 시작한다. ?mock=expired면 로그인이 끝난 채로 시작한다 */
export const session = { isOpen: true, failCount: 0, blockedUntil: 0 }

/** 가짜 계정. 가입하면 늘고 새로고침하면 처음으로 돌아간다 */
// shortcut: 새로 가입해도 학습 기록은 L1의 것이 보인다. 계정마다 나누는 것은 실제 서버가 한다
const accounts: Record<string, { accountId: number; name: string; role: Role; password: string }> = {
  'learner@example.com': { accountId: 1, name: '김토익', role: 'LEARNER', password: 'toeic12345' },
  'admin@example.com': { accountId: 9, name: '박관리', role: 'CONTENT_ADMIN', password: 'toeic12345' },
}

/** 메일을 보내지 않으므로 번호는 늘 같다. 브라우저 콘솔에도 보인다 */
export const MOCK_CODE = '123456'
/** 쓰는 곳과 이메일마다 마지막에 보낸 번호. 메일을 받지 못하는 이메일이면 isSent가 false다 */
const codes = new Map<string, { isSent: boolean; sentAt: number; failCount: number }>()

export function startSession(isOpen: boolean, role: Role) {
  Object.assign(session, { isOpen, failCount: 0, blockedUntil: 0 })
  me.role = role
}

const normalize = (email: unknown) => String(email ?? '').trim().toLowerCase()

function check(fields: (FieldError | false)[]) {
  const wrong = fields.filter((field) => field !== false)
  if (wrong.length) throw new MockError(400, 'INVALID_INPUT', '입력한 내용을 확인해 주세요.', wrong)
}

const tooMany = (until: number) => new MockError(429, 'TOO_MANY_ATTEMPTS', '잠시 뒤에 다시 시도해 주세요.', [], Math.ceil((until - Date.now()) / 1_000))

// shortcut: 이메일마다가 아니라 함께 세고, 10분이 지나면 처음부터 세는 것은 하지 않는다. 실제 제한은 서버가 한다
function login(body: Record<string, unknown>) {
  const email = normalize(body.email)
  check([
    !email && { name: 'email', message: '이메일을 넣어 주세요.' },
    !body.password && { name: 'password', message: '비밀번호를 넣어 주세요.' },
  ])
  if (Date.now() < session.blockedUntil) throw tooMany(session.blockedUntil)
  const account = accounts[email]
  if (!account || body.password !== account.password) {
    session.failCount += 1
    // 5번째로 틀린 요청부터 1분, 또 5번 틀리면 3분 막는다 (D-098)
    if (session.failCount % 5 === 0) {
      session.blockedUntil = Date.now() + (session.failCount === 5 ? 60_000 : 180_000)
      throw tooMany(session.blockedUntil)
    }
    throw new MockError(401, 'LOGIN_FAILED', '이메일이나 비밀번호가 맞지 않아요.')
  }
  startSession(true, account.role)
  if (account.role === 'LEARNER') Object.assign(me, { accountId: account.accountId, name: account.name })
  return getMockMe()
}

type Purpose = 'signup' | 'reset'

/** 가입한 이메일인지 응답으로 알 수 없게 누구에게나 똑같이 답한다 (D01) */
function sendCode(purpose: Purpose, body: Record<string, unknown>) {
  const email = normalize(body.email)
  check([!/^\S+@\S+$/.test(email) && { name: 'email', message: '이메일 형식이 아니에요.' }])
  const key = `${purpose} ${email}`
  const resendAt = (codes.get(key)?.sentAt ?? 0) + 60_000
  if (Date.now() < resendAt) throw tooMany(resendAt)
  codes.set(key, { isSent: (email in accounts) === (purpose === 'reset'), sentAt: Date.now(), failCount: 0 })
  console.info(`[가짜 서버] 인증번호는 ${MOCK_CODE}이에요`)
}

/** 번호가 맞으면 한 번만 쓰게 지운다 */
function spendCode(purpose: Purpose, email: string, code: unknown) {
  const key = `${purpose} ${email}`
  const sent = codes.get(key)
  if (!sent?.isSent || sent.failCount >= 5 || code !== MOCK_CODE) {
    if (sent) sent.failCount += 1
    throw new MockError(400, 'INVALID_EMAIL_CODE', '인증번호가 맞지 않아요.')
  }
  if (Date.now() >= sent.sentAt + 600_000) throw new MockError(400, 'EXPIRED_EMAIL_CODE', '인증번호가 만료됐어요.')
  codes.delete(key)
}

const passwordError = (name: string, password: unknown) =>
  /^(.)\1*$|^1234567890$/.test(String(password)) && { name, message: '너무 흔한 비밀번호예요. 다른 것으로 정해 주세요.' }

function signup(body: Record<string, unknown>) {
  const email = normalize(body.email)
  check([passwordError('password', body.password)])
  checkConsentVersion(body.consentVersion)
  spendCode('signup', email, body.emailCode)
  const account = { accountId: 100 + Object.keys(accounts).length, name: String(body.name), role: 'LEARNER' as const, password: String(body.password) }
  accounts[email] = account
  startSession(true, 'LEARNER')
  return Object.assign(me, { accountId: account.accountId, name: account.name, goal: null, aiConsent: body.aiConsent === true })
}

function resetPassword(body: Record<string, unknown>) {
  const email = normalize(body.email)
  check([passwordError('newPassword', body.newPassword)])
  spendCode('reset', email, body.emailCode)
  accounts[email]!.password = String(body.newPassword)
  startSession(false, me.role)
}

const withBody = (handle: (body: Record<string, unknown>) => unknown): MockHandler['handle'] => ({ body }) => handle(body as Record<string, unknown>)

export const authHandlers: MockHandler[] = [
  { method: 'GET', path: '/api/auth/consent', handle: () => consent },
  {
    method: 'POST',
    path: '/api/auth/email-codes',
    status: 204,
    handle: withBody((body) => {
      checkConsentVersion(body.consentVersion)
      sendCode('signup', body)
    }),
  },
  { method: 'POST', path: '/api/auth/signup', status: 201, handle: withBody(signup) },
  { method: 'POST', path: '/api/auth/login', handle: withBody(login) },
  { method: 'POST', path: '/api/auth/logout', status: 204, handle: () => { session.isOpen = false } },
  { method: 'POST', path: '/api/auth/password-resets', status: 204, handle: withBody((body) => sendCode('reset', body)) },
  { method: 'PUT', path: '/api/auth/password-resets', status: 204, handle: withBody(resetPassword) },
]
