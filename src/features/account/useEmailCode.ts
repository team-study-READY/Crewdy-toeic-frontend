import { useMutation } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ApiError } from '@/shared/api/client'

/** 번호를 쓸 수 있는 시간과 다시 받을 수 있을 때까지의 시간 (D-097, API명세서 2장) */
const CODE_MS = 600_000
const RESEND_MS = 60_000

/** 그때까지 남은 초. 화면을 껐다 켜도 맞게 시각으로 센다 */
function useSecondsUntil(until: number | null) {
  const [now, setNow] = useState(Date.now)
  // 화면에 그리기 전에 지금 시각으로 맞춘다
  useLayoutEffect(() => {
    if (until === null) return
    const count = () => setNow(Date.now())
    count()
    const timer = setInterval(count, 1_000)
    return () => clearInterval(timer)
  }, [until])
  return until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1_000))
}

/**
 * 가입과 비밀번호 재설정이 함께 쓰는 1단계(이메일)와 2단계(인증번호) (화면설계 3-10).
 * 이메일과 번호는 이 안에만 둔다. 주소와 브라우저 저장소에 남기지 않는다.
 * onRestart는 이메일을 고치거나 번호를 새로 청할 때 부른다. 전의 가입·재설정 오류를 지운다.
 */
export function useEmailCode(requestCode: (email: string) => Promise<void>, onRestart: () => void) {
  const navigate = useNavigate()
  const { pathname, search, state } = useLocation()
  const here = pathname + search
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  // 언제 받은 번호인지 모르면 null이다
  const [expiresAt, setExpiresAt] = useState<number | null>(null)
  const [resendAt, setResendAt] = useState<number | null>(null)
  const [isEntered, setIsEntered] = useState(false)
  // 2단계에서 새로고침하면 넣은 값이 없어 1단계부터 다시 한다
  const [isReloaded] = useState(state?.step === 2)
  useEffect(() => {
    if (isReloaded) void navigate(here, { replace: true, state: { ...state, step: undefined } })
    // 처음 열 때 한 번만 한다
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const send = useMutation({
    mutationFn: requestCode,
    gcTime: 0,
    onMutate: onRestart,
    onSuccess: () => {
      // 새로 받으면 전의 번호는 쓸 수 없다
      setCode('')
      // 서버의 Date에 더한 뒤 기기 시계와의 차이를 빼면 이 값이 된다. 기기 시계가 틀려도 맞다
      setExpiresAt(Date.now() + CODE_MS)
      setResendAt(Date.now() + RESEND_MS)
    },
    onError: (error) => {
      if (error instanceof ApiError && error.retryAfterSeconds) setResendAt(Date.now() + error.retryAfterSeconds * 1_000)
    },
  })

  /** 휴대폰의 뒤로 가기로도 1단계에 돌아오게 방문 기록에 남긴다 */
  function enter() {
    setIsEntered(true)
    if (state?.step !== 2) void navigate(here, { state: { ...state, step: 2 } })
  }

  /** 1단계를 다시 채우게 한다. 앞으로 가기로도 2단계가 열리지 않는다 */
  const leave = () => setIsEntered(false)

  return {
    email,
    changeEmail(value: string) {
      setEmail(value)
      leave()
      onRestart()
      // 다른 이메일로 받은 번호는 쓸 수 없다
      setCode('')
      setExpiresAt(null)
      setResendAt(null)
      send.reset()
    },
    code,
    setCode,
    send,
    isStep2: isEntered && state?.step === 2,
    isReloaded,
    isSent: expiresAt !== null,
    secondsLeft: useSecondsUntil(expiresAt),
    resendSeconds: useSecondsUntil(resendAt),
    enter,
    leave,
    back: () => void navigate(-1),
  }
}

export type EmailCode = ReturnType<typeof useEmailCode>
