import { focusManager, onlineManager, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createQueryClient } from './queryClient'
import { routes } from './routes'

const realFetch = globalThis.fetch
const PASSWORD = 'fake password 1'
const EMAIL = 'new@example.com'
/** 여기 넣은 요청은 가짜 서버 대신 이 답을 준다. 예: 'POST /api/auth/signup' */
let broken: Record<string, () => Response | Promise<Response>>
let sent: { request: string; body: Record<string, unknown> | null }[]
let me: { role: string; name: string; aiConsent: boolean; goal: unknown }
let session: { isOpen: boolean }

beforeEach(async () => {
  vi.resetModules()
  const { installMockServer } = await import('@/mocks/server')
  installMockServer(0)
  me = (await import('@/mocks/account')).me
  session = (await import('@/mocks/auth')).session
  session.isOpen = false
  broken = {}
  sent = []
  vi.spyOn(console, 'info').mockImplementation(() => {})
  const mockFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const request = `${init?.method ?? 'GET'} ${input}`
    sent.push({ request, body: init?.body ? JSON.parse(String(init.body)) : null })
    return broken[request]?.() ?? mockFetch(input, init)
  }
})
afterEach(() => {
  cleanup()
  onlineManager.setOnline(true)
  focusManager.setFocused(undefined)
  vi.useRealTimers()
  vi.restoreAllMocks()
  globalThis.fetch = realFetch
})

const reply = (status: number, code: string, { fields = [] as string[], headers = {} } = {}) => () =>
  Response.json({ code, message: '', fields: fields.map((name) => ({ name, message: `${name} 이유` })) }, { status, headers })
const cut = () => Promise.reject(new TypeError('offline'))

