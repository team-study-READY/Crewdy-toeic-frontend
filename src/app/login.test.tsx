import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createQueryClient } from './queryClient'
import { routes } from './routes'

const realFetch = globalThis.fetch
/** 가짜 서버의 답을 바꿔 준다. null이면 가짜 서버가 그대로 답한다 */
let intercept: (path: string, init?: RequestInit) => Response | null
let sent: { path: string; body: unknown }[]
let me: Record<string, unknown>

const reply = (status: number, code: string) => Response.json({ code, message: '', fields: [] }, { status })
const loggedOut = () => reply(401, 'UNAUTHENTICATED')
const logOut = () => { intercept = () => loggedOut() }
const logInAs = (change: Record<string, unknown> = {}) => {
  me = { ...me, ...change }
  intercept = (path) => (path === '/api/me' || path === '/api/auth/login' ? Response.json(me) : null)
}

beforeEach(async () => {
  sessionStorage.clear()
  // jsdom에 없을 때만 채운다
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false }
  vi.resetModules()
  const { installMockServer } = await import('@/mocks/server')
  installMockServer(0)
  const mockFetch = globalThis.fetch
  me = await (await mockFetch('/api/me')).json()
  me.goal = { targetScore: null, examDate: null, dailyCount: null }
  sent = []
  logInAs()
  globalThis.fetch = async (input, init) => {
    sent.push({ path: String(input), body: init?.body ? JSON.parse(String(init.body)) : null })
    return intercept(String(input), init) ?? mockFetch(input, init)
  }
})
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
})

function open(path: string, state?: unknown) {
  const [pathname, search] = path.split('?')
  const router = createMemoryRouter(routes, { initialEntries: ['/goal', { pathname, search: search ? `?${search}` : '', state }] })
  const navigate = vi.spyOn(router, 'navigate')
  const queryClient = createQueryClient(router)
  // 개발할 때처럼 StrictMode로 연다. effect가 두 번 돌아도 답이 남아야 한다
  render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  )
  return { router, navigate, queryClient }
}

const pick = async (index: number) => fireEvent.click((await screen.findAllByRole('radio'))[index]!)
const press = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }))
const checked = async () => (await screen.findAllByRole<HTMLInputElement>('radio')).findIndex((radio) => radio.checked)
const loginScreen = () => screen.findByRole('heading', { name: '로그인' })
/** 로그인 화면의 양식을 채우고 누른다. 답은 intercept가 정한다 */
async function submitLogin() {
  fireEvent.change(await screen.findByLabelText('이메일'), { target: { value: 'learner@example.com' } })
  fireEvent.change(screen.getByLabelText('비밀번호'), { target: { value: 'fake-password' } })
  await press('로그인')
}
const answerOf = (path: RegExp) => sent.filter((one) => path.test(one.path)).at(-1)?.body

/** 답을 고르고 [정답 확인]을 눌렀더니 로그인이 끝나 있었다 */
async function expireWhileSolving(index = 1) {
  await pick(index)
  logOut()
  await press(/^정답 확인/)
  await loginScreen()
}

test('[API명세서 1-6] 여러 요청이 함께 401이어도 로그인 화면으로 한 번만 가고 되풀이하지 않는다', async () => {
  const { router, navigate, queryClient } = open('/progress')
  await screen.findByRole('heading', { name: '내 학습 현황' })
  await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0))
  logOut()
  sent = []
  await act(() => queryClient.invalidateQueries())
  await loginScreen()
  expect(sent.length).toBeGreaterThan(1)
  expect(navigate).toHaveBeenCalledTimes(1)

  sent = []
  await submitLogin()
  expect((await screen.findByRole('alert')).textContent).toContain('로그인하지 못했어요')
  expect(sent.map(({ path }) => path)).toEqual(['/api/auth/login'])
  expect(navigate).toHaveBeenCalledTimes(1)
  expect(router.state.location.pathname).toBe('/login')
})

test('[API명세서 1-6] 처음부터 로그인하지 않았으면 로그인 화면이 보이고, 로그인하면 열려던 화면으로 간다', async () => {
  logOut()
  const alerts = vi.fn()
  const observer = new MutationObserver(() => screen.queryByRole('alert') && alerts())
  observer.observe(document.body, { childList: true, subtree: true })
  const { router } = open('/progress?tab=1')
  await loginScreen()
  observer.disconnect()
  expect(screen.queryByText(/보던 화면으로/)).toBeNull()
  expect(alerts).not.toHaveBeenCalled()
  expect(router.state.location.search).toBe('')
  logInAs()
  await submitLogin()
  expect(await screen.findByRole('heading', { name: '내 학습 현황' })).toBeTruthy()
  expect(router.state.location.search).toBe('?tab=1')
})

