import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiError, inBackground, request } from './client'

const fetchMock = vi.fn<typeof fetch>()
beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  document.cookie = 'other=1'
  document.cookie = 'XSRF-TOKEN=first'
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.cookie = 'XSRF-TOKEN=; max-age=0'
})

const reply = (status: number, body: unknown, headers?: HeadersInit) => Response.json(body, { status, headers })
const csrfInvalid = () => reply(403, { code: 'CSRF_INVALID', message: '다시 시도해 주세요.', fields: [] })
const calls = () => fetchMock.mock.calls.map(([path, init]) => [init?.method, path, new Headers(init?.headers).get('X-XSRF-TOKEN')])
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => expect.unreachable('실패해야 한다'),
    (error: unknown) => error as ApiError,
  )

test('[API명세서 1-1] 쓰기 요청에만 지금 쿠키의 토큰을 넣는다', async () => {
  fetchMock.mockImplementation(async () => reply(200, {}))
  await request('GET', '/api/me')
  await request('PUT', '/api/me/goal', {})
  document.cookie = 'XSRF-TOKEN=second'
  await request('POST', '/api/study/today')
  expect(calls()).toEqual([
    ['GET', '/api/me', null],
    ['PUT', '/api/me/goal', 'first'],
    ['POST', '/api/study/today', 'second'],
  ])
  expect(fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get('Content-Type'))).toEqual([null, 'application/json', null])
})

test('[API명세서 1-6] CSRF_INVALID면 GET /api/me로 쿠키를 새로 받고 같은 요청을 한 번 다시 보낸다', async () => {
  fetchMock
    .mockResolvedValueOnce(csrfInvalid())
    .mockImplementationOnce(async () => {
      document.cookie = 'XSRF-TOKEN=second'
      // 로그인하기 전에도 쿠키는 준다
      return reply(401, { code: 'UNAUTHENTICATED', message: '다시 로그인해 주세요.', fields: [] })
    })
    .mockResolvedValueOnce(reply(200, { saved: true }))
  expect(await request('PUT', '/api/me/goal', { dailyCount: 10 })).toEqual({ saved: true })
  expect(calls()).toEqual([
    ['PUT', '/api/me/goal', 'first'],
    ['GET', '/api/me', null],
    ['PUT', '/api/me/goal', 'second'],
  ])
  expect(fetchMock.mock.calls[2]?.[1]?.body).toBe('{"dailyCount":10}')
})

test('[API명세서 1-6] 쿠키가 아직 없으면 받은 뒤 다시 보낸다', async () => {
  document.cookie = 'XSRF-TOKEN=; max-age=0'
  fetchMock.mockResolvedValueOnce(csrfInvalid()).mockImplementation(async () => {
    document.cookie = 'XSRF-TOKEN=new'
    return reply(200, {})
  })
  await request('POST', '/api/study/today')
  expect(calls()).toEqual([
    ['POST', '/api/study/today', null],
    ['GET', '/api/me', null],
    ['POST', '/api/study/today', 'new'],
  ])
})

