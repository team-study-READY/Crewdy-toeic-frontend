import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'

interface AuthLinkProps {
  to: '/login' | '/signup' | '/password/reset'
  children: ReactNode
}

/** 로그인, 가입, 재설정 사이를 오간다. 로그인한 뒤 보던 화면으로 돌아가게 그 값을 이어서 넘긴다 */
export function AuthLink({ to, children }: AuthLinkProps) {
  const { state } = useLocation()
  return (
    <Link to={to} state={state && { ...state, step: undefined, passwordChanged: undefined }} className="inline-flex min-h-touch items-center text-small font-bold text-primary">
      {children}
    </Link>
  )
}