function open(path: string, state?: unknown) {
  const router = createMemoryRouter(routes, { initialEntries: [{ pathname: path, state }] })
  const queryClient = createQueryClient(router)
  render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  )
  return { router, queryClient }
}
const press = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }))
const follow = async (name: string) => fireEvent.click(await screen.findByRole('link', { name }))
const button = (name: string | RegExp) => screen.findByRole<HTMLButtonElement>('button', { name })
const input = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label)
const type = async (label: string | RegExp, value: string) => fireEvent.change(await screen.findByLabelText(label), { target: { value } })
const check = async (name: RegExp) => fireEvent.click(await screen.findByRole('checkbox', { name }))
const postsOf = (path: string) => sent.filter(({ request }) => request === path)
/** 메일 앱에 다녀온다. 열린 조회를 다시 부른다 */
const comeBack = () => act(async () => { focusManager.setFocused(false); focusManager.setFocused(true) })
const alerts = () => screen.queryAllByRole('alert').map(({ textContent }) => textContent)
/** 버튼이 막혀도 Enter로는 낼 수 있다. 요청이 나갈 틈을 준 뒤에 센다 */
const submitAgain = (label: string) =>
  act(async () => {
    fireEvent.submit(input(label).form!)
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
const CODE = '인증번호 6자리'
const NAME = /^이름/
const PW = /^비밀번호 \(10~64자\)$/

async function agree() {
  await check(/개인정보/)
  await check(/만 18세/)
}
async function toStep2(email = EMAIL) {
  await agree()
  await type('이메일', email)
  await press('인증번호 받기')
  await screen.findByLabelText(CODE)
}
async function fill({ code = '123456', name = ' 새토익 ', password = PASSWORD } = {}) {
  await type(CODE, code)
  await type(NAME, name)
  await type(PW, password)
}

test('[FR-ACC-001] 가입하면 로그인된 채 목표 설정으로 간다. 읽은 글의 버전과 선택 동의를 보낸다', async () => {
  const { router, queryClient } = open('/login')
  await follow('가입하기')
  await toStep2(` ${EMAIL} `)
  expect(postsOf('POST /api/auth/email-codes')[0]!.body).toEqual({ email: EMAIL, consentVersion: '2026-12-v1' })
  expect(screen.getByText(/이미 가입했다면 안내 메일이 가요/)).toBeTruthy()
  await fill({ code: ' 123 456 ' })
  await press('가입하기')
  expect(await screen.findByRole('heading', { name: '목표 설정' })).toBeTruthy()
  expect(postsOf('POST /api/auth/signup').map(({ body }) => body)).toEqual([
    { name: '새토익', email: EMAIL, password: PASSWORD, emailCode: '123456', consentVersion: '2026-12-v1', aiConsent: false },
  ])
  expect([me.name, me.aiConsent, me.goal]).toEqual(['새토익', false, null])
  // 비밀번호와 번호가 주소, 저장소, 조회 결과, 요청 기록에 남지 않는다
  await vi.waitFor(() => expect(queryClient.getMutationCache().getAll()).toEqual([]))
  const left = JSON.stringify([router.state.location, { ...localStorage }, { ...sessionStorage }, queryClient.getQueryCache().getAll().map(({ state }) => state.data)])
  for (const secret of [PASSWORD, '123456']) expect(left).not.toContain(secret)
})

test('[D-048] AI 분석은 꺼진 채 시작하고, 체크하면 켠 것으로 보낸다', async () => {
  open('/signup')
  expect((await screen.findAllByRole<HTMLInputElement>('checkbox')).map(({ checked }) => checked)).toEqual([false, false, false])
  await check(/AI가 내 학습 결과/)
  await toStep2()
  await fill()
  await press('가입하기')
  await screen.findByRole('heading', { name: '목표 설정' })
  expect(me.aiConsent).toBe(true)
})

test('[화면설계 3-10] 필수 동의나 이메일이 빠지면 보내지 않고 그 아래에 알린다', async () => {
  open('/signup')
  await screen.findAllByRole('checkbox')
  for (const name of ['인증번호 받기', '받은 번호가 있어요']) {
    await press(name)
    for (const text of ['동의해야 가입할 수 있어요', '만 18세 이상만 가입할 수 있어요', '이메일을 넣어 주세요.']) expect(screen.getByText(text)).toBeTruthy()
  }
  await agree()
  await type('이메일', 'learner')
  await press('인증번호 받기')
  expect(screen.getByText('이메일 형식이 아니에요.')).toBeTruthy()
  expect(screen.queryByText('동의해야 가입할 수 있어요')).toBeNull()
  expect(postsOf('POST /api/auth/email-codes')).toEqual([])
})

test('[화면설계 3-10] 동의의 글을 불러오지 못하면 막고, 다시 불러올 수 있다', async () => {
  broken['GET /api/auth/consent'] = reply(500, 'INTERNAL_ERROR')
  open('/signup')
  await screen.findByText('불러오지 못했어요')
  expect([(await button('인증번호 받기')).disabled, (await button('받은 번호가 있어요')).disabled]).toEqual([true, true])
  broken = {}
  await press('다시 시도')
  await screen.findAllByRole('checkbox')
  expect((await button('인증번호 받기')).disabled).toBe(false)
})

test.each([
  ['번호 5자리', { code: '12345' }, CODE],
  ['공백뿐인 이름', { name: '  ' }, NAME],
  ['보이지 않는 글자뿐인 이름', { name: '\u200b\u3164' }, NAME],
  ['31자 이름', { name: '가'.repeat(31) }, NAME],
  ['9자 비밀번호', { password: 'a'.repeat(9) }, PW],
  ['65자 비밀번호', { password: 'a'.repeat(65) }, PW],
])('[D-097] %s이면 보내지 않고 그 칸 아래에 알린다', async (_, wrong, label) => {
  open('/signup')
  await toStep2()
  await fill(wrong)
  await press('가입하기')
  expect([CODE, NAME, PW].filter((one) => input(one).getAttribute('aria-invalid') === 'true')).toEqual([label])
  expect(postsOf('POST /api/auth/signup')).toEqual([])
})

test.each([['30자 이름과 10자 비밀번호', '가'.repeat(30), ' 23456789 '], ['이모지 30자 이름', '😀'.repeat(30), PASSWORD], ['64자 비밀번호', '김', '😀'.repeat(64)]])('[D-097] %s는 그대로 보낸다', async (_, name, password) => {
  open('/signup')
  await toStep2()
  await fill({ name, password })
  await press('가입하기')
  await screen.findByRole('heading', { name: '목표 설정' })
  expect(postsOf('POST /api/auth/signup')[0]!.body).toMatchObject({ name, password })
})

test.each([
  ['INVALID_EMAIL_CODE', /맞지 않아요/],
  ['EXPIRED_EMAIL_CODE', /만료됐어요/],
])('[API명세서 1-6] %s: 번호 칸 아래에 알리고 다른 칸은 그대로 둔다', async (code, text) => {
  broken['POST /api/auth/signup'] = reply(400, code)
  open('/signup')
  await toStep2()
  await fill()
  await press('가입하기')
  expect(await screen.findByText(text)).toBeTruthy()
  expect(input(CODE).getAttribute('aria-invalid')).toBe('true')
  expect([input(NAME).value, input(PW).value]).toEqual([' 새토익 ', PASSWORD])
  expect(await button(/^다시 받기/)).toBeTruthy()
})

test('[D-097] 남은 시간을 세고, 1분 뒤에 다시 받으면 전의 번호를 비운다', async () => {
  open('/signup')
  await agree()
  await type('이메일', EMAIL)
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date', 'setInterval', 'clearInterval'] })
  await press('인증번호 받기')
  expect(await screen.findByText(/^남은 시간 (10:00|9:5\d)$/)).toBeTruthy()
  expect((await button(/^다시 받기 \((1분|5\d초) 뒤\)$/)).disabled).toBe(true)
  await type(CODE, '111111')
  await act(() => vi.advanceTimersByTime(61_000))
  await press('다시 받기')
  await vi.waitFor(() => expect(postsOf('POST /api/auth/email-codes')).toHaveLength(2))
  await vi.waitFor(() => expect(input(CODE).value).toBe(''))
  // 10분과 1분을 새로 센다
  expect(await screen.findByText(/^남은 시간 (10:00|9:5\d)$/)).toBeTruthy()
  expect((await button(/^다시 받기 \((1분|5\d초) 뒤\)$/)).disabled).toBe(true)
  await act(() => vi.advanceTimersByTime(601_000))
  expect(screen.getByText('남은 시간 0:00')).toBeTruthy()
})

test('[화면설계 3-10] 너무 자주 청하면 남은 시간을 보이고, 먼저 받은 번호로 이어 갈 수 있다', async () => {
  broken['POST /api/auth/email-codes'] = reply(429, 'TOO_MANY_ATTEMPTS', { headers: { 'Retry-After': '42' } })
  open('/signup')
  await agree()
  await type('이메일', EMAIL)
  await press('인증번호 받기')
  expect((await button(/^인증번호 받기 \(4\d초 뒤\)$/)).disabled).toBe(true)
  expect(alerts()).toEqual(['조금 전에 번호를 보냈어요. 먼저 받은 번호는 만료되기 전까지 쓸 수 있어요.'])
  await press('받은 번호가 있어요')
  expect(await screen.findByLabelText(CODE)).toBeTruthy()
})

test('[화면설계 3-10] 기다릴 시간이 지나면 조금 전에 보냈다는 글을 지운다', async () => {
  broken['POST /api/auth/email-codes'] = reply(429, 'TOO_MANY_ATTEMPTS', { headers: { 'Retry-After': '1' } })
  open('/signup')
  await agree()
  await type('이메일', EMAIL)
  await press('인증번호 받기')
  await vi.waitFor(() => expect(alerts()).toHaveLength(1))
  await vi.waitFor(() => expect(alerts()).toEqual([]), 3_000)
  expect((await button('인증번호 받기')).disabled).toBe(false)
})

test('[화면설계 3-10] 번호를 받지 못한 뒤 이메일을 고치면 전의 오류를 지운다', async () => {
  broken['POST /api/auth/email-codes'] = reply(500, 'INTERNAL_ERROR')
  open('/signup')
  await agree()
  await type('이메일', EMAIL)
  await press('인증번호 받기')
  await vi.waitFor(() => expect(alerts()).toHaveLength(1))
  await type('이메일', 'other@example.com')
  expect(alerts()).toEqual([])
  expect(await button('인증번호 받기')).toBeTruthy()
})

test('[화면설계 3-10] 내 정보를 받지 못한 채 메일 앱에 다녀와도 가입 화면을 걷지 않는다', async () => {
  broken['GET /api/me'] = reply(500, 'INTERNAL_ERROR')
  open('/signup')
  const box = await screen.findByLabelText('이메일')
  broken['GET /api/me'] = () => new Promise(() => {})
  await comeBack()
  expect(sent.filter(({ request }) => request === 'GET /api/me')).toHaveLength(2)
  expect(box.isConnected).toBe(true)
})

test('[D-094] 메일 한도에 닿으면 내일 다시 하라고 알린다', async () => {
  broken['POST /api/auth/email-codes'] = reply(429, 'MAIL_LIMIT_REACHED')
  open('/signup')
  await agree()
  await type('이메일', EMAIL)
  await press('인증번호 받기')
  await vi.waitFor(() => expect(alerts()).toEqual(['오늘은 메일을 더 보낼 수 없어요. 내일 다시 시도해 주세요.']))
})

test('[화면설계 3-10] 번호를 청하다 끊기면 값을 남기고 다시 누를 수 있다', async () => {
  broken['POST /api/auth/email-codes'] = cut
  open('/signup')
  await agree()
  await type('이메일', EMAIL)
  await press('인증번호 받기')
  await vi.waitFor(() => expect(alerts()).toEqual(['인증번호를 보내지 못했어요. 넣은 값은 그대로 있어요.']))
  broken = {}
  await press('다시 시도')
  expect(await screen.findByLabelText(CODE)).toBeTruthy()
})

test('[화면설계 3-10] 2단계에서 다시 받다 실패하면 [다시 시도]를, 이메일이 틀렸으면 그 이유를 보인다', async () => {
  open('/signup')
  await agree()
  await type('이메일', EMAIL)
  await press('받은 번호가 있어요')
  broken['POST /api/auth/email-codes'] = reply(500, 'INTERNAL_ERROR')
  await press('다시 받기')
  await vi.waitFor(() => expect(alerts()).toEqual(['인증번호를 보내지 못했어요. 넣은 값은 그대로 있어요.']))
  broken['POST /api/auth/email-codes'] = reply(400, 'INVALID_INPUT', { fields: ['email'] })
  await press('다시 시도')
  await vi.waitFor(() => expect(alerts()).toEqual(['email 이유']))
})

test('[화면설계 3-10] [받은 번호가 있어요]로 오면 번호를 청하지 않고, 언제 받았는지 몰라 남은 시간을 보이지 않는다', async () => {
  open('/signup')
  await agree()
  await type('이메일', EMAIL)
  await press('받은 번호가 있어요')
  await screen.findByLabelText(CODE)
  expect(postsOf('POST /api/auth/email-codes')).toEqual([])
  expect(screen.queryByText(/남은 시간|스팸함/)).toBeNull()
  expect((await button('다시 받기')).disabled).toBe(false)
})

test('[화면설계 3-10] 휴대폰의 뒤로 가기로 1단계에 돌아와도 넣은 값이 남고, 이메일을 고치면 번호만 비운다', async () => {
  const { router } = open('/signup')
  await toStep2()
  await fill()
  await act(() => router.navigate(-1))
  expect((await screen.findAllByRole<HTMLInputElement>('checkbox')).map(({ checked }) => checked)).toEqual([true, true, false])
  expect(input('이메일').value).toBe(EMAIL)
  await press('받은 번호가 있어요')
  await screen.findByLabelText(CODE)
  expect([input(CODE).value, input(NAME).value, input(PW).value]).toEqual(['123456', ' 새토익 ', PASSWORD])

  await press('이메일 바꾸기')
  await type('이메일', 'other@example.com')
  await press('받은 번호가 있어요')
  await screen.findByLabelText(CODE)
  expect([input(CODE).value, input(NAME).value, input(PW).value]).toEqual(['', ' 새토익 ', PASSWORD])
  expect(screen.queryByText(/남은 시간/)).toBeNull()
})

const RESET_PW = '새 비밀번호 (10~64자)'
test.each([
  ['가입이 EMAIL_TAKEN', '/signup', 'POST /api/auth/signup', reply(409, 'EMAIL_TAKEN'), '가입하기'],
  ['가입의 번호가 틀림', '/signup', 'POST /api/auth/signup', reply(400, 'INVALID_EMAIL_CODE'), '가입하기'],
  ['가입에 응답 없음', '/signup', 'POST /api/auth/signup', cut, '가입하기'],
  ['재설정에 응답 없음', '/password/reset', 'PUT /api/auth/password-resets', cut, '비밀번호 바꾸기'],
])('[화면설계 3-10] %s 뒤 이메일을 바꾸면 전의 오류가 사라지고 다시 보낼 수 있다', async (_, path, request, answer, submit) => {
  const { router } = open(path)
  broken[request] = answer
  if (path === '/signup') {
    await toStep2()
    await fill()
  } else {
    await type('이메일', EMAIL)
    await press('인증번호 받기')
    await type(CODE, '123456')
    await type(RESET_PW, PASSWORD)
  }
  await press(submit)
  await screen.findByText(/이미 가입한 이메일이에요|맞지 않아요|확인하지 못했어요/)
  await act(() => router.navigate(-1))
  await type('이메일', 'other@example.com')
  await press('인증번호 받기')
  await screen.findByLabelText(CODE)
  expect([alerts(), input(CODE).getAttribute('aria-invalid')]).toEqual([[], null])
  await type(CODE, '123456')
  await press(submit)
  await vi.waitFor(() => expect(postsOf(request)).toHaveLength(2))
  expect(postsOf(request)[1]!.body).toMatchObject({ email: 'other@example.com' })
})

test('[화면설계 3-10] 번호가 틀린 뒤 이메일을 바꿔 [받은 번호가 있어요]로 오거나, 같은 이메일로 새로 받으면 번호 칸의 오류가 없다', async () => {
  broken['POST /api/auth/signup'] = reply(400, 'INVALID_EMAIL_CODE')
  open('/signup')
  await agree()
  await type('이메일', EMAIL)
  await press('받은 번호가 있어요')
  await fill()
  await press('가입하기')
  await screen.findByText(/맞지 않아요/)
  await press('이메일 바꾸기')
  await type('이메일', 'other@example.com')
  await press('받은 번호가 있어요')
  await screen.findByLabelText(CODE)
  expect(input(CODE).getAttribute('aria-invalid')).toBeNull()

  await type(CODE, '123456')
  await press('가입하기')
  await screen.findByText(/맞지 않아요/)
  await press('다시 받기')
  await vi.waitFor(() => expect(input(CODE).value).toBe(''))
  expect(input(CODE).getAttribute('aria-invalid')).toBeNull()
})

test('[D-021] 1단계로 돌아가 필수 동의를 끄면 브라우저의 앞으로 가기로도 2단계에 갈 수 없다', async () => {
  const { router } = open('/signup')
  await toStep2()
  await fill()
  await act(() => router.navigate(-1))
  await check(/개인정보/)
  await act(() => router.navigate(1))
  expect(screen.queryByLabelText(CODE)).toBeNull()
  await press('받은 번호가 있어요')
  expect(screen.getByText('동의해야 가입할 수 있어요')).toBeTruthy()
  // 다시 동의하면 넣은 값으로 이어 간다
  await check(/개인정보/)
  await press('받은 번호가 있어요')
  await screen.findByLabelText(CODE)
  expect(input(PW).value).toBe(PASSWORD)
})

test('[화면설계 3-10] 2단계에서 새로고침하면 1단계부터 하고, 받은 번호로 이어 가는 방법을 알린다', async () => {
  const { router } = open('/signup', { step: 2 })
  expect(await screen.findByText(/번호를 이미 받았으면/)).toBeTruthy()
  expect(screen.queryByLabelText(CODE)).toBeNull()
  expect(input('이메일').value).toBe('')
  await agree()
  await type('이메일', EMAIL)
  await press('받은 번호가 있어요')
  await screen.findByLabelText(CODE)
  await act(() => router.navigate(-1))
  expect(await screen.findByRole('checkbox', { name: /개인정보/ })).toBeTruthy()
})

/** 지금 글을 v2로 바꾼다. 옛 버전을 보내면 가짜 서버 대신 거절한다 */
function changeConsent(request: string) {
  broken['GET /api/auth/consent'] = () =>
    Response.json({ version: 'v2', items: [{ code: 'PRIVACY', required: true, label: '[필수] 바뀐 글', description: null, detail: null }] })
  broken[request] = () => {
    const { body } = sent.filter((one) => one.request === request).at(-1)!
    return body!.consentVersion === 'v2' ? new Response(null, { status: 204 }) : reply(400, 'INVALID_INPUT', { fields: ['consentVersion'] })()
  }
}

test('[D-099] 가입하는 사이 글이 바뀌면 새 글로 다시 동의받고, 넣은 값과 번호는 남는다', async () => {
  open('/signup')
  await check(/AI가 내 학습 결과/)
  await toStep2()
  await fill()
  changeConsent('POST /api/auth/signup')
  await press('가입하기')
  const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: '[필수] 바뀐 글' })
  expect(box.checked).toBe(false)
  expect(alerts()).toEqual(['동의 내용이 바뀌었어요. 다시 확인해 주세요.'])
  // 다시 동의하기 전에는 2단계로 갈 수 없다
  await press('받은 번호가 있어요')
  expect(screen.queryByLabelText(CODE)).toBeNull()
  fireEvent.click(box)
  await press('받은 번호가 있어요')
  await screen.findByLabelText(CODE)
  expect([input(CODE).value, input(NAME).value, input(PW).value]).toEqual(['123456', ' 새토익 ', PASSWORD])
  // 스스로 다시 보내지 않는다
  expect(postsOf('POST /api/auth/signup')).toHaveLength(1)
  await press('가입하기')
  await vi.waitFor(() => expect(postsOf('POST /api/auth/signup').at(-1)!.body).toMatchObject({ consentVersion: 'v2', aiConsent: false }))
})