test('[#168] 주소가 먼저 바뀌고 화면이 늦게 바뀌어도 그동안 오류 화면을 보이지 않는다', async () => {
  logOut()
  const router = createMemoryRouter(routes, { initialEntries: ['/progress'] })
  // 주소는 이미 /login이라 다시 보내지 않는데 화면은 아직 /progress인 때
  const moved = createMemoryRouter(routes, { initialEntries: ['/login'] })
  const queryClient = createQueryClient(moved)
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>)
  await vi.waitFor(() => expect(queryClient.getQueryState(['me'])?.status).toBe('error'))
  await act(() => new Promise((done) => setTimeout(done, 50)))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('status')).toBeTruthy()
})

test('[API명세서 1-6] 오늘의 학습: 같은 계정이면 고르던 답이 남고, 저절로 보내지 않으며, 시간은 null이다', async () => {
  const { router } = open('/study')
  await expireWhileSolving()
  sent = []
  logInAs()
  await submitLogin()
  expect(await checked()).toBe(1)
  expect(router.state.location.pathname).toBe('/study')
  expect(answerOf(/answer$/)).toBeUndefined()

  // 다시 고르기 전에 또 끊겨도 남는다
  logOut()
  await press(/^정답 확인/)
  await loginScreen()
  logInAs()
  await submitLogin()
  expect(await checked()).toBe(1)

  await press(/^정답 확인/)
  await press(/^다음 문제/)
  expect(answerOf(/answer$/)).toEqual({ choice: 'B', elapsedMs: null })
  expect(await checked()).toBe(-1)
  await pick(0)
  await press(/^정답 확인/)
  await screen.findByRole('button', { name: /^다음 문제/ })
  expect(answerOf(/answer$/)).toEqual({ choice: 'A', elapsedMs: expect.any(Number) })
})

test('[API명세서 1-6] 로그인 화면에 오래 있어도 고르던 답이 남는다', async () => {
  const { queryClient } = open('/study')
  await expireWhileSolving()
  expect(queryClient.getQueryCache().find({ queryKey: ['draft'] })?.gcTime).toBe(Infinity)
})

test('[FR-LRN-002] 로그인이 끝난 것이 아니라 스스로 나갔으면 고르던 답을 되살리지 않는다', async () => {
  const { router } = open('/study')
  await pick(1)
  await press(/나가기/)
  await screen.findByRole('heading', { name: '홈' })
  await act(() => router.navigate('/study'))
  expect(await checked()).toBe(-1)
})

test('[FR-LRN-002] 답을 고르고 나간 뒤 다른 화면에서 로그인이 끝나도 되살리지 않는다', async () => {
  const { router, queryClient } = open('/study')
  await pick(1)
  await press(/나가기/)
  await screen.findByRole('heading', { name: '홈' })
  logOut()
  await act(() => queryClient.invalidateQueries())
  await loginScreen()
  logInAs()
  await submitLogin()
  await screen.findByRole('heading', { name: '홈' })
  await act(() => router.navigate('/study'))
  expect(await checked()).toBe(-1)
})

test('[API명세서 1-6] 답을 고르던 중 다른 조회가 401이어도 고르던 답이 남는다', async () => {
  const { queryClient } = open('/study')
  await pick(2)
  logOut()
  await act(() => queryClient.invalidateQueries())
  await loginScreen()
  logInAs()
  await submitLogin()
  expect(await checked()).toBe(2)
})

test('[#168] 채점한 뒤에 로그인이 끝났으면 남은 답이 없어, 날짜가 바뀌어도 알리지 않는다', async () => {
  const { queryClient } = open('/study')
  await pick(1)
  await press(/^정답 확인/)
  await screen.findByRole('button', { name: /^다음 문제/ })
  logOut()
  await act(() => queryClient.invalidateQueries())
  await loginScreen()
  logInAs({ today: '2027-01-14' })
  await submitLogin()
  expect(await screen.findByRole('heading', { name: '문제 풀이' })).toBeTruthy()
})

