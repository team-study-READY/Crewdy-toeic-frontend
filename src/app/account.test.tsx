import { focusManager, onlineManager, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { me } from '@/mocks/account'
import { session } from '@/mocks/auth'
import { startScenario } from '@/mocks/scenarios'
import { installMockServer } from '@/mocks/server'
import { createQueryClient } from './queryClient'
import { routes } from './routes'

const realFetch = globalThis.fetch
const PASSWORD = 'toeic12345'
const SCORE = '목표 점수 (선택) · 10~990점, 5점 단위'
/** 여기 넣은 주소는 가짜 서버 대신 이 답을 준다 */
let broken: Record<string, () => Response | Promise<Response>>
let sent: string[]

beforeEach(() => {
  installMockServer(0)
  me.goal = { targetScore: null, examDate: null, dailyCount: null }
  me.aiConsent = true
  broken = {}
  sent = []
  const mockFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    sent.push(`${init?.method ?? 'GET'} ${input}`)
    return broken[String(input)]?.() ?? mockFetch(input, init)
  }
})
afterEach(() => {
  cleanup()
  onlineManager.setOnline(true)
  vi.useRealTimers()
  globalThis.fetch = realFetch
})

const reply = (status: number, code: string, headers = {}) => () => Response.json({ code, message: '', fields: [] }, { status, headers })

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: ['/progress', path] })
  const queryClient = createQueryClient(router)
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>)
  return { router, queryClient }
}
const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
const press = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }))
const type = async (label: string, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } })
const valueOf = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value
async function logIn(email: string, password: string) {
  await type('이메일', email)
  await type('비밀번호', password)
  await press('로그인')
}
const toggle = () => screen.findByRole<HTMLButtonElement>('switch', { name: 'AI 분석' })

test.each([
  ['learner@example.com', '홈'],
  [' Admin@example.com ', '문제 목록'],
])('[FR-ACC-002] %s로 로그인하면 역할별 첫 화면이 열린다', async (email, title) => {
  session.isOpen = false
  const { router } = open('/login')
  await screen.findByLabelText('이메일')
  sent = []
  await logIn(email, PASSWORD)
  expect(await heading(title)).toBeTruthy()
  // 바뀐 CSRF 쿠키를 받는다 (API명세서 1-1)
  expect(sent.slice(0, 2)).toEqual(['POST /api/auth/login', 'GET /api/me'])
  // 뒤로 가도 로그인 화면이 다시 나오지 않는다
  await act(() => router.navigate(-1))
  expect(router.state.location.pathname).toBe('/progress')
})

test('[화면설계 3-10] 틀리면 어느 쪽인지 알리지 않고 넣은 값을 남긴다', async () => {
  session.isOpen = false
  open('/login')
  await logIn('learner@example.com', ' toeic12345')
  expect((await screen.findByRole('alert')).textContent).toBe('이메일이나 비밀번호가 맞지 않아요')
  expect([valueOf('이메일'), valueOf('비밀번호')]).toEqual(['learner@example.com', ' toeic12345'])
})

test('[D-098] 5번 틀리면 남은 시간만큼 막고, 풀리면 다시 할 수 있다', async () => {
  session.isOpen = false
  open('/login')
  for (let count = 1; count <= 4; count += 1) {
    await logIn('learner@example.com', 'wrong')
    await screen.findByText('이메일이나 비밀번호가 맞지 않아요')
    await vi.waitFor(() => expect(session.failCount).toBe(count))
    await screen.findByRole('button', { name: '로그인' })
  }
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date', 'setInterval', 'clearInterval'] })
  // 5번째로 틀린 요청부터 막힌다
  await logIn('learner@example.com', 'wrong')
  const blocked = await screen.findByRole<HTMLButtonElement>('button', { name: /^(60|5\d)초 뒤에 다시 할 수 있어요$/ })
  expect(blocked.disabled).toBe(true)
  // 엔터로도 보내지 않는다
  sent = []
  fireEvent.submit(blocked.form!)
  await act(() => vi.advanceTimersByTime(30_000))
  expect(screen.getByRole('button', { name: /^(30|2\d)초 뒤에/ })).toBeTruthy()
  expect(sent).toEqual([])
  await act(() => vi.advanceTimersByTime(31_000))
  expect(screen.queryByRole('alert')).toBeNull()
  await logIn('learner@example.com', PASSWORD)
  expect(await heading('홈')).toBeTruthy()
})

