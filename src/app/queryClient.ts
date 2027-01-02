import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import type { createMemoryRouter } from 'react-router'
import { meKey } from '@/features/account/queries'
import type { Me } from '@/features/account/types'
import { draftKey, keepDraft, restoreDraft, saveDraft } from '@/features/learning/draft'
import type { LoginState } from '@/pages/LoginPage'
import { isLoggedOut } from '@/shared/api/client'

/** 로그인이 끝나거나 계정이 바뀌는 것을 여기 한 곳에서 다룬다 (API명세서 1-6, Crewdy-docs#168) */
export function createQueryClient(router: Pick<ReturnType<typeof createMemoryRouter>, 'state' | 'navigate'>) {
  /** 마지막으로 본 계정. 아직 모르면 null */
  let accountId: number | null = null

  function removeAllBut(key: string) {
    queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== key })
  }

  function onError(error: Error) {
    const { pathname, search } = router.state.location
    // 여러 요청이 함께 401이어도 한 번만 보낸다
    if (!isLoggedOut(error) || pathname === '/login') return
    keepDraft(queryClient)
    const state: LoginState = { from: pathname + search, accountId }
    void router.navigate('/login', { replace: true, state })
    // 뒤로 가기를 눌러도 조회 결과가 다시 보이지 않게 한다. 고르던 답은 같은 계정인지 본 뒤에 쓴다
    removeAllBut(draftKey[0])
  }

  const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    // 다시 시도는 화면의 버튼으로 한다. 자동으로 되풀이하면 오류가 늦게 보인다.
    defaultOptions: { queries: { retry: false } },
  })
  // onSuccess가 아니라 subscribe로 본다. 목표를 저장할 때처럼 setQueryData로 바뀐 것도 지나간다
  queryClient.getQueryCache().subscribe(({ type, query }) => {
    if (type !== 'updated' || query.queryKey[0] !== meKey[0]) return
    const now = (query.state.data as Me | undefined)?.accountId
    if (now === undefined || now === accountId) return
    // 다른 탭에서 로그인한 사람이 바뀌어도 앞사람의 것을 지운다. 열린 화면은 AppRoot가 새로 연다
    if (accountId !== null) removeAllBut(meKey[0])
    accountId = now
  })
  // 로그인 화면에 오래 있어도 고르던 답이 남는다
  queryClient.setQueryDefaults(draftKey, { gcTime: Infinity })
  // 답을 고른 계정에서 시작한다. GET /api/me가 다른 계정이면 위에서 그 답을 지운다
  accountId = restoreDraft(queryClient, router.state.location.pathname)
  // 어디서 지우든 탭에 둔 것도 함께 지워진다
  queryClient.getQueryCache().subscribe(({ type, query }) => {
    if (query.queryKey[0] !== draftKey[0] || (type !== 'updated' && type !== 'removed')) return
    saveDraft(queryClient, accountId, router.state.location.pathname)
  })
  return queryClient
}