test('[#168 보안] 로그인이 끝난 뒤 뒤로 가기를 눌러도 앞사람의 조회 결과가 보이지 않는다', async () => {
  const { router, queryClient } = open('/progress')
  await screen.findByRole('heading', { name: '내 학습 현황' })
  logOut()
  await act(() => queryClient.invalidateQueries())
  await loginScreen()
  expect(queryClient.getQueryData(['me'])).toBeUndefined()
  expect(queryClient.getQueryData(['progress'])).toBeUndefined()

  // 뒤로 간 화면은 서버가 답하기 전까지 아무것도 보이지 않는다
  await act(() => router.navigate(-1))
  expect(screen.queryByRole('heading', { name: '목표 설정' })).toBeNull()
  await loginScreen()
  expect(router.state.location.state).toEqual({ from: '/goal', accountId: 1 })
})

test('[#168 보안] 다른 탭에서 계정이 바뀌면 401이 없어도 앞사람의 것을 지우고 화면을 새로 연다', async () => {
  const { queryClient } = open('/study')
  await pick(1)
  logInAs({ accountId: 2 })
  const loggedIn = intercept
  intercept = (path) => loggedIn(path) ?? reply(500, 'INTERNAL_ERROR')
  await act(() => queryClient.invalidateQueries({ queryKey: ['me'] }))
  // 새 사람의 세트를 받지 못했다. 앞사람의 문제와 답이 남아 있으면 안 된다
  expect(await screen.findByRole('button', { name: '다시 시도' })).toBeTruthy()
  expect(screen.queryAllByRole('radio')).toEqual([])
  expect(queryClient.getQueryData(['draft'])).toBeUndefined()
})

test('[#168 보안] 채점한 뒤에 계정이 바뀌면 앞사람의 채점을 들고 있지 않고 화면을 새로 연다', async () => {
  const { queryClient } = open('/study')
  await pick(1)
  await press(/^정답 확인/)
  expect(await screen.findByText('해설')).toBeTruthy()
  logInAs({ accountId: 2 })
  await act(() => queryClient.invalidateQueries({ queryKey: ['me'] }))
  expect(await screen.findByRole('button', { name: /^정답 확인/ })).toBeTruthy()
  expect(screen.queryByText('해설')).toBeNull()
})

test('[#168 보안] 계정이 바뀐 채 목표를 저장해도 앞사람의 것을 지운다', async () => {
  const { queryClient } = open('/goal')
  await screen.findByRole('heading', { name: '목표 설정' })
  queryClient.setQueryData(['progress'], '앞사람의 현황')
  const loggedIn = intercept
  intercept = (path) => (path === '/api/me/goal' ? Response.json({ ...me, accountId: 2 }) : path === '/api/me/progress' ? reply(500, 'INTERNAL_ERROR') : loggedIn(path))
  await press('저장하기')
  await vi.waitFor(() => expect(sent.some(({ path }) => path === '/api/me/goal')).toBe(true))
  await vi.waitFor(() => expect(queryClient.getQueryData(['progress'])).toBeUndefined())
})

test('[API명세서 1-6] 다른 계정이면 앞사람의 조회 결과와 고르던 답을 지우고 첫 화면으로 간다', async () => {
  const { router, queryClient } = open('/study')
  await expireWhileSolving()
  logInAs({ accountId: 2, name: '다른사람' })
  // 새 사람의 응답이 오기 전에 앞사람의 것이 보이는지 본다
  const answer = intercept
  intercept = (path) => answer(path) ?? reply(500, 'INTERNAL_ERROR')
  await submitLogin()
  expect(await screen.findByText(/다른사람님/)).toBeTruthy()
  expect(router.state.location.pathname).toBe('/')
  expect(queryClient.getQueryData(['draft'])).toBeUndefined()
  expect(queryClient.getQueryData(['study', 'today'])).toBeUndefined()

  intercept = answer
  await act(() => router.navigate('/study'))
  expect(await checked()).toBe(-1)
})

test('[#168] 같은 계정이어도 날짜가 바뀌었으면 답을 버리고 알린다', async () => {
  const { router, queryClient } = open('/study')
  await expireWhileSolving()
  logInAs({ today: '2027-01-14' })
  await submitLogin()
  expect(await screen.findByRole('heading', { name: '날짜가 바뀌었어요' })).toBeTruthy()
  expect(queryClient.getQueryData(['draft'])).toBeUndefined()
  await press('계속하기')
  expect(await checked()).toBe(-1)
  expect(router.state.location.pathname).toBe('/study')
})

