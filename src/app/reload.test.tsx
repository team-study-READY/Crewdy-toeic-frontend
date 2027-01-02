import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createQueryClient } from './queryClient'
import { routes } from './routes'

const realFetch = globalThis.fetch
let me: Record<string, unknown>
let isLoggedOut: boolean
let answers: unknown[]

beforeEach(async () => {
  sessionStorage.clear()
  vi.resetModules()
  const { installMockServer } = await import('@/mocks/server')
  installMockServer(0)
  const mockFetch = globalThis.fetch
  me = { ...(await (await mockFetch('/api/me')).json()), goal: { targetScore: null, examDate: null, dailyCount: null } }
  isLoggedOut = false
  answers = []
  globalThis.fetch = async (input, init) => {
    const path = String(input)
    if (path === '/api/auth/login') isLoggedOut = false
    if (isLoggedOut) return Response.json({ code: 'UNAUTHENTICATED', message: '', fields: [] }, { status: 401 })
    if (path === '/api/me' || path === '/api/auth/login') return Response.json(me)
    if (path.endsWith('/answer')) answers.push(JSON.parse(String(init?.body)))
    return mockFetch(input, init)
  }
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  globalThis.fetch = realFetch
})

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const queryClient = createQueryClient(router)
  render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  )
  return router
}

/** 새로고침은 화면을 정리하지 않고 앱을 새로 켠다. 화면을 걷으며 지워진 것은 되돌려 놓는다 */
function reload(path: string) {
  const saved = sessionStorage.getItem('draft')
  cleanup()
  if (saved !== null) sessionStorage.setItem('draft', saved)
  return open(path)
}

const pick = async (index: number) => fireEvent.click((await screen.findAllByRole('radio'))[index]!)
const press = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }))
const checked = async () => (await screen.findAllByRole<HTMLInputElement>('radio')).findIndex((radio) => radio.checked)
async function logIn() {
  fireEvent.change(await screen.findByLabelText('이메일'), { target: { value: 'learner@example.com' } })
  fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'fake-password' } })
  await press('로그인')
}

test('새로고침해도 고르던 답이 남고, 저절로 보내지 않으며, 시간은 null이다', async () => {
  open('/study')
  await pick(1)
  reload('/study')
  expect(await checked()).toBe(1)
  reload('/study')
  expect(await checked()).toBe(1)
  expect(answers).toEqual([])
  await press(/^정답 확인/)
  await screen.findByRole('button', { name: /^다음 문제/ })
  expect(answers).toEqual([{ choice: 'B', elapsedMs: null }])
  expect(sessionStorage.length).toBe(0)
})

test('탭에는 문제, 날짜, 고른 답, 계정 번호, 화면 주소만 적는다', async () => {
  open('/study')
  await pick(1)
  const saved = JSON.parse(sessionStorage.getItem('draft')!)
  expect(saved).toEqual({
    accountId: me.accountId,
    path: '/study',
    draft: { question: expect.stringMatching(/^study-\d+$/), date: me.today, choice: 'B', resume: false },
  })
})

test('오답 복습도 새로고침하면 풀던 문제와 고른 답으로 돌아온다', async () => {
  vi.stubGlobal('location', new URL('http://localhost/reviews?state=l2'))
  const { startScenario } = await import('@/mocks/scenarios')
  startScenario('l2')
  open('/reviews')
  await press(/다시 풀기/)
  await pick(2)
  const sentence = screen.getByRole('heading', { level: 2 }).textContent
  reload('/reviews')
  expect(await checked()).toBe(2)
  expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(sentence)
  vi.unstubAllGlobals()
})

test('나가기를 누르거나 다른 주소를 열면 버린다', async () => {
  open('/study')
  await pick(1)
  await press(/나가기/)
  await screen.findByRole('heading', { name: '홈' })
  expect(sessionStorage.length).toBe(0)
  reload('/study')
  expect(await checked()).toBe(-1)

  await pick(1)
  const router = reload('/progress')
  expect(sessionStorage.length).toBe(0)
  await screen.findByRole('heading', { name: '내 학습 현황' })
  await act(() => router.navigate('/study'))
  expect(await checked()).toBe(-1)
})

test('새로고침하는 사이 다른 계정으로 바뀌었으면 앞사람의 답을 지운다', async () => {
  open('/study')
  await pick(1)
  me = { ...me, accountId: 99 }
  reload('/study')
  expect(await checked()).toBe(-1)
  expect(JSON.parse(sessionStorage.getItem('draft')!)).toMatchObject({ accountId: 99, draft: { choice: null } })
})

test('로그아웃하면 탭에 둔 답도 지운다', async () => {
  open('/study')
  await pick(1)
  const saved = sessionStorage.getItem('draft')!
  cleanup()
  // 답이 남은 채 로그아웃하는 때를 만든다
  sessionStorage.setItem('draft', JSON.stringify({ ...JSON.parse(saved), path: '/me' }))
  open('/me')
  await screen.findByRole('heading', { name: '내 정보' })
  expect(sessionStorage.length).toBe(1)
  await press('로그아웃')
  await screen.findByRole('heading', { name: '로그인' })
  expect(sessionStorage.length).toBe(0)
})

test.each([
  ['같은 계정이면 남는다', 0, 1],
  ['다른 계정이면 지운다', 1, -1],
])('로그인이 끝난 화면에서 새로고침한 뒤 로그인: %s', async (_, added, expected) => {
  open('/study')
  await pick(1)
  isLoggedOut = true
  await press(/^정답 확인/)
  await screen.findByRole('heading', { name: '로그인' })
  const router = reload('/login')
  me = { ...me, accountId: Number(me.accountId) + added }
  await logIn()
  await screen.findByRole('heading', { name: '홈' })
  await act(() => router.navigate('/study'))
  expect(await checked()).toBe(expected)
})

test('새로고침하는 사이 날짜가 바뀌었으면 알리고 지운다', async () => {
  open('/study')
  await pick(1)
  me = { ...me, today: '2027-01-14' }
  reload('/study')
  expect(await screen.findByRole('heading', { name: '날짜가 바뀌었어요' })).toBeTruthy()
  expect(sessionStorage.length).toBe(0)
})

test.each(['{깨진 글', '"글자"', '{"path":"/study"}'])('탭에 둔 것이 깨졌으면 없던 것으로 한다: %s', async (broken) => {
  sessionStorage.setItem('draft', broken)
  open('/study')
  expect(await checked()).toBe(-1)
})

test('탭에 답을 적을 수 없어도 문제를 풀 수 있다', async () => {
  for (const name of ['getItem', 'setItem', 'removeItem'] as const) {
    const real = Storage.prototype[name] as (...args: string[]) => string | null
    vi.spyOn(Storage.prototype, name).mockImplementation(function (this: Storage, ...args: string[]) {
      if (args[0] === 'draft') throw new DOMException('막힘', 'SecurityError')
      return real.apply(this, args)
    } as never)
  }
  open('/study')
  await pick(1)
  await press(/^정답 확인/)
  expect(await screen.findByRole('button', { name: /^다음 문제/ })).toBeTruthy()
})
