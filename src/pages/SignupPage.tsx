import { useState, type FormEvent } from 'react'
import { Navigate, useNavigationType } from 'react-router'
import { AuthLink } from '@/features/account/AuthLink'
import { CodeInput } from '@/features/account/CodeInput'
import { ConsentChecks } from '@/features/account/ConsentChecks'
import { codeErrorText, passwordError } from '@/features/account/emailCodeText'
import { EmailStep } from '@/features/account/EmailStep'
import { homeOf } from '@/features/account/firstPath'
import { PasswordInput } from '@/features/account/PasswordInput'
import { isConsentChanged, useConsent, useMe, useSendSignupCode, useSignup } from '@/features/account/queries'
import { StepHeader } from '@/features/account/StepHeader'
import { useEmailCode } from '@/features/account/useEmailCode'
import { ApiError } from '@/shared/api/client'
import { Button } from '@/shared/ui/Button'
import { ErrorState } from '@/shared/ui/ErrorState'
import { Input } from '@/shared/ui/Input'
import { LoadingState } from '@/shared/ui/LoadingState'

/** 화면에 보이는 이름. 앞뒤 공백을 빼고 1~30자이고, 보이지 않는 글자만 있으면 안 된다 (D-097) */
function nameError(name: string) {
  if (/^[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]*$/u.test(name)) return '이름을 넣어 주세요.'
  return [...name].length > 30 ? '30자까지 넣어 주세요.' : undefined
}