test('[API명세서 1-6] 언제 풀리는지 모르는 429는 막지 않고 알린다', async () => {
  session.isOpen = false
  broken['/api/auth/login'] = reply(429, 'TOO_MANY_ATTEMPTS')
  open('/login')
  await logIn('learner@example.com', PASSWORD)
  expect((await screen.findByRole('alert')).textContent).toBe('잠시 뒤에 다시 시도해 주세요.')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '로그인' }).disabled).toBe(false)
})

test('[화면설계 3-10] 빈칸이면 보내지 않고 그 칸 아래에 알린다. 서버가 준 칸의 이유도 보인다', async () => {
  session.isOpen = false
  open('/login')
  await screen.findByLabelText('이메일')
  sent = []
  await press('로그인')
  expect(screen.getByText('이메일을 넣어 주세요.')).toBeTruthy()
  expect(screen.getByText('비밀번호를 넣어 주세요.')).toBeTruthy()
  expect(sent).toEqual([])

  broken['/api/auth/login'] = () => Response.json({ code: 'INVALID_INPUT', message: '', fields: [{ name: 'email', message: '이메일을 다시 봐 주세요.' }] }, { status: 400 })
  await logIn('learner', PASSWORD)
  expect(await screen.findByText('이메일을 다시 봐 주세요.')).toBeTruthy()
  expect(screen.queryByText(/로그인하지 못했어요/)).toBeNull()
  expect(['이메일', '비밀번호'].map((label) => screen.getByLabelText(label).getAttribute('aria-invalid') === 'true')).toEqual([true, false])
  expect(valueOf('이메일')).toBe('learner')
  expect(screen.queryByText('비밀번호를 넣어 주세요.')).toBeNull()
})

test('[D-097] [보기]로 비밀번호를 보이고 숨긴다', async () => {
  session.isOpen = false
  open('/login')
  await type('비밀번호', PASSWORD)
  const input = screen.getByLabelText<HTMLInputElement>('비밀번호')
  expect(input.type).toBe('password')
  await press('비밀번호 보기')
  expect([input.type, input.value]).toEqual(['text', PASSWORD])
  await press('비밀번호 숨기기')
  expect(input.type).toBe('password')
})

test('[보안] 비밀번호가 주소, 브라우저 저장소, 조회 결과에 남지 않는다', async () => {
  session.isOpen = false
  const { router, queryClient } = open('/login')
  await logIn('learner@example.com', PASSWORD)
  await heading('홈')
  await vi.waitFor(() => expect(queryClient.getMutationCache().getAll()).toEqual([]))
  const left = JSON.stringify([router.state.location, { ...localStorage }, { ...sessionStorage }, queryClient.getQueryCache().getAll().map(({ state }) => state.data)])
  expect(left).not.toContain(PASSWORD)
})

test.each([['성공', undefined], ['이미 끝나 있었음 (401)', reply(401, 'UNAUTHENTICATED')]])('[화면설계 3-11] 로그아웃 %s: 조회 결과와 고르던 답을 지우고 로그인 화면으로 간다', async (_, answer) => {
  const { router, queryClient } = open('/')
  await press('내 정보')
  await heading('내 정보')
  queryClient.setQueryData(['draft'], '고르던 답')
  if (answer) broken['/api/auth/logout'] = answer
  await press('로그아웃')
  expect(await heading('로그인')).toBeTruthy()
  // 바뀐 CSRF 쿠키를 받는다 (API명세서 1-1)
  expect(sent.slice(sent.indexOf('POST /api/auth/logout'))).toContain('GET /api/me')
  expect(router.state.location.state).toBeNull()
  // 동의의 글은 누구에게나 같고 로그인하지 않아도 받는 것이라 남아도 된다
  const left = queryClient.getQueryCache().getAll().filter(({ state }) => state.data !== undefined)
  expect(left.map(({ queryKey }) => queryKey[0]).filter((key) => key !== 'consent')).toEqual([])
  expect(screen.queryByText(/보던 화면으로/)).toBeNull()

  // 뒤로 가도 앞사람의 화면이 보이지 않는다
  broken['/api/me'] = reply(401, 'UNAUTHENTICATED')
  await act(() => router.navigate(-1))
  expect(screen.queryByText(/김토익/)).toBeNull()
  expect(await heading('로그인')).toBeTruthy()
})