test('[D-099] 번호를 청하는 사이 글이 바뀌면 1단계에서 다시 동의하고 눌러야 보낸다', async () => {
  open('/signup')
  await agree()
  await type('이메일', EMAIL)
  changeConsent('POST /api/auth/email-codes')
  await press('인증번호 받기')
  fireEvent.click(await screen.findByRole('checkbox', { name: '[필수] 바뀐 글' }))
  expect(input('이메일').value).toBe(EMAIL)
  expect(postsOf('POST /api/auth/email-codes')).toHaveLength(1)
  await press('인증번호 받기')
  expect(await screen.findByLabelText(CODE)).toBeTruthy()
})

test('[D-099] [다시 받기]를 누르는 사이 글이 바뀌면 1단계로 오고, 넣은 값과 번호는 남는다', async () => {
  open('/signup')
  await agree()
  await type('이메일', EMAIL)
  await press('받은 번호가 있어요')
  await fill()
  changeConsent('POST /api/auth/email-codes')
  await press('다시 받기')
  fireEvent.click(await screen.findByRole('checkbox', { name: '[필수] 바뀐 글' }))
  await press('받은 번호가 있어요')
  await screen.findByLabelText(CODE)
  expect([input(CODE).value, input(NAME).value, input(PW).value]).toEqual(['123456', ' 새토익 ', PASSWORD])
})

