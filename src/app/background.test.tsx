import { focusManager, onlineManager, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { installMockServer } from '@/mocks/server'
import { startScenario } from '@/mocks/scenarios'
import { createQueryClient } from './queryClient'
import { routes } from './routes'

const realFetch = globalThis.fetch
/** 보낸 요청과 X-Background의 값 */
let sent: [string, string | null][]

beforeEach(() => {
  installMockServer(0)
  sent = []
  const mockFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    sent.push([`${init?.method ?? 'GET'} ${input}`, new Headers(init?.headers).get('X-Background')])
    return mockFetch(input, init)
  }
})
afterEach(() => {
  cleanup()
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.useRealTimers()
  globalThis.fetch = realFetch
})

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<QueryClientProvider client={createQueryClient(router)}><RouterProvider router={router} /></QueryClientProvider>)
  return router
}
const marks = () => new Set(sent.map(([, mark]) => mark))
/** 기대한 요청이 나가고 이어서 나가는 것도 없을 때까지 기다린다 */
async function settle(...requests: string[]) {
  await vi.waitFor(() => expect(sent.map(([request]) => request)).toEqual(expect.arrayContaining(requests)))
  let count = -1
  while (count !== sent.length) {
    count = sent.length
    await act(() => new Promise((done) => setTimeout(done, 100)))
  }
}
const HOME = ['GET /api/me', 'POST /api/study/today', 'GET /api/me/progress']

test.each([
  ['다른 앱에 다녀와', () => { focusManager.setFocused(false); focusManager.setFocused(true) }],
  ['연결이 이어져', () => { onlineManager.setOnline(false); onlineManager.setOnline(true) }],
  ['끊긴 채 다른 앱에 다녀온 뒤 연결이 이어져', () => {
    onlineManager.setOnline(false)
    focusManager.setFocused(false)
    focusManager.setFocused(true)
    return new Promise<void>((done) => setTimeout(() => { onlineManager.setOnline(true); done() }, 50))
  }],
])('[D-098] %s 저절로 다시 부르는 요청에만 X-Background를 넣는다', async (_, comeBack) => {
  startScenario('l2')
  const router = open('/')
  await screen.findByRole('heading', { level: 1, name: '홈' })
  // 앱을 열 때의 GET /api/me와 화면을 열 때의 조회
  await settle(...HOME)
  expect(marks()).toEqual(new Set([null]))

  sent = []
  await act(async () => comeBack())
  await settle(...HOME)
  expect(marks()).toEqual(new Set(['true']))

  // 그 뒤에 사용자가 옮긴 화면의 조회와 누른 요청
  sent = []
  await act(() => router.navigate('/study'))
  fireEvent.click((await screen.findAllByRole('radio'))[0]!)
  fireEvent.click(screen.getByRole('button', { name: '정답 확인' }))
  await screen.findByRole('button', { name: '다음 문제' })
  await vi.waitFor(() => expect(sent.some(([request]) => request.endsWith('/answer'))).toBe(true))
  await settle()
  expect(marks()).toEqual(new Set([null]))
})

test('[D-098] 분석을 2초마다 다시 묻는 요청에는 X-Background를 넣고, 화면을 열 때는 넣지 않는다', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  startScenario('pending')
  const router = open('/study/result')
  await screen.findByText('분석하고 있어요')
  const asks = () => sent.filter(([request]) => request === 'GET /api/me/analysis').map(([, mark]) => mark)
  expect(asks()).toEqual([null])
  await act(() => vi.advanceTimersByTimeAsync(4_500))
  expect(asks()).toEqual([null, 'true', 'true'])
  // 화면을 보고 있지 않으면 묻지 않는다
  act(() => focusManager.setFocused(false))
  await act(() => vi.advanceTimersByTimeAsync(4_000))
  expect(asks()).toHaveLength(3)
  act(() => focusManager.setFocused(true))
  await act(() => vi.advanceTimersByTimeAsync(100))
  // 끊긴 동안에도 묻지 않고, 이어지면 저절로 묻는다
  sent = []
  onlineManager.setOnline(false)
  await act(() => vi.advanceTimersByTimeAsync(4_000))
  expect(asks()).toEqual([])
  onlineManager.setOnline(true)
  await act(() => vi.advanceTimersByTimeAsync(100))
  expect(asks()).toEqual(['true'])
  // 기다리던 중에 사용자가 나갔다가 다시 열면 누른 것이다
  await act(() => router.navigate('/words'))
  sent = []
  await act(() => router.navigate('/study/result'))
  await screen.findByText('분석하고 있어요')
  await act(() => vi.advanceTimersByTimeAsync(100))
  expect(asks()).toEqual([null])
})