test('[화면설계 3-11] 로그아웃하지 못하면 화면에 그대로 두고 알린다', async () => {
  broken['/api/auth/logout'] = reply(500, 'INTERNAL_ERROR')
  open('/me')
  await press('로그아웃')
  expect((await screen.findByRole('alert')).textContent).toBe('로그아웃하지 못했어요')
  expect(screen.getByRole('heading', { name: '내 정보' })).toBeTruthy()
  broken = {}
  await press('다시 시도')
  expect(await heading('로그인')).toBeTruthy()
})

test('[화면설계 3-11] 콘텐츠 관리자는 왼쪽 메뉴에서 로그아웃한다', async () => {
  me.role = 'CONTENT_ADMIN'
  open('/admin/questions')
  const menu = await screen.findByRole('navigation', { name: '관리자 메뉴' })
  fireEvent.click(within(menu).getByRole('button', { name: '로그아웃' }))
  expect(await heading('로그인')).toBeTruthy()
})

test('[FR-ACC-007] AI 분석을 끄고 켜면 바로 저장하고 무엇이 바뀌는지 알린다', async () => {
  open('/me')
  expect((await toggle()).getAttribute('aria-checked')).toBe('true')
  fireEvent.click(await toggle())
  expect(await screen.findByText(/기본 분석으로 보여 드려요/)).toBeTruthy()
  expect([(await toggle()).textContent, me.aiConsent]).toEqual(['꺼짐', false])
  await screen.findByText(/AI가 내 학습 결과를 분석하는 데 동의해요/)
  fireEvent.click(await toggle())
  expect(await screen.findByText('다음 세트부터 AI가 분석해요.')).toBeTruthy()
  expect([(await toggle()).textContent, me.aiConsent]).toEqual(['켜짐', true])
})

test('[API명세서 2장] 켤 때는 읽은 글의 버전을 보내고 끌 때는 보내지 않는다', async () => {
  const bodies: unknown[] = []
  const mockFetch = globalThis.fetch
  globalThis.fetch = (input, init) => {
    if (input === '/api/me/ai-consent') bodies.push(JSON.parse(String(init?.body)))
    return mockFetch(input, init)
  }
  open('/me')
  await screen.findByText(/AI가 내 학습 결과를 분석하는 데 동의해요/)
  fireEvent.click(await toggle())
  await vi.waitFor(async () => expect((await toggle()).textContent).toBe('꺼짐'))
  fireEvent.click(await toggle())
  await vi.waitFor(async () => expect((await toggle()).textContent).toBe('켜짐'))
  expect(bodies).toEqual([{ aiConsent: false }, { aiConsent: true, consentVersion: '2026-12-v1' }])
})

test('[화면설계 3-11] 켜는 사이 글이 바뀌면 새 글을 보이고, 다시 누르기 전에는 보내지 않는다', async () => {
  me.aiConsent = false
  open('/me')
  await screen.findByText(/AI가 내 학습 결과를 분석하는 데 동의해요/)
  const text = (version: string, label: string) => () => Response.json({ version, items: [{ code: 'AI_ANALYSIS', required: false, label, description: null, detail: null }] })
  broken['/api/auth/consent'] = text('v2', '바뀐 글')
  broken['/api/me/ai-consent'] = () => Response.json({ code: 'INVALID_INPUT', message: '', fields: [{ name: 'consentVersion', message: '' }] }, { status: 400 })
  sent = []
  fireEvent.click(await toggle())
  expect(await screen.findByText('바뀐 글')).toBeTruthy()
  expect(screen.getByRole('alert').textContent).toBe('동의 내용이 바뀌었어요. 다시 확인해 주세요.')
  expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull()
  await vi.waitFor(() => expect(sent).toContain('GET /api/me'))
  expect((await toggle()).textContent).toBe('꺼짐')
  expect(sent.filter((one) => one.startsWith('PUT'))).toHaveLength(1)
})