export function SignupPage() {
  // 주소로 열거나 새로고침했을 때만 이미 로그인했는지 본다. 단계를 오갈 때는 다시 묻지 않는다
  const navigationType = useNavigationType()
  const [asksMe] = useState(navigationType === 'POP')
  const me = useMe(asksMe)
  const consent = useConsent()
  const signup = useSignup()
  /** 체크한 것과 그때 읽은 글의 버전. 글이 바뀌면 체크는 없던 것이 된다 */
  const [agreed, setAgreed] = useState<{ version: string | null; codes: string[] }>({ version: null, codes: [] })
  const [showMissing, setShowMissing] = useState(false)
  const [wasRejected, setWasRejected] = useState(false)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [invalid, setInvalid] = useState<Record<string, string | undefined>>({})

  const sendCode = useSendSignupCode()
  const flow = useEmailCode(async (email) => {
    try {
      await sendCode({ email, consentVersion: agreed.version! })
    } catch (error) {
      if (isConsentChanged(error)) askAgain()
      throw error
    }
  }, clearErrors)

  const version = consent.data?.version
  const checked = agreed.version === version ? agreed.codes : []
  const isChanged = wasRejected || (version !== undefined && agreed.version !== null && agreed.version !== version)

  function clearErrors() {
    setInvalid({})
    signup.reset()
  }

  /** 동의의 글이 바뀌었다. 체크를 모두 끄고 1단계에서 새 글을 보인다. 넣은 값과 번호는 남는다 (D-099) */
  function askAgain() {
    setAgreed({ version: null, codes: [] })
    setWasRejected(true)
    flow.leave()
  }

  function checkConsent() {
    const isMissing = !consent.data || consent.data.items.some(({ code, required }) => required && !checked.includes(code))
    setShowMissing(isMissing)
    return !isMissing
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (signup.isPending || flow.send.isPending || isUnknown || isTaken) return
    const errors = {
      code: /^\d{6}$/.test(flow.code) ? undefined : '메일로 받은 숫자 6자리를 넣어 주세요.',
      name: nameError(name.trim()),
      password: passwordError(password),
    }
    setInvalid(errors)
    if (Object.values(errors).some(Boolean)) return
    flow.send.reset()
    signup.mutate(
      { name: name.trim(), email: flow.email.trim(), password, emailCode: flow.code, consentVersion: agreed.version!, aiConsent: agreed.codes.includes('AI_ANALYSIS') },
      {
        onError: (error) => {
          if (!isConsentChanged(error)) return
          signup.reset()
          askAgain()
        },
      },
    )
  }

  // 가입하면 로그인된 채라 목표 설정으로 간다 (D-096)
  if (me.data) return <Navigate to={homeOf(me.data)} replace />
  if (me.isLoading && !me.isFetchedAfterMount) return <LoadingState />

  const error = signup.error instanceof ApiError ? signup.error : null
  /** 가입됐는지 모른다. 다시 보내면 이미 쓴 번호라 틀렸다고 나온다 (API명세서 1-5) */
  const isUnknown = error?.status === 0
  const isTaken = error?.code === 'EMAIL_TAKEN'
  const errorOf = (field: string) => invalid[field] ?? error?.fields.find((one) => one.name === field)?.message
  const codeError = invalid.code ?? codeErrorText(error) ?? errorOf('emailCode')
  const hasFailed = error && !isUnknown && !isTaken && !codeErrorText(error) && !['email', 'emailCode', 'name', 'password'].some(errorOf)

  return (
    <div className="flex flex-col gap-6 break-keep">
      <StepHeader title="가입하기" flow={flow} disabled={signup.isPending || flow.send.isPending} />
      {!flow.isStep2 ? (
        <EmailStep flow={flow} check={checkConsent} disabled={!consent.data} busy={signup.isPending}>
          {flow.isReloaded && <p className="text-small">번호를 이미 받았으면 [받은 번호가 있어요]를 눌러 이어서 하세요.</p>}
          {isChanged && (
            <p role="alert" className="text-small text-wrong">
              동의 내용이 바뀌었어요. 다시 확인해 주세요.
            </p>
          )}
          {consent.data ? (
            <ConsentChecks
              items={consent.data.items}
              checked={checked}
              showMissing={showMissing}
              disabled={signup.isPending || flow.send.isPending}
              onChange={(codes) => {
                flow.leave()
                setWasRejected(false)
                setAgreed({ version: consent.data.version, codes })
              }}
            />
          ) : consent.isError ? (
            <ErrorState onRetry={() => consent.refetch()} />
          ) : (
            <LoadingState />
          )}
        </EmailStep>
      ) : (
        <form noValidate onSubmit={submit} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="wrap-anywhere">{flow.email.trim()}</span>
            <Button variant="secondary" disabled={signup.isPending || flow.send.isPending} onClick={flow.back}>
              이메일 바꾸기
            </Button>
          </div>
          {errorOf('email') && (
            <p role="alert" className="text-small text-wrong">
              {errorOf('email')}
            </p>
          )}
          {flow.isSent && <p className="text-small">메일이 안 오면 스팸함을 봐 주세요. 이미 가입했다면 안내 메일이 가요.</p>}
          <CodeInput flow={flow} error={codeError} disabled={signup.isPending} />
          <Input
            label="이름 (화면에 보여요. 실명이 아니어도 돼요)"
            autoComplete="nickname"
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={errorOf('name')}
          />
          <PasswordInput
            label="비밀번호 (10~64자)"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            error={errorOf('password')}
          />
          {(isUnknown || isTaken || hasFailed) && (
            <p role="alert" className="text-small text-wrong">
              {isUnknown ? '가입됐는지 확인하지 못했어요. 로그인해 보세요.' : isTaken ? '이미 가입한 이메일이에요.' : '가입하지 못했어요. 넣은 값은 그대로 있어요.'}
            </p>
          )}
          {isUnknown || isTaken ? (
            <AuthLink to="/login">로그인하기</AuthLink>
          ) : (
            <Button type="submit" className="py-4" pending={signup.isPending} disabled={flow.send.isPending}>
              {signup.isPending ? '가입하는 중' : hasFailed ? '다시 시도' : '가입하기'}
            </Button>
          )}
        </form>
      )}
    </div>
  )
}
