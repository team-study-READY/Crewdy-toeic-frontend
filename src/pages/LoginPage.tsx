import type { RouteObject } from 'react-router'
import { matchRoutes, Navigate, useLocation, useNavigationType } from 'react-router'
import { Contact } from '@/features/account/Contact'
import { firstPath } from '@/features/account/firstPath'
import { LoginForm } from '@/features/account/LoginForm'
import { useMe } from '@/features/account/queries'
import type { Me, Role } from '@/features/account/types'
import { focusOnShow } from '@/shared/ui/focusOnShow'
import { LoadingState } from '@/shared/ui/LoadingState'

/** 로그인이 끝났을 때 보던 화면과 계정. 주소창에는 넣지 않는다 */
export interface LoginState {
  from: string
  /** 누구였는지 모르면 null. 새로고침하거나 주소로 바로 열었을 때다 */
  accountId: number | null
}

/** 앱에 있는 화면이고 그 역할이 볼 수 있을 때만 true */
function canSee(routes: RouteObject[], path: string, role: Role) {
  const found = matchRoutes(routes, path)?.at(-1)?.route.path
  if (!found || found === '*') return false
  return found.startsWith('/admin') ? role === 'CONTENT_ADMIN' : role === 'LEARNER'
}

/** 앞사람의 조회 결과와 고르던 답은 app/queryClient.ts가 지웠다. 앞사람이 보던 화면으로도 보내지 않는다 */
function pathAfterLogin(routes: RouteObject[], me: Me, before: LoginState | null) {
  // 목표를 정하지 않은 학습자는 목표 설정부터 한다 (D-096)
  if (me.role === 'LEARNER' && me.goal === null) return '/goal'
  const otherAccount = before?.accountId != null && before.accountId !== me.accountId
  return before && !otherAccount && canSee(routes, before.from, me.role) ? before.from : firstPath[me.role]
}

export function LoginPage({ routes }: { routes: RouteObject[] }) {
  const before = useLocation().state as LoginState | null
  // 주소로 열거나 새로고침했으면 이미 로그인했는지 본다. 401로 온 때는 방금 봤으므로 다시 묻지 않는다
  const me = useMe(useNavigationType() === 'POP')
  if (me.data) return <Navigate to={pathAfterLogin(routes, me.data, before)} replace />
  // 처음 한 번만 기다린다. 다른 앱에 다녀와 다시 물을 때 양식을 내리면 넣던 값이 사라진다
  if (me.isLoading && !me.isFetchedAfterMount) return <LoadingState />
  return (
    <div className="flex flex-col gap-6 break-keep">
      <h1 ref={focusOnShow} tabIndex={-1} className="text-title outline-none">
        로그인
      </h1>
      {before?.accountId != null && <p>다시 로그인해 주세요. 보던 화면으로 돌아가요</p>}
      <LoginForm />
      <Contact />
    </div>
  )
}