test('[화면설계 3-11] 저장하지 못하면 저장된 상태로 두고 다시 시도할 수 있다', async () => {
  broken['/api/me/ai-consent'] = reply(500, 'INTERNAL_ERROR')
  open('/me')
  fireEvent.click(await toggle())
  expect((await screen.findByRole('alert')).textContent).toContain('바꾸지 못했어요')
  expect((await toggle()).getAttribute('aria-checked')).toBe('true')
  broken = {}
  await press('다시 시도')
  await vi.waitFor(async () => expect((await toggle()).getAttribute('aria-checked')).toBe('false'))
})

test('[#171] 동의의 글을 읽지 못했으면 켤 수 없지만 끌 수는 있다', async () => {
  broken['/api/auth/consent'] = reply(500, 'INTERNAL_ERROR')
  open('/me')
  expect((await screen.findByRole('alert')).textContent).toContain('불러오지 못했어요')
  fireEvent.click(await toggle())
  await vi.waitFor(async () => expect((await toggle()).getAttribute('aria-checked')).toBe('false'))
  expect((await toggle()).disabled).toBe(true)
  broken = {}
  await press('다시 시도')
  await vi.waitFor(async () => expect((await toggle()).disabled).toBe(false))
})

test('[화면설계 3-10] 동의의 글은 글자로만 그리고, 표는 항목별 목록으로 보인다', async () => {
  const detail = [{ kind: 'TEXT', text: '<b>글</b>' }, { kind: 'LIST', items: [{ text: '보관', items: ['안쪽 글'] }] }, { kind: 'TABLE', headers: ['항목', '기간'], rows: [['이름', '탈퇴할 때까지']] }]
  broken['/api/auth/consent'] = () => Response.json({ version: 'v', items: [{ code: 'PRIVACY', required: true, label: '개인정보' }, { code: 'AI_ANALYSIS', required: false, label: '동의', description: '덧붙인 글', detail }] })
  open('/me')
  expect(await screen.findByText('<b>글</b>')).toBeTruthy()
  for (const text of ['덧붙인 글', '보관', '안쪽 글']) expect(screen.getByText(text)).toBeTruthy()
  expect(screen.getByText('기간:').parentElement!.textContent).toBe('기간: 탈퇴할 때까지')
  expect(screen.queryByRole('table')).toBeNull()
})

test('[화면설계 3-10] 보내는 동안 다시 눌러도 한 번만 보낸다', async () => {
  session.isOpen = false
  broken['/api/auth/login'] = () => new Promise(() => {})
  open('/login')
  await logIn('learner@example.com', PASSWORD)
  const button = await screen.findByRole<HTMLButtonElement>('button', { name: '로그인하는 중' })
  expect(button.disabled).toBe(true)
  fireEvent.submit(button.form!)
  await act(() => new Promise((done) => setTimeout(done, 20)))
  expect(sent.filter((one) => one === 'POST /api/auth/login')).toHaveLength(1)
})

test.each([
  ['로그인의 연결이 끊김', '/api/auth/login', () => Promise.reject(new TypeError('offline'))],
  ['로그인한 뒤 내 정보를 받지 못함', '/api/me', reply(500, 'INTERNAL_ERROR')],
])('[API명세서 1-6] %s: 값을 남기고 다시 시도할 수 있다', async (_, path, answer) => {
  session.isOpen = false
  broken[path] = answer
  open('/login')
  await logIn('learner@example.com', PASSWORD)
  expect((await screen.findByRole('alert')).textContent).toContain('로그인하지 못했어요')
  expect(valueOf('비밀번호')).toBe(PASSWORD)
  // 제출 버튼이어야 고쳐 쓰고 Enter로도 보낸다
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '다시 시도' }).type).toBe('submit')
  broken = {}
  await press('다시 시도')
  expect(await heading('홈')).toBeTruthy()
})