test('쿠키를 새로 받다가 끊기면 쓰기를 다시 보내지 않는다', async () => {
  fetchMock.mockResolvedValueOnce(csrfInvalid()).mockRejectedValue(new TypeError('Failed to fetch'))
  expect(await failure(request('POST', '/api/study/today'))).toMatchObject({ status: 0, code: '-' })
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

test('다시 보내도 CSRF_INVALID면 멈추고 알린다', async () => {
  fetchMock.mockImplementation(async (path) => (path === '/api/me' ? reply(200, {}) : csrfInvalid()))
  expect(await failure(request('POST', '/api/study/today'))).toMatchObject({ status: 403, code: 'CSRF_INVALID' })
  expect(fetchMock).toHaveBeenCalledTimes(3)
})

test('역할이 달라서 난 403은 다시 보내지 않는다', async () => {
  fetchMock.mockImplementation(async () => reply(403, { code: 'FORBIDDEN', message: '볼 수 없는 화면이에요.', fields: [] }))
  expect(await failure(request('POST', '/api/study/today'))).toMatchObject({ status: 403, code: 'FORBIDDEN' })
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('연결이 끊기면 status가 0이고 스스로 다시 보내지 않는다', async () => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
  expect(await failure(request('POST', '/api/study/items/1/answer', { choice: 'A' }))).toMatchObject({ status: 0, code: '-' })
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('본문을 받다가 끊겨도 연결 끊김이다', async () => {
  const body = new ReadableStream({ start: (controller) => controller.error(new TypeError('network error')) })
  fetchMock.mockResolvedValue(new Response(body, { status: 200 }))
  expect(await failure(request('GET', '/api/me'))).toMatchObject({ status: 0, code: '-' })
})

test('10초 동안 응답이 없으면 연결 끊김과 같다', async () => {
  const timer = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal)
  fetchMock.mockImplementation(
    (_path, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('', 'TimeoutError')))),
  )
  const failed = failure(request('GET', '/api/me'))
  timer.abort()
  expect(await failed).toMatchObject({ status: 0, code: '-' })
  expect(timeout).toHaveBeenCalledWith(10_000)
})

test('기다리는 시간은 요청마다 바꿀 수 있고, 다시 보낼 때도 같다', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  fetchMock.mockResolvedValueOnce(csrfInvalid()).mockImplementation(async () => reply(200, {}))
  await request('POST', '/api/admin/questions/import', {}, 60_000)
  expect(timeout.mock.calls).toEqual([[60_000], [10_000], [60_000]])
})

test('204는 본문 없이 성공이다', async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
  expect(await request('POST', '/api/auth/logout')).toBeUndefined()
})

test('429는 기다릴 초를 함께 준다. 헤더가 없으면 null이다', async () => {
  const body = { code: 'TOO_MANY_ATTEMPTS', message: '잠시 뒤에 다시 시도해 주세요.', fields: [] }
  fetchMock.mockResolvedValueOnce(reply(429, body, { 'Retry-After': '42' })).mockResolvedValueOnce(reply(429, body))
  expect(await failure(request('POST', '/api/auth/login', {}))).toMatchObject({ status: 429, code: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 42 })
  expect(await failure(request('POST', '/api/auth/login', {}))).toMatchObject({ retryAfterSeconds: null })
})

test.each([502, 200])('본문이 JSON이 아니면 상태가 %d이어도 500처럼 다룬다', async (status) => {
  fetchMock.mockResolvedValue(new Response('<html>', { status }))
  expect(await failure(request('GET', '/api/me'))).toMatchObject({ status, code: 'INTERNAL_ERROR', fields: [] })
})

test('[API명세서 1-1] 저절로 보내는 요청에만 X-Background를 넣고, CSRF로 다시 보낼 때도 그대로다', async () => {
  const marks = () => fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get('X-Background'))
  fetchMock.mockImplementation(async () => reply(200, {})).mockResolvedValueOnce(csrfInvalid())
  const auto = inBackground(() => request('POST', '/api/study/today'))
  // 저절로 보낸 것의 답을 기다리는 사이에 사용자가 누른 요청
  await request('PUT', '/api/me/goal', {})
  await auto
  expect(calls().map(([method, path], index) => [method, path, marks()[index]])).toEqual(
    expect.arrayContaining([
      ['PUT', '/api/me/goal', null],
      ['GET', '/api/me', 'true'],
    ]),
  )
  expect(calls().flatMap(([, path], index) => (path === '/api/study/today' ? [marks()[index]] : []))).toEqual(['true', 'true'])
  expect(() => inBackground(() => { throw new Error('보내기 전에 실패') })).toThrow()
  await request('GET', '/api/me')
  expect(marks().at(-1)).toBeNull()
})