test('[#168] 고르던 답이 없으면 날짜가 바뀌어도 바로 보던 화면으로 간다', async () => {
  const { queryClient } = open('/progress')
  await screen.findByRole('heading', { name: '내 학습 현황' })
  logOut()
  await act(() => queryClient.invalidateQueries())
  await loginScreen()
  logInAs({ today: '2027-01-14' })
  await submitLogin()
  expect(await screen.findByRole('heading', { name: '내 학습 현황' })).toBeTruthy()
})

test('[#168] 같은 날이어도 그 문제가 세트에서 빠졌으면 다른 문제에 답을 넣지 않는다', async () => {
  open('/study')
  await expireWhileSolving()
  logInAs()
  const mockSet = await (await globalThis.fetch('/api/study/today', { method: 'POST' })).json()
  mockSet.items[0].excluded = true
  const answer = intercept
  intercept = (path) => (path === '/api/study/today' ? Response.json(mockSet) : answer(path))
  await submitLogin()
  expect(await checked()).toBe(-1)
})

test('[#168] 풀던 마지막 문제를 다른 곳에서 이미 풀었으면 답을 지우고 결과로 간다', async () => {
  const { router, queryClient } = open('/study')
  await expireWhileSolving()
  logInAs()
  const set = await (await globalThis.fetch('/api/study/today', { method: 'POST' })).json()
  const answered = { ...set, items: set.items.map((item: object) => ({ ...item, excluded: false, result: { answerId: 1, choice: 'A', correct: true, answer: 'A', type: '시제', cause: null } })) }
  const answer = intercept
  intercept = (path) => (path === '/api/study/today' ? Response.json(answered) : answer(path))
  await submitLogin()
  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/study/result'))
  expect(queryClient.getQueryData(['draft'])).toBeUndefined()
})

test('[API명세서 3-2] 고르지 않고 스스로 나간 뒤 로그인이 끝났으면 다시 연 문제의 시간을 잰다', async () => {
  const { router, queryClient } = open('/study')
  await screen.findAllByRole('radio')
  await press(/나가기/)
  await screen.findByRole('heading', { name: '홈' })
  logOut()
  await act(() => queryClient.invalidateQueries())
  await loginScreen()
  logInAs()
  await submitLogin()
  await screen.findByRole('heading', { name: '홈' })
  await act(() => router.navigate('/study'))
  await pick(1)
  await press(/^정답 확인/)
  await screen.findByRole('button', { name: /^다음 문제/ })
  expect(answerOf(/answer$/)).toEqual({ choice: 'B', elapsedMs: expect.any(Number) })
})

test('[API명세서 1-6] 어휘: 풀던 단어와 고르던 답이 돌아온다', async () => {
  open('/words')
  await press(/뜻 고르기 .*시작/)
  const word = (await screen.findByRole('region', { name: '뜻 고르기' })).querySelector('h2')!.textContent
  await expireWhileSolving()
  logInAs()
  await submitLogin()
  expect(await checked()).toBe(1)
  expect(screen.getByRole('heading', { name: word })).toBeTruthy()
  await press(/^정답 확인/)
  await screen.findByRole('button', { name: /^다음 단어/ })
  expect(answerOf(/answer$/)).toEqual({ choice: 'B', elapsedMs: null })
})

test('[#168] 어휘를 풀다가 자정을 넘기면 답을 버리고 알린 뒤 카드부터 보인다', async () => {
  const { queryClient } = open('/words')
  await press(/뜻 고르기 .*시작/)
  await expireWhileSolving()
  logInAs({ today: '2027-01-14' })
  await submitLogin()
  expect(await screen.findByRole('heading', { name: '날짜가 바뀌었어요' })).toBeTruthy()
  expect(queryClient.getQueryData(['draft'])).toBeUndefined()
  await press('계속하기')
  await press(/뜻 고르기 .*시작/)
  expect(await checked()).toBe(-1)
})

test('[#168] 어휘: 풀던 단어를 다른 곳에서 이미 풀었으면 답을 지우고 카드부터 보인다', async () => {
  const { queryClient } = open('/words')
  await press(/뜻 고르기 .*시작/)
  await expireWhileSolving()
  logInAs()
  const { items } = await (await globalThis.fetch('/api/words/today', { method: 'POST' })).json()
  await globalThis.fetch(`/api/words/items/${items[0].itemId}/answer`, { method: 'POST', body: JSON.stringify({ choice: 'A', elapsedMs: null }) })
  await submitLogin()
  expect(await screen.findByRole('button', { name: /이어 풀기/ })).toBeTruthy()
  expect(screen.queryAllByRole('radio')).toEqual([])
  expect(queryClient.getQueryData(['draft'])).toBeUndefined()
})