test('[화면설계 3-10] 다른 앱에 다녀와도 넣던 값이 남는다', async () => {
  session.isOpen = false
  open('/login')
  await type('이메일', 'learner@example.com')
  await type('비밀번호', PASSWORD)
  const input = screen.getByLabelText('비밀번호')
  let answer = (_response: Response) => {}
  broken['/api/me'] = () => new Promise((resolve) => { answer = resolve })
  sent = []
  act(() => { focusManager.setFocused(false); focusManager.setFocused(true) })
  await vi.waitFor(() => expect(sent).toEqual(['GET /api/me']))
  // 다시 묻는 동안에도, 답이 온 뒤에도 남아 있어야 한다
  await act(() => new Promise((done) => setTimeout(done, 20)))
  expect(screen.queryByLabelText('비밀번호')).toBe(input)
  answer(reply(401, 'UNAUTHENTICATED')())
  await act(() => new Promise((done) => setTimeout(done, 20)))
  focusManager.setFocused(undefined)
  // 같은 칸이 그대로 있어야 한다. 다시 만든 칸이면 값이 비어 있다
  expect(screen.getByLabelText('비밀번호')).toBe(input)
  expect([valueOf('이메일'), valueOf('비밀번호')]).toEqual(['learner@example.com', PASSWORD])
})

test('[API명세서 1-5] 끄기가 저장됐는데 응답만 끊겼으면, 다시 시도해도 켜지지 않는다', async () => {
  broken['/api/me/ai-consent'] = () => { me.aiConsent = false; return Promise.reject(new TypeError('offline')) }
  const { queryClient } = open('/me')
  fireEvent.click(await toggle())
  await screen.findByText('바꾸지 못했어요')
  await act(() => queryClient.invalidateQueries({ queryKey: ['me'] }))
  await vi.waitFor(async () => expect((await toggle()).textContent).toBe('꺼짐'))
  broken = {}
  await press('다시 시도')
  expect(await screen.findByText(/기본 분석으로 보여 드려요/)).toBeTruthy()
  expect(me.aiConsent).toBe(false)
})

test('[#171] 저장하는 중에는 로그아웃을 막아, 늦게 온 응답이 앞사람의 정보를 되살리지 않게 한다', async () => {
  let answer = (_response: Response) => {}
  broken['/api/me/ai-consent'] = () => new Promise((resolve) => { answer = resolve })
  open('/me')
  fireEvent.click(await toggle())
  const button = screen.getByRole<HTMLButtonElement>('button', { name: '로그아웃' })
  await vi.waitFor(() => expect(button.disabled).toBe(true))
  // 다시 눌러도 한 번만 보낸다
  fireEvent.click(await toggle())
  expect(sent.filter((one) => one === 'PUT /api/me/ai-consent')).toHaveLength(1)
  answer(Response.json({ ...me, aiConsent: false }))
  await vi.waitFor(() => expect(button.disabled).toBe(false))
})

test('[#168] 학습자가 나간 뒤 관리자가 로그인하면 다른 계정으로 보고 앞사람의 화면으로 보내지 않는다', async () => {
  const { router } = open('/progress')
  await heading('내 학습 현황')
  await act(() => router.navigate('/me'))
  await press('로그아웃')
  await logIn('admin@example.com', PASSWORD)
  expect(await heading('문제 목록')).toBeTruthy()
  expect((await (await globalThis.fetch('/api/me')).json())).toMatchObject({ accountId: 9, goal: null })
})

