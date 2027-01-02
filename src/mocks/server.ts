import { matchPath } from 'react-router'
import { accountHandlers, me } from './account'
import { analysisHandlers } from './analysis'
import { authHandlers, session, startSession } from './auth'
import { contentHandlers } from './content'
import type { MockHandler } from './handler'
import { MockError } from './handler'
import { planHandlers } from './plan'
import { progressHandlers } from './progress'
import { reviewHandlers } from './reviews'
import { startScenario } from './scenarios'
import { studyHandlers } from './study'
import { wordHandlers } from './words'

/** 새 API의 가짜 응답은 도메인 파일에 만들고 여기에 더한다. */
const handlers: MockHandler[] = [...accountHandlers, ...analysisHandlers, ...authHandlers, ...contentHandlers, ...planHandlers, ...progressHandlers, ...reviewHandlers, ...studyHandlers, ...wordHandlers]

const json = (status: number, body: unknown) => Response.json(body, { status })

function startClockAt(time: string) {
  const realNow = Date.now.bind(Date)
  const offset = Date.parse(`${me.today}T${time.length === 5 ? `${time}:00` : time}+09:00`) - realNow()
  if (!Number.isNaN(offset)) Date.now = () => realNow() + offset
}

/**
 * 서버 대신 /api 요청에 답한다. 화면의 코드는 서버가 있을 때와 똑같이 fetch를 부른다.
 * mock 모드에서만 들어간다 (main.tsx).
 * 주소 끝에 ?mock=loading 이나 ?mock=error 를 붙이면 불러오는 중과 오류 화면을 볼 수 있다.
 * ?mock=expired 는 로그인이 끝난 채로 시작한다(401). 다시 로그인하는 계정은 auth.ts에 있다.
 * /admin 으로 시작하는 주소로 열면 콘텐츠 관리자로 시작한다.
 * &api=/api/me/plan 을 더하면 그 API만 그렇게 된다.
 * ?time=23:44:50 은 앱을 연 시각을 그때(KST)로 바꾼다. 종료 알림을 볼 때 쓴다.
 * ?state=l2 처럼 시작 상태를 고른다 (scenarios.ts). 앱 안에서 화면을 옮겨도 남는다.
 */
export function installMockServer(delayMs = 200) {
  const start = new URLSearchParams(location.search)
  startScenario(start.get('state'))
  const time = start.get('time')
  if (time) startClockAt(time)
  startSession(start.get('mock') !== 'expired', location.pathname.startsWith('/admin') ? 'CONTENT_ADMIN' : 'LEARNER')
  const realFetch = globalThis.fetch.bind(globalThis)
  globalThis.fetch = async (input, init) => {
    const { pathname, searchParams } = new URL(input instanceof Request ? input.url : input, location.origin)
    if (!pathname.startsWith('/api/')) return realFetch(input, init)

    const search = new URLSearchParams(location.search)
    const mode = (search.get('api') ?? pathname) === pathname && search.get('mock')
    if (mode === 'loading') return new Promise<Response>(() => {})
    await new Promise((resolve) => setTimeout(resolve, delayMs))
    if (!session.isOpen && (!pathname.startsWith('/api/auth/') || pathname === '/api/auth/logout')) return json(401, { code: 'UNAUTHENTICATED', message: '다시 로그인해 주세요.', fields: [] })
    if (mode === 'error') return json(500, { code: 'INTERNAL_ERROR', message: '잠시 뒤 다시 시도해 주세요.', fields: [] })

    for (const handler of handlers) {
      const match = handler.method === (init?.method ?? 'GET') && matchPath(handler.path, pathname)
      if (!match) continue
      try {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
        const answer = handler.handle({ params: match.params, query: searchParams, body })
        return handler.status === 204 ? new Response(null, { status: 204 }) : json(handler.status ?? 200, answer)
      } catch (error) {
        if (!(error instanceof MockError)) throw error
        const headers: HeadersInit = error.retryAfterSeconds ? { 'Retry-After': String(error.retryAfterSeconds) } : {}
        return Response.json({ code: error.code, message: error.message, fields: error.fields }, { status: error.status, headers })
      }
    }
    return json(404, { code: 'NOT_FOUND', message: '찾을 수 없어요.', fields: [] })
  }
}
