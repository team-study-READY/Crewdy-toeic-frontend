import { MutationCache, onlineManager, QueryCache, QueryClient } from '@tanstack/react-query'
import type { createMemoryRouter } from 'react-router'
import { meKey } from '@/features/account/queries'
import type { LoginState, Me } from '@/features/account/types'
import { draftKey, keepDraft } from '@/features/learning/draft'
import { inBackground, isLoggedOut } from '@/shared/api/client'

/** 로그인하지 않고 쓰는 화면. 여기서 온 401은 로그인하지 않았다는 답일 뿐이다 */
const publicPaths = ['/login', '/signup', '/password/reset']

/** 화면에 돌아오거나 연결이 이어져 저절로 다시 부르는 것을 나눈다 */
// shortcut: 그 답을 보고 이어서 여는 조회에는 표시하지 않는다. 여러 쪽을 다시 부를 때의 둘째 쪽부터도 같다. 단어 카드에 fetchNextPage를 붙일 때 고친다
class AppQueryCache extends QueryCache {
  override onFocus() {
    // 끊겼을 때 시작하면 이어진 뒤에 표시 없이 나간다. 이어지면 onOnline이 다시 부른다
    if (onlineManager.isOnline()) inBackground(() => super.onFocus())
  }
  override onOnline() {
    inBackground(() => super.onOnline())
  }
}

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
    if (!isLoggedOut(error) || publicPaths.includes(pathname)) return
    keepDraft(queryClient)
    const state: LoginState = { from: pathname + search, accountId }
    void router.navigate('/login', { replace: true, state })
    // 뒤로 가기를 눌러도 조회 결과가 다시 보이지 않게 한다. 고르던 답은 같은 계정인지 본 뒤에 쓴다
    removeAllBut(draftKey[0])
  }

  const queryClient = new QueryClient({
    queryCache: new AppQueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    // 다시 시도는 화면의 버튼으로 한다. 자동으로 되풀이하면 오류가 늦게 보인다.
    // 연결이 끊긴 것도 오류로 알린다 (API명세서 1-6). 기본값은 이어질 때까지 말없이 기다린다.
    // 'always'는 이어졌을 때 다시 부르는 것까지 꺼서 따로 켠다.
    defaultOptions: { queries: { retry: false, networkMode: 'always', refetchOnReconnect: true }, mutations: { networkMode: 'always' } },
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
  return queryClient
}
