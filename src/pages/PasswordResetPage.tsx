import { useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { AuthLink } from '@/features/account/AuthLink'
import { CodeInput } from '@/features/account/CodeInput'
import { codeErrorText, passwordError } from '@/features/account/emailCodeText'
import { EmailStep } from '@/features/account/EmailStep'
import { PasswordInput } from '@/features/account/PasswordInput'
import { useResetPassword, useSendResetCode } from '@/features/account/queries'
import { StepHeader } from '@/features/account/StepHeader'
import { useEmailCode } from '@/features/account/useEmailCode'
import { ApiError } from '@/shared/api/client'
import { Button } from '@/shared/ui/Button'

/** 가입하지 않은 이메일도 화면과 글이 같다 (D01) */
export function PasswordResetPage() {
  const navigate = useNavigate()
  const { state } = useLocation()
  const reset = useResetPassword()
  const [password, setPassword] = useState('')
  const [invalid, setInvalid] = useState<Record<string, string | undefined>>({})
  const flow = useEmailCode(useSendResetCode(), () => {
    setInvalid({})
    reset.reset()
  })

  const error = reset.error instanceof ApiError ? reset.error : null
  /** 바뀌었는지 모른다. 다시 보내면 이미 쓴 번호라 틀렸다고 나온다 (API명세서 1-5) */
  const isUnknown = error?.status === 0
  const errorOf = (field: string) => invalid[field] ?? error?.fields.find((one) => one.name === field)?.message
  const hasFailed = error && !isUnknown && !codeErrorText(error) && !['email', 'emailCode', 'newPassword'].some(errorOf)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (reset.isPending || flow.send.isPending || isUnknown) return
    const errors = { code: /^\d{6}$/.test(flow.code) ? undefined : '메일로 받은 숫자 6자리를 넣어 주세요.', newPassword: passwordError(password) }
    setInvalid(errors)
    if (Object.values(errors).some(Boolean)) return
    flow.send.reset()
    reset.mutate(
      { email: flow.email.trim(), emailCode: flow.code, newPassword: password },
      { onSuccess: () => void navigate('/login', { replace: true, state: { ...state, step: undefined, passwordChanged: true } }) },
    )
  }

  return (
    <div className="flex flex-col gap-6 break-keep">
      <StepHeader title="비밀번호 재설정" flow={flow} disabled={reset.isPending || flow.send.isPending} />
      {!flow.isStep2 ? (
        <EmailStep flow={flow} busy={reset.isPending}>{flow.isReloaded && <p className="text-small">번호를 이미 받았으면 [받은 번호가 있어요]를 눌러 이어서 하세요.</p>}</EmailStep>
      ) : (
        <form noValidate onSubmit={submit} className="flex flex-col gap-4">
          {flow.isSent && <p>가입한 이메일이면 인증번호를 보냈어요.</p>}
          {errorOf('email') && (
            <p role="alert" className="text-small text-wrong">
              {errorOf('email')}
            </p>
          )}
          <CodeInput
            flow={flow}
            error={invalid.code ?? codeErrorText(error) ?? errorOf('emailCode')}
            disabled={reset.isPending}
          />
          <PasswordInput
            label="새 비밀번호 (10~64자)"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={errorOf('newPassword')}
          />
          <p className="text-small text-muted">바꾸면 모든 기기에서 로그아웃돼요.</p>
          {(isUnknown || hasFailed) && (
            <p role="alert" className="text-small text-wrong">
              {isUnknown ? '바뀌었는지 확인하지 못했어요. 새 비밀번호로 로그인해 보세요.' : '비밀번호를 바꾸지 못했어요. 넣은 값은 그대로 있어요.'}
            </p>
          )}
          {isUnknown ? (
            <AuthLink to="/login">로그인하기</AuthLink>
          ) : (
            <Button type="submit" className="py-4" pending={reset.isPending} disabled={flow.send.isPending}>
              {reset.isPending ? '바꾸는 중' : hasFailed ? '다시 시도' : '비밀번호 바꾸기'}
            </Button>
          )}
        </form>
      )}
    </div>
  )
}