test('[#171] 로그아웃하는 중에는 AI 분석을 바꿀 수 없다', async () => {
  let answer = (_response: Response) => {}
  broken['/api/auth/logout'] = () => new Promise((resolve) => { answer = resolve })
  open('/me')
  await vi.waitFor(async () => expect((await toggle()).disabled).toBe(false))
  await press('로그아웃')
  await vi.waitFor(async () => expect((await toggle()).disabled).toBe(true))
  fireEvent.click(await toggle())
  expect(sent).not.toContain('PUT /api/me/ai-consent')
  answer(new Response(null, { status: 204 }))
  expect(await heading('로그인')).toBeTruthy()
})

test('[#171] 동의를 저장하지 못한 뒤 로그아웃하는 중에는 [다시 시도]로도 보내지 않는다', async () => {
  broken['/api/me/ai-consent'] = reply(500, 'INTERNAL_ERROR')
  let answer = (_response: Response) => {}
  broken['/api/auth/logout'] = () => new Promise((resolve) => { answer = resolve })
  open('/me')
  fireEvent.click(await toggle())
  const retry = await screen.findByRole<HTMLButtonElement>('button', { name: '다시 시도' })
  await vi.waitFor(() => expect(retry.disabled).toBe(false))
  sent = []
  await press('로그아웃')
  await vi.waitFor(() => expect(sent).toEqual(['POST /api/auth/logout']))
  await vi.waitFor(async () => expect((await toggle()).disabled).toBe(true))
  fireEvent.click(retry)
  await act(() => new Promise((done) => setTimeout(done, 20)))
  expect(sent).toEqual(['POST /api/auth/logout'])
  // 로그아웃하지 못하면 다시 누를 수 있다
  answer(reply(500, 'INTERNAL_ERROR')())
  await screen.findByText('로그아웃하지 못했어요')
  await vi.waitFor(() => expect(retry.disabled).toBe(false))
})

test('[#171 보안] 로그아웃한 뒤에 늦게 온 목표 저장의 응답이 앞사람을 되살리지 않는다', async () => {
  let loggedOut = (_response: Response) => {}
  let saved = (_response: Response) => {}
  broken['/api/auth/logout'] = () => new Promise((resolve) => { loggedOut = resolve })
  broken['/api/me/goal'] = () => new Promise((resolve) => { saved = resolve })
  const { router } = open('/me')
  await press('로그아웃')
  await act(() => router.navigate('/goal'))
  await type(SCORE, '700')
  await press('저장하기')
  await vi.waitFor(() => expect(sent).toContain('PUT /api/me/goal'))
  broken['/api/me'] = reply(401, 'UNAUTHENTICATED')
  loggedOut(new Response(null, { status: 204 }))
  await heading('로그인')
  // 앞사람의 홈으로 갔다가 401을 받고 돌아와도 안 된다. 그래서 마지막 주소가 아니라 지나간 주소를 본다
  const passed: string[] = []
  router.subscribe(({ location }) => { passed.push(location.pathname) })
  saved(Response.json(me))
  await act(() => new Promise((done) => setTimeout(done, 20)))
  expect(passed).toEqual([])
})

test.each([
  ['목표', '/goal', '/api/me/goal', async () => { await type(SCORE, '700'); await press('저장하기') }],
  ['동의', '/me', '/api/me/ai-consent', async () => { fireEvent.click(await toggle()) }],
])('[#171 보안] 다른 사람이 로그인한 뒤에 늦게 온 %s 저장의 응답이 그 사람의 정보를 덮지 않는다', async (_, page, path, save) => {
  let saved = (_response: Response) => {}
  broken[path] = () => new Promise((resolve) => { saved = resolve })
  const { queryClient } = open(page)
  await save()
  await vi.waitFor(() => expect(sent).toContain(`PUT ${path}`))
  const before = structuredClone(me)
  broken['/api/me'] = reply(401, 'UNAUTHENTICATED')
  await act(() => queryClient.invalidateQueries({ queryKey: ['me'] }))
  await heading('로그인')
  delete broken['/api/me']
  await logIn('admin@example.com', PASSWORD)
  await heading('문제 목록')
  // 곧 다시 불러 돌아와도 안 된다. 그래서 마지막 값이 아니라 지나간 값을 본다
  const seen: unknown[] = []
  queryClient.getQueryCache().subscribe(({ query }) => { if (query.queryKey[0] === 'me') seen.push((query.state.data as typeof me | undefined)?.accountId) })
  saved(Response.json(before))
  await act(() => new Promise((done) => setTimeout(done, 20)))
  expect(seen.filter((accountId) => accountId !== 9)).toEqual([])
})