const reviewItem = (reviewId: number, round: number) => ({
  reviewId, round, part: 5, group: null, sentence: `가짜 문장 ${reviewId} -------.`, choices: { A: 'a', B: 'b', C: 'c', D: 'd' }, nextReviewDate: '2027-01-13',
})

test.each([
  ['오늘의 학습', '/study', null, {}],
  ['어휘', '/words', /뜻 고르기 .*시작/, {}],
  ['오답 복습', '/reviews', /오늘 복습 다시 풀기/, { round: 1 }],
])('[API명세서 3-2] %s: 답을 고르기 전에 로그인이 끝났어도 돌아와서 낸 답의 시간은 null이다', async (_, path, start, extra) => {
  const logIn = () => {
    logInAs()
    const loggedIn = intercept
    intercept = (path) => (path === '/api/reviews/today' ? Response.json({ items: [reviewItem(7, 1), reviewItem(8, 1)], restCount: 0 }) : loggedIn(path))
  }
  logIn()
  const { queryClient } = open(path)
  if (start) await press(start)
  await screen.findAllByRole('radio')
  logOut()
  await act(() => queryClient.invalidateQueries())
  await loginScreen()
  logIn()
  await submitLogin()
  expect(await checked()).toBe(-1)
  await pick(1)
  await press(/^정답 확인/)
  // 복습 목록은 테스트가 만든 것이라 가짜 서버가 채점하지 못한다
  if (path !== '/reviews') await screen.findByRole('button', { name: /^다음/ })
  await vi.waitFor(() => expect(answerOf(/answer$/)).toEqual({ ...extra, choice: 'B', elapsedMs: null }))
})

test('[#168] 답을 고르기 전이었으면 날짜가 바뀌어도 지운 답이 있다고 알리지 않는다', async () => {
  const { queryClient } = open('/study')
  await screen.findAllByRole('radio')
  logOut()
  await act(() => queryClient.invalidateQueries())
  await loginScreen()
  logInAs({ today: '2027-01-14' })
  await submitLogin()
  expect(await checked()).toBe(-1)
  // 새 날의 문제라 처음부터 잰다
  await pick(1)
  await press(/^정답 확인/)
  await screen.findByRole('button', { name: /^다음 문제/ })
  expect(answerOf(/answer$/)).toEqual({ choice: 'B', elapsedMs: expect.any(Number) })
})

test.each([
  ['같은 회차면 풀던 문제와 고르던 답이 돌아온다', 1, true, '2027-01-13'],
  ['자정이 지나도 같은 문제면 돌아온다 (4-2)', 1, true, '2027-01-14'],
  ['회차가 바뀌었으면 목록을 보이고 알린다', 2, false, '2027-01-13'],
])('[API명세서 1-6] 오답 복습: %s', async (_, round, resumed, today) => {
  const list = (now: number) => Response.json({ items: now === 0 ? [reviewItem(8, 1), reviewItem(7, 1)] : [reviewItem(7, now), reviewItem(8, 1)], restCount: 0 })
  const loggedIn = intercept
  intercept = (path) => (path === '/api/reviews/today' ? list(1) : loggedIn(path))
  const { router, queryClient } = open('/reviews')
  await press(/오늘 복습 다시 풀기/)
  await expireWhileSolving()
  logInAs({ today })
  const loggedInAgain = intercept
  // 순서가 바뀌어 와도 풀던 문제부터 연다
  intercept = (path) => (path === '/api/reviews/today' ? list(resumed ? 0 : round) : loggedInAgain(path))
  await submitLogin()
  if (!resumed) {
    expect(await screen.findByText(/복습 목록을 새로 불러왔어요/)).toBeTruthy()
    // 나갔다 다시 열면 같은 안내가 되풀이되지 않는다
    expect(queryClient.getQueryData(['draft'])).toBeUndefined()
    await act(() => router.navigate('/'))
    await screen.findByRole('heading', { name: '홈' })
    await act(() => router.navigate('/reviews'))
    await screen.findByRole('button', { name: /오늘 복습 다시 풀기/ })
    expect(screen.queryByText(/복습 목록을 새로 불러왔어요/)).toBeNull()
    await press(/오늘 복습 다시 풀기/)
    expect(await checked()).toBe(-1)
    return
  }
  expect(await checked()).toBe(1)
  expect(screen.getByRole('heading', { name: /가짜 문장 7/ })).toBeTruthy()
  await press(/^정답 확인/)
  await vi.waitFor(() => expect(answerOf(/answer$/)).toEqual({ round: 1, choice: 'B', elapsedMs: null }))
})