test('[D-099] 가입을 보내고 뒤로 간 뒤에 글이 바뀌었다는 답이 와도 가입 화면에 머문다', async () => {
  const { router } = open('/login')
  await follow('가입하기')
  await toStep2()
  await fill()
  let answer!: (response: Response) => void
  broken['POST /api/auth/signup'] = () => new Promise((resolve) => { answer = resolve })
  await press('가입하기')
  await button('가입하는 중')
  await act(() => router.navigate(-1))
  await screen.findAllByRole('checkbox')
  await act(async () => answer(reply(400, 'INVALID_INPUT', { fields: ['consentVersion'] })()))
  await screen.findByText('동의 내용이 바뀌었어요. 다시 확인해 주세요.')
  expect(router.state.location.pathname).toBe('/signup')
  expect(input('이메일').value).toBe(EMAIL)
})

test('[D-099] 1단계를 보는 사이 글만 새로 불러와도 체크를 끄고 알린다', async () => {
  const { queryClient } = open('/signup')
  await agree()
  changeConsent('-')
  await act(() => queryClient.invalidateQueries({ queryKey: ['consent'] }))
  const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: '[필수] 바뀐 글' })
  expect([box.checked, alerts()]).toEqual([false, ['동의 내용이 바뀌었어요. 다시 확인해 주세요.']])
})