test.each([
  ['먼저 와도', false],
  ['먼저 오고, 그 계정으로 다시 부른 것이 로그인보다 늦게 와도', true],
])('[#171] 로그인을 보내는 사이 다른 탭의 계정이 %s, 방금 로그인한 계정으로 바뀐다', async (_, heldBack) => {
  session.isOpen = false
  const { queryClient } = open('/login')
  await screen.findByLabelText('이메일')
  const settle = () => act(() => new Promise((done) => setTimeout(done, 30)))
  const mine = structuredClone(me)
  const other = () => Response.json({ ...mine, accountId: 99 })
  let answer = (_response: Response) => {}
  let late = (_response: Response) => {}
  broken['/api/auth/login'] = () => new Promise((resolve) => { answer = resolve })
  await logIn('learner@example.com', PASSWORD)
  await vi.waitFor(() => expect(sent).toContain('POST /api/auth/login'))
  // 다른 탭에서 다른 계정으로 로그인했다
  session.isOpen = true
  broken['/api/me'] = other
  await act(() => queryClient.invalidateQueries({ queryKey: ['me'] }))
  await heading('홈')
  await settle()
  if (heldBack) {
    broken['/api/me'] = () => new Promise((resolve) => { late = resolve })
    void queryClient.invalidateQueries({ queryKey: ['me'] })
    await settle()
  }
  expect(queryClient.getQueryData<typeof me>(['me'])?.accountId).toBe(99)
  // 이제 서버의 세션은 방금 로그인한 계정이다
  broken['/api/me'] = () => Response.json(mine)
  answer(Response.json(mine))
  await settle()
  expect(queryClient.getQueryData<typeof me>(['me'])?.accountId).toBe(mine.accountId)
  // 곧 다시 불러 돌아와도 안 된다. 그래서 지나간 값을 본다
  const seen: unknown[] = []
  queryClient.getQueryCache().subscribe(({ query }) => { if (query.queryKey[0] === 'me') seen.push((query.state.data as typeof me | undefined)?.accountId) })
  late(other())
  await settle()
  expect(seen).not.toContain(99)
})

test('[API명세서 1-6] 연결이 이어지면 열린 화면을 다시 부른다', async () => {
  open('/me')
  await heading('내 정보')
  await vi.waitFor(async () => expect((await toggle()).disabled).toBe(false))
  onlineManager.setOnline(false)
  sent = []
  act(() => onlineManager.setOnline(true))
  await vi.waitFor(() => expect(sent).toContain('GET /api/me'))
})

test('[API명세서 1-6] 연결이 끊긴 채 앱을 열면 알리고, 이어지면 다시 시도할 수 있다', async () => {
  onlineManager.setOnline(false)
  broken['/api/me'] = () => Promise.reject(new TypeError('offline'))
  open('/me')
  expect((await screen.findByRole('alert')).textContent).toContain('불러오지 못했어요')
  onlineManager.setOnline(true)
  broken = {}
  await press('다시 시도')
  expect(await heading('내 정보')).toBeTruthy()
})

test('[API명세서 1-6] 연결이 끊긴 채 로그인하면 값을 남기고 알리며, 이어지면 다시 시도할 수 있다', async () => {
  session.isOpen = false
  open('/login')
  await screen.findByLabelText('이메일')
  onlineManager.setOnline(false)
  broken['/api/auth/login'] = () => Promise.reject(new TypeError('offline'))
  await logIn('learner@example.com', PASSWORD)
  expect((await screen.findByRole('alert')).textContent).toContain('로그인하지 못했어요')
  expect([valueOf('이메일'), valueOf('비밀번호')]).toEqual(['learner@example.com', PASSWORD])
  onlineManager.setOnline(true)
  broken = {}
  await press('다시 시도')
  expect(await heading('홈')).toBeTruthy()
})

