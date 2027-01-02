import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { installMockServer } from '@/mocks/server'
import { routes } from './routes'

const realFetch = globalThis.fetch
const loggedOut = async () => Response.json({ code: 'UNAUTHENTICATED', message: '', fields: [] }, { status: 401 })

beforeEach(() => installMockServer(0))
afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  globalThis.fetch = realFetch
})

function open(path: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </QueryClientProvider>,
  )
}

test.each([
  ['/login', '로그인'],
  ['/me', '내 정보'],
])('[D-115] %s에 문의할 메일이 보인다. 로그인 화면은 로그인하지 않아도 보인다', async (path, title) => {
  vi.stubEnv('VITE_CONTACT_EMAIL', 'help@example.com')
  if (path === '/login') globalThis.fetch = loggedOut
  open(path)
  await screen.findByRole('heading', { level: 1, name: title })
  expect(screen.getByRole('link', { name: 'help@example.com' }).getAttribute('href')).toBe('mailto:help@example.com')
})

test('[D-115] 주소를 넣지 않고 빌드하면 준비하고 있다고 알린다', async () => {
  vi.stubEnv('VITE_CONTACT_EMAIL', '')
  globalThis.fetch = loggedOut
  open('/login')
  expect(await screen.findByText('문의할 곳은 준비하고 있어요.')).toBeTruthy()
  expect(screen.queryByRole('link', { name: /@/ })).toBeNull()
})