test.each([
  ['LEARNER', '/progress', '/progress'],
  ['LEARNER', '/admin/questions', '/'],
  ['LEARNER', '/nowhere', '/'],
  ['LEARNER', '/login', '/'],
  ['LEARNER', 'https://example.com/progress', '/'],
  ['LEARNER', '//example.com/progress', '/'],
  ['LEARNER', '/\\example.com', '/'],
  ['LEARNER', '/%2F%2Fexample.com', '/'],
  ['LEARNER', 'javascript:alert(1)', '/'],
  ['CONTENT_ADMIN', '/admin/questions?page=1', '/admin/questions'],
  ['CONTENT_ADMIN', '/progress', '/admin/questions'],
])('[#168] %s가 %s에서 돌아오면 %s로 간다', async (role, from, to) => {
  logOut()
  const { router } = open('/login', { from, accountId: 1 })
  await loginScreen()
  logInAs({ role })
  await submitLogin()
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(to))
})

test('[API명세서 1-6] 모르는 code의 401도 로그인 화면으로 보낸다', async () => {
  intercept = () => new Response('', { status: 401 })
  open('/progress')
  expect(await loginScreen()).toBeTruthy()
})

test('[D-096] 목표를 정하지 않은 학습자는 보던 화면이 있어도 목표 설정으로 간다', async () => {
  logOut()
  const { router } = open('/login', { from: '/progress', accountId: 1 })
  await loginScreen()
  logInAs({ goal: null })
  await submitLogin()
  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/goal'))
})

test('[#188 U5] 목표를 정하지 않은 학습자의 첫 화면은 목표 설정이다', async () => {
  logOut()
  open('/login')
  await loginScreen()
  logInAs({ goal: null })
  await submitLogin()
  expect(await screen.findByRole('heading', { name: '목표 설정' })).toBeTruthy()
})

test('[API명세서 1-6] LOGIN_FAILED와 다른 오류는 로그인 화면으로 보내지 않는다', async () => {
  const loggedIn = intercept
  intercept = (path) => (path === '/api/me/progress' ? reply(401, 'LOGIN_FAILED') : loggedIn(path))
  const { router, navigate } = open('/progress')
  await screen.findAllByRole('alert')
  expect(navigate).not.toHaveBeenCalled()
  expect(router.state.location.pathname).toBe('/progress')
})

test('[화면설계 4장] 로그인하다 끊기면 알리고 다시 누를 수 있다', async () => {
  intercept = () => reply(500, 'INTERNAL_ERROR')
  open('/login')
  await submitLogin()
  expect((await screen.findByRole('alert')).textContent).toContain('로그인하지 못했어요')
  expect(screen.getByLabelText<HTMLInputElement>('이메일').value).toBe('learner@example.com')
  expect(screen.getByLabelText<HTMLInputElement>('비밀번호').value).toBe('fake-password')
  logInAs()
  await press('다시 시도')
  expect(await screen.findByRole('heading', { name: '홈' })).toBeTruthy()
})

test('[D-096] 로그인한 사람이 로그인 주소를 열면 역할별 첫 화면으로 보낸다', async () => {
  logInAs({ role: 'CONTENT_ADMIN' })
  const { router } = open('/login')
  expect(await screen.findByRole('heading', { name: '문제 목록' })).toBeTruthy()
  expect(router.state.location.pathname).toBe('/admin/questions')
})

test('[#171] 다른 곳에서 다시 로그인하고 뒤로 와도 날짜가 바뀌어 지운 답을 알린다', async () => {
  const { router, queryClient } = open('/study')
  await expireWhileSolving()
  logInAs({ today: '2027-01-14' })
  await act(() => router.navigate('/study'))
  expect(await screen.findByRole('heading', { name: '날짜가 바뀌었어요' })).toBe(document.activeElement)
  expect(queryClient.getQueryData(['draft'])).toBeUndefined()
  await press('계속하기')
  expect(await checked()).toBe(-1)
})

test('[화면설계 3-10] 쓰던 중에 끝났을 때만 보던 화면으로 돌아간다고 알린다', async () => {
  logOut()
  open('/login')
  await loginScreen()
  expect(screen.queryByText(/보던 화면으로 돌아가요/)).toBeNull()
  cleanup()
  logInAs()
  open('/study')
  await expireWhileSolving()
  expect(screen.getByText('다시 로그인해 주세요. 보던 화면으로 돌아가요')).toBeTruthy()
})
