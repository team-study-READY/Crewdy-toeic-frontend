import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { ApiError } from '@/shared/api/client'
import { getConsent, getMe, login, logout, resetPassword, saveAiConsent, saveGoal, sendResetCode, sendSignupCode, signup } from './api'
import type { AiConsentChange, Me } from './types'

export const meKey = ['me'] as const

export const useMe = (enabled = true) => useQuery({ queryKey: meKey, queryFn: getMe, enabled })

/** 응답이 GET /api/me와 같은 요청. 로그인처럼 계정을 새로 정하는 요청이면 startsSession을 켠다 */
function useChangeMe<Body>(mutationFn: (body: Body) => Promise<Me>, startsSession = false) {
  const queryClient = useQueryClient()
  const accountId = () => queryClient.getQueryData<Me>(meKey)?.accountId
  return useMutation({
    mutationFn,
    // 보낸 값에 비밀번호가 있을 수 있어 끝나면 바로 버린다
    gcTime: 0,
    onMutate: accountId,
    // 보낸 뒤에 로그아웃했거나 다른 사람이 로그인했으면 버린다. 넣으면 앞사람의 정보가 되살아난다.
    // 로그인은 버리지 않는다. 보내는 사이 다른 탭의 계정이 와도 서버의 세션은 방금 로그인한 계정이다
    onSuccess: async (me, _body, sentBy) => {
      // 로그인하기 전에 떠난 조회가 더 늦게 와서 앞 계정으로 되돌리지 않게 멈춘다
      if (startsSession) await queryClient.cancelQueries({ queryKey: meKey })
      if (startsSession || accountId() === sentBy) queryClient.setQueryData(meKey, me)
    },
  })
}

export const useSaveGoal = () => useChangeMe(saveGoal)

export const useLogin = () => useChangeMe(login, true)

const consentKey = ['consent'] as const

export const useConsent = () => useQuery({ queryKey: consentKey, queryFn: getConsent })

/** 읽은 글이 지금 글이 아니라고 서버가 거절했다 (API명세서 2장) */
export const isConsentChanged = (error: unknown) => error instanceof ApiError && error.fields.some(({ name }) => name === 'consentVersion')

/** 거절되면 옛 글을 지우고 바뀐 글을 불러온다. 스스로 다시 보내지는 않는다 */
function useNewConsentOnReject<Body, Result>(send: (body: Body) => Promise<Result>) {
  const queryClient = useQueryClient()
  return (body: Body) =>
    send(body).catch((error: unknown) => {
      if (isConsentChanged(error)) void queryClient.resetQueries({ queryKey: consentKey })
      throw error
    })
}

export function useSaveAiConsent() {
  const queryClient = useQueryClient()
  const save = useNewConsentOnReject(saveAiConsent)
  return useChangeMe((change: AiConsentChange) =>
    save(change).catch((error: unknown) => {
      // 저장된 상태를 다시 보인다 (화면설계 3-11)
      if (isConsentChanged(error)) void queryClient.invalidateQueries({ queryKey: meKey })
      throw error
    }),
  )
}

export const useSendSignupCode = () => useNewConsentOnReject(sendSignupCode)

export const useSignup = () => useChangeMe(useNewConsentOnReject(signup), true)

export const useSendResetCode = () => sendResetCode

/** 서버가 모든 기기의 로그인을 끊는다. 이 기기가 로그인돼 있었으면 그것도 끝났다 */
export function useResetPassword() {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn: resetPassword, gcTime: 0, onSuccess: () => queryClient.removeQueries({ queryKey: meKey }) })
}

/** 이 기기만 로그아웃하고 로그인 화면으로 간다. 앞사람의 조회 결과와 고르던 답을 지운다 */
export function useLogout() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: logout,
    onSuccess: () => {
      // 먼저 옮긴다. 지운 것을 열린 화면이 다시 부르지 않게 한다
      void navigate('/login', { replace: true })
      queryClient.removeQueries()
    },
  })
}