test.each([
  ['응답이 없으면', cut, '가입됐는지 확인하지 못했어요. 로그인해 보세요.'],
  ['먼저 가입됐으면', reply(409, 'EMAIL_TAKEN'), '이미 가입한 이메일이에요.'],
])('[D-097] %s 다시 보내지 않고 로그인으로 안내한다', async (_, answer, text) => {
  broken['POST /api/auth/signup'] = answer
  open('/signup')
  await toStep2()
  await fill()
  await press('가입하기')
  await vi.waitFor(() => expect(alerts()).toEqual([text]))
  expect(screen.queryByRole('button', { name: /가입하기|다시 시도/ })).toBeNull()
  await submitAgain(CODE)
  expect(postsOf('POST /api/auth/signup')).toHaveLength(1)
  await follow('로그인하기')
  expect(await screen.findByRole('heading', { name: '로그인' })).toBeTruthy()
})

test('[API명세서 1-6] 연결이 끊긴 채 가입하면 말없이 기다리지 않고 알리며, 이어져도 저절로 보내지 않는다', async () => {
  broken['POST /api/auth/signup'] = cut
  open('/signup')
  await toStep2()
  await fill()
  onlineManager.setOnline(false)
  await press('가입하기')
  await vi.waitFor(() => expect(alerts()).toEqual(['가입됐는지 확인하지 못했어요. 로그인해 보세요.']))
  onlineManager.setOnline(true)
  await act(() => new Promise((done) => setTimeout(done, 50)))
  expect(postsOf('POST /api/auth/signup')).toHaveLength(1)
})