test('[API명세서 1-6] 연결이 끊긴 채 다른 앱에 다녀와도 넣던 목표가 남고, 저장하면 알린다', async () => {
  open('/goal')
  await type(SCORE, '700')
  onlineManager.setOnline(false)
  broken['/api/me'] = broken['/api/me/goal'] = () => Promise.reject(new TypeError('offline'))
  act(() => { focusManager.setFocused(false); focusManager.setFocused(true) })
  await act(() => new Promise((done) => setTimeout(done, 20)))
  focusManager.setFocused(undefined)
  expect(valueOf(SCORE)).toBe('700')
  await press('저장하기')
  expect((await screen.findByRole('alert')).textContent).toContain('저장하지 못했어요')
  expect(valueOf(SCORE)).toBe('700')
  // 제출 버튼이어야 고쳐 쓰고 Enter로도 보낸다
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '다시 시도' }).type).toBe('submit')
  onlineManager.setOnline(true)
  broken = {}
  await press('다시 시도')
  await vi.waitFor(() => expect(me.goal?.targetScore).toBe(700))
})

test('[화면설계 3-11] 연결이 끊긴 채 로그아웃하면 알리고, 이어지면 다시 시도할 수 있다', async () => {
  open('/me')
  await heading('내 정보')
  onlineManager.setOnline(false)
  broken['/api/auth/logout'] = () => Promise.reject(new TypeError('offline'))
  await press('로그아웃')
  expect((await screen.findByRole('alert')).textContent).toBe('로그아웃하지 못했어요')
  onlineManager.setOnline(true)
  broken = {}
  await press('다시 시도')
  expect(await heading('로그인')).toBeTruthy()
})

test.each([
  ['AI 글이 있으면 언제까지 볼 수 있는지도', 'l2', true],
  ['AI 글이 없으면 볼 수 있다는 말 없이', 'skipped', false],
  ['기본 분석만 있으면 볼 수 있다는 말 없이', 'noweak', false],
])('[D04] 끄고 저장하면 %s 알린다', async (_, scenario, hasAiAnalysis) => {
  startScenario(scenario)
  const { queryClient } = open('/me')
  await vi.waitFor(() => expect(queryClient.getQueryState(['analysis'])?.status).toBe('success'))
  fireEvent.click(await toggle())
  const notice = await screen.findByText(/기본 분석으로 보여 드려요/)
  expect(notice.textContent!.includes('마지막 AI 분석은')).toBe(hasAiAnalysis)
})

test('[D-095] 동의를 끈 뒤 지난 AI 글에는 끄기 전에 만든 글이라고 알린다', async () => {
  startScenario('l2')
  const { router } = open('/progress')
  await screen.findByText('AI 분석')
  expect(screen.queryByText('AI 분석을 끄기 전에 만든 글이에요')).toBeNull()
  await act(() => router.navigate('/me'))
  fireEvent.click(await toggle())
  await screen.findByText(/마지막 AI 분석은/)
  await act(() => router.navigate('/progress'))
  expect(await screen.findByText('AI 분석을 끄기 전에 만든 글이에요')).toBeTruthy()
  expect(screen.getByText('AI 분석')).toBeTruthy()
})

test('[D-098] 풀리기 1초 전까지 막고 정각에 푼다', async () => {
  session.isOpen = false
  broken['/api/auth/login'] = reply(429, 'TOO_MANY_ATTEMPTS', { 'Retry-After': '60' })
  open('/login')
  await screen.findByLabelText('이메일')
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  await logIn('learner@example.com', PASSWORD)
  await screen.findByRole('button', { name: '60초 뒤에 다시 할 수 있어요' })
  await act(() => vi.advanceTimersByTime(59_000))
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '1초 뒤에 다시 할 수 있어요' }).disabled).toBe(true)
  await act(() => vi.advanceTimersByTime(1_000))
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '로그인' }).disabled).toBe(false)
})
