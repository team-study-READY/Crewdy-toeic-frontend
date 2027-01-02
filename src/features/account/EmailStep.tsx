import { useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/shared/ui/Button'
import { Input } from '@/shared/ui/Input'
import { AuthLink } from './AuthLink'
import { emailErrorOf, sendButtonText, sendErrorText } from './emailCodeText'
import type { EmailCode } from './useEmailCode'

interface EmailStepProps {
  flow: EmailCode
  /** 이메일보다 먼저 채울 것. 가입의 동의다 */
  children?: ReactNode
  /** 먼저 채울 것을 다 채웠는지 보고, 아니면 그 자리에 알린다 */
  check?: () => boolean
  disabled?: boolean
  /** 가입이나 재설정을 보내는 중이다. 휴대폰의 뒤로 가기로 왔을 수 있다 */
  busy: boolean
}

/** 1단계. 번호를 받거나, 이미 받았으면 바로 2단계로 간다 */
export function EmailStep({ flow, children, check = () => true, disabled = false, busy }: EmailStepProps) {
  const { send, resendSeconds } = flow
  const isLocked = busy || send.isPending
  const [invalid, setInvalid] = useState<string>()
  const sendError = sendErrorText(send.error, resendSeconds)

  function isReady() {
    const email = flow.email.trim()
    const error = !email ? '이메일을 넣어 주세요.' : /^\S+@\S+$/.test(email) ? undefined : '이메일 형식이 아니에요.'
    setInvalid(error)
    return check() && !error
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (disabled || isLocked || resendSeconds > 0 || !isReady()) return
    send.mutate(flow.email.trim(), { onSuccess: flow.enter })
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      {children}
      <Input
        label="이메일"
        type="email"
        autoComplete="username"
        autoCapitalize="none"
        value={flow.email}
        readOnly={isLocked}
        onChange={(event) => flow.changeEmail(event.target.value)}
        error={invalid ?? emailErrorOf(send.error)}
      />
      {sendError && (
        <p role="alert" className="text-small text-wrong">
          {sendError}
        </p>
      )}
      <Button type="submit" className="py-4" pending={send.isPending} disabled={disabled || busy || resendSeconds > 0}>
        {sendButtonText('인증번호 받기', flow)}
      </Button>
      <div className="flex items-center justify-between gap-4">
        <Button variant="secondary" disabled={disabled || isLocked} onClick={() => isReady() && flow.enter()}>
          받은 번호가 있어요
        </Button>
        <AuthLink to="/login">로그인으로</AuthLink>
      </div>
    </form>
  )
}