test('[#171] 가입을 보내는 사이 다른 탭의 계정이 먼저 와도 방금 가입한 계정으로 바뀐다', async () => {
  const { queryClient } = open('/signup')
  await toStep2()
  await fill()
  const answer = hold('POST /api/auth/signup')
  await press('가입하기')
  await vi.waitFor(() => expect(postsOf('POST /api/auth/signup')).toHaveLength(1))
  act(() => void queryClient.setQueryData(['me'], { ...me, accountId: 99, name: '다른 사람' }))
  // 다음 화면이 다시 불러 저절로 고쳐지면 놓친다
  broken['GET /api/me'] = cut
  await answer(Response.json({ ...me, accountId: 2, goal: null }))
  expect(await screen.findByRole('heading', { name: '목표 설정' })).toBeTruthy()
  expect(queryClient.getQueryData(['me'])).toMatchObject({ accountId: 2 })
})

test('[#171] 가입하기 전에 떠난 내 정보 조회가 가입한 뒤 401로 와도 목표 설정에 머문다', async () => {
  const { router } = open('/signup')
  await toStep2()
  await fill()
  const answer = hold('GET /api/me')
  await comeBack()
  delete broken['GET /api/me']
  await press('가입하기')
  await screen.findByRole('heading', { name: '목표 설정' })
  await answer(reply(401, 'UNAUTHENTICATED')())
  await act(() => new Promise((done) => setTimeout(done, 50)))
  expect(router.state.location.pathname).toBe('/goal')
})

test('[D-099] 2단계에서 글이 바뀐 채 다시 불러와도, 읽지 않은 새 글이 아니라 읽은 글의 버전을 보낸다', async () => {
  const { queryClient } = open('/signup')
  await agree()
  await type('이메일', EMAIL)
  await press('받은 번호가 있어요')
  await screen.findByLabelText(CODE)
  await fill()
  broken['GET /api/auth/consent'] = () => Response.json({ version: 'v2', items: [] })
  await comeBack()
  await vi.waitFor(() => expect(queryClient.getQueryData(['consent'])).toMatchObject({ version: 'v2' }))
  await press('다시 받기')
  await vi.waitFor(() => expect(postsOf('POST /api/auth/email-codes')).toHaveLength(1))
  await button(/^다시 받기 \(/)
  await fill()
  await press('가입하기')
  await vi.waitFor(() => expect(postsOf('POST /api/auth/signup')).toHaveLength(1))
  for (const path of ['POST /api/auth/email-codes', 'POST /api/auth/signup']) expect(postsOf(path)[0]!.body).toMatchObject({ consentVersion: '2026-12-v1' })
})

test('[화면설계 3-10] 500이면 값을 남기고 다시 시도할 수 있다. 서버가 준 칸의 이유도 보인다', async () => {
  broken['POST /api/auth/signup'] = reply(500, 'INTERNAL_ERROR')
  open('/signup')
  await toStep2()
  await fill()
  await press('가입하기')
  await screen.findByText('가입하지 못했어요. 넣은 값은 그대로 있어요.')
  broken['POST /api/auth/signup'] = reply(400, 'INVALID_INPUT', { fields: ['password'] })
  await press('다시 시도')
  expect(await screen.findByText('password 이유')).toBeTruthy()
  expect(input(PW).value).toBe(PASSWORD)
  broken = {}
  await press('가입하기')
  expect(await screen.findByRole('heading', { name: '목표 설정' })).toBeTruthy()
})

test('[API명세서 1-5] 가입된 뒤 내 정보를 받지 못해도 가입한 것으로 본다', async () => {
  open('/signup')
  await toStep2()
  await fill()
  broken['GET /api/me'] = cut
  await press('가입하기')
  expect(await screen.findByRole('heading', { name: '목표 설정' })).toBeTruthy()
  expect(postsOf('POST /api/auth/signup')).toHaveLength(1)
})

test('[화면설계 3-10] 보내는 동안 다시 눌러도 한 번만 보낸다', async () => {
  broken['POST /api/auth/signup'] = () => new Promise(() => {})
  open('/signup')
  await toStep2()
  await fill()
  await press('가입하기')
  expect((await button('가입하는 중')).disabled).toBe(true)
  await submitAgain(CODE)
  expect(postsOf('POST /api/auth/signup')).toHaveLength(1)
})

test.each([
  ['목표가 있으면', 'LEARNER', {}, '홈'],
  ['목표가 없으면', 'LEARNER', null, '목표 설정'],
  ['콘텐츠 관리자면', 'CONTENT_ADMIN', null, '문제 목록'],
])('[D-096] 로그인한 사람이 가입 화면을 열 때 %s %s의 첫 화면으로 보낸다', async (_, role, goal, title) => {
  session.isOpen = true
  me.role = role
  me.goal = goal && { targetScore: null, examDate: null, dailyCount: null }
  open('/signup')
  expect(await screen.findByRole('heading', { name: title })).toBeTruthy()
})

test('[D-098] 비밀번호를 다시 정하면 로그인 화면에서 알리고, 새 비밀번호로 보던 화면에 돌아간다', async () => {
  me.goal = { targetScore: null, examDate: null, dailyCount: null }
  const { router, queryClient } = open('/login', { from: '/progress', accountId: 1 })
  await follow('비밀번호를 잊었어요')
  await type('이메일', 'learner@example.com')
  await press('인증번호 받기')
  expect(await screen.findByText('가입한 이메일이면 인증번호를 보냈어요.')).toBeTruthy()
  await type(CODE, '123456')
  await type('새 비밀번호 (10~64자)', PASSWORD)
  await press('비밀번호 바꾸기')
  expect(await screen.findByText('비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.')).toBeTruthy()
  expect(postsOf('PUT /api/auth/password-resets').map(({ body }) => body)).toEqual([{ email: 'learner@example.com', emailCode: '123456', newPassword: PASSWORD }])
  await vi.waitFor(() => expect(queryClient.getMutationCache().getAll()).toEqual([]))
  expect(JSON.stringify(router.state.location)).not.toContain(PASSWORD)
  await type('이메일', 'learner@example.com')
  await type('비밀번호', PASSWORD)
  await press('로그인')
  expect(await screen.findByRole('heading', { name: '내 학습 현황' })).toBeTruthy()
})

test('[D-098] 로그인한 채 비밀번호를 다시 정해도 로그인 화면으로 간다', async () => {
  session.isOpen = true
  me.goal = { targetScore: null, examDate: null, dailyCount: null }
  const { router } = open('/')
  await screen.findByRole('heading', { name: '홈' })
  await act(() => router.navigate('/password/reset'))
  await type('이메일', 'learner@example.com')
  await press('인증번호 받기')
  await type(CODE, '123456')
  await type('새 비밀번호 (10~64자)', PASSWORD)
  await press('비밀번호 바꾸기')
  expect(await screen.findByText(/비밀번호를 바꿨어요/)).toBeTruthy()
  expect(router.state.location.pathname).toBe('/login')
})

test('[D01] 가입하지 않은 이메일도 재설정 화면과 글이 같고, 번호는 틀렸다고 한다', async () => {
  const seen: string[] = []
  for (const email of ['learner@example.com', 'nobody@example.com']) {
    open('/password/reset')
    await type('이메일', email)
    await press('인증번호 받기')
    await screen.findByLabelText(CODE)
    seen.push(document.body.textContent.replace(/\d+:\d+|\d+(초|분)/g, ''))
    if (email.startsWith('learner')) cleanup()
  }
  expect(seen[0]).toBe(seen[1])
  await type(CODE, '123456')
  await type('새 비밀번호 (10~64자)', PASSWORD)
  await press('비밀번호 바꾸기')
  expect(await screen.findByText(/인증번호가 맞지 않아요/)).toBeTruthy()
})

test('[화면설계 3-10] 비밀번호를 바꾼 뒤 응답이 없으면 다시 보내지 않고 로그인으로 안내한다', async () => {
  broken['PUT /api/auth/password-resets'] = cut
  open('/password/reset')
  await type('이메일', 'learner@example.com')
  await press('인증번호 받기')
  await type(CODE, '123456')
  await type('새 비밀번호 (10~64자)', 'short')
  await press('비밀번호 바꾸기')
  expect(screen.getByText('10자부터 64자까지 넣어 주세요.')).toBeTruthy()
  await type('새 비밀번호 (10~64자)', PASSWORD)
  await press('비밀번호 바꾸기')
  await vi.waitFor(() => expect(alerts()).toEqual(['바뀌었는지 확인하지 못했어요. 새 비밀번호로 로그인해 보세요.']))
  await submitAgain(CODE)
  expect(postsOf('PUT /api/auth/password-resets')).toHaveLength(1)
  expect(await screen.findByRole('link', { name: '로그인하기' })).toBeTruthy()
})

test('[화면설계 3-10] 재설정이 500이면 값을 남기고 다시 시도할 수 있다. 서버가 준 칸의 이유도 보인다', async () => {
  const request = 'PUT /api/auth/password-resets'
  broken[request] = reply(500, 'INTERNAL_ERROR')
  open('/password/reset')
  await type('이메일', 'learner@example.com')
  await press('인증번호 받기')
  await type(CODE, '123456')
  await type(RESET_PW, PASSWORD)
  await press('비밀번호 바꾸기')
  await screen.findByText('비밀번호를 바꾸지 못했어요. 넣은 값은 그대로 있어요.')
  broken[request] = reply(400, 'INVALID_INPUT', { fields: ['newPassword'] })
  await press('다시 시도')
  expect(await screen.findByText('newPassword 이유')).toBeTruthy()
  expect([input(CODE).value, input(RESET_PW).value]).toEqual(['123456', PASSWORD])
})

test('[화면설계 3-10] 번호 요청과 재설정도 보내는 동안 다시 눌러 한 번만 보낸다', async () => {
  let answer!: (response: Response) => void
  broken['POST /api/auth/password-resets'] = () => new Promise((resolve) => { answer = resolve })
  broken['PUT /api/auth/password-resets'] = () => new Promise(() => {})
  open('/password/reset')
  await type('이메일', EMAIL)
  await press('인증번호 받기')
  await button('보내는 중')
  await submitAgain('이메일')
  expect(postsOf('POST /api/auth/password-resets')).toHaveLength(1)
  await act(async () => answer(new Response(null, { status: 204 })))
  await type(CODE, '123456')
  await type(RESET_PW, PASSWORD)
  await press('비밀번호 바꾸기')
  await button('바꾸는 중')
  await submitAgain(CODE)
  expect(postsOf('PUT /api/auth/password-resets')).toHaveLength(1)
})

/** 답을 붙잡아 둔다. 부르면 그 답을 준다 */
function hold(request: string) {
  let answer!: (response: Response) => void
  broken[request] = () => new Promise((resolve) => { answer = resolve })
  return (response: Response) => act(async () => answer(response))
}

test('[D-021] 번호를 청하는 동안에는 동의와 이메일을 바꿀 수 없다', async () => {
  const answer = hold('POST /api/auth/email-codes')
  open('/signup')
  await agree()
  await type('이메일', EMAIL)
  await press('인증번호 받기')
  await button('보내는 중')
  for (const box of screen.getAllByRole<HTMLInputElement>('checkbox')) expect(box.disabled).toBe(true)
  expect(input('이메일').readOnly).toBe(true)
  await answer(new Response(null, { status: 204 }))
  // [다시 받기]의 답을 기다리는 동안에는 가입을 보내지 않는다
  await fill()
  await press('이메일 바꾸기')
  await type('이메일', 'other@example.com')
  await press('받은 번호가 있어요')
  await type(CODE, '123456')
  await press('다시 받기')
  await button('보내는 중')
  await submitAgain(CODE)
  expect(postsOf('POST /api/auth/signup')).toEqual([])
})

test('[화면설계 3-10] 가입을 보내고 뒤로 가도 답이 올 때까지 1단계를 바꿀 수 없다', async () => {
  const answer = hold('POST /api/auth/signup')
  const { router } = open('/signup')
  await toStep2()
  await fill()
  await press('가입하기')
  await button('가입하는 중')
  await act(() => router.navigate(-1))
  for (const box of await screen.findAllByRole<HTMLInputElement>('checkbox')) expect(box.disabled).toBe(true)
  expect([input('이메일').readOnly, (await button('받은 번호가 있어요')).disabled]).toEqual([true, true])
  await submitAgain('이메일')
  expect(postsOf('POST /api/auth/email-codes')).toHaveLength(1)
  await answer(reply(500, 'INTERNAL_ERROR')())
  await vi.waitFor(() => expect(input('이메일').readOnly).toBe(false))
})

test('[화면설계 3-10] 비밀번호를 바꾸다 뒤로 가도, 바뀌면 로그인 화면에서 알린다', async () => {
  const answer = hold('PUT /api/auth/password-resets')
  const { router } = open('/password/reset', { step: 2 })
  // 새로고침했거나 받은 번호로 왔을 때도 가입과 같다
  expect(await screen.findByText(/번호를 이미 받았으면/)).toBeTruthy()
  await type('이메일', EMAIL)
  await press('받은 번호가 있어요')
  await screen.findByLabelText(CODE)
  expect(screen.queryByText(/인증번호를 보냈어요|남은 시간/)).toBeNull()
  await type(CODE, '123456')
  await type(RESET_PW, PASSWORD)
  await press('비밀번호 바꾸기')
  await button('바꾸는 중')
  await act(() => router.navigate(-1))
  await screen.findByLabelText('이메일')
  expect(input('이메일').readOnly).toBe(true)
  await answer(new Response(null, { status: 204 }))
  expect(await screen.findByText(/비밀번호를 바꿨어요/)).toBeTruthy()
})

test('[화면설계 3-10] 재설정의 번호를 다시 받는 동안에는 비밀번호를 바꾸지 않는다', async () => {
  hold('POST /api/auth/password-resets')
  open('/password/reset')
  await type('이메일', EMAIL)
  await press('받은 번호가 있어요')
  await type(CODE, '123456')
  await type(RESET_PW, PASSWORD)
  await press('다시 받기')
  await button('보내는 중')
  await submitAgain(CODE)
  expect(postsOf('PUT /api/auth/password-resets')).toEqual([])
})
