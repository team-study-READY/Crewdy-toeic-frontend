import { Button } from '@/shared/ui/Button'
import { Input } from '@/shared/ui/Input'
import { emailErrorOf, sendButtonText, sendErrorText } from './emailCodeText'
import type { EmailCode } from './useEmailCode'

interface CodeInputProps {
  flow: EmailCode
  error?: string
  disabled: boolean
}

/** 2단계의 인증번호 칸, 남은 시간, [다시 받기] */
export function CodeInput({ flow, error, disabled }: CodeInputProps) {
  const { send, secondsLeft, resendSeconds } = flow
  const sendError = emailErrorOf(send.error) ?? sendErrorText(send.error, resendSeconds)
  return (
    <div className="flex flex-col items-start gap-2">
      <Input
        className="w-full"
        label="인증번호 6자리"
        labelAction={flow.isSent && <span className="text-small text-muted">{`남은 시간 ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`}</span>}
        inputMode="numeric"
        autoComplete="one-time-code"
        value={flow.code}
        // 메일에서 붙여 넣으면 공백이 섞인다
        onChange={(event) => flow.setCode(event.target.value.replace(/\s/g, ''))}
        error={error}
      />
      <p className="text-small text-muted">마지막에 받은 번호만 쓸 수 있어요.</p>
      {sendError && (
        <p role="alert" className="text-small text-wrong">
          {sendError}
        </p>
      )}
      <Button
        variant="secondary"
        pending={send.isPending}
        disabled={disabled || resendSeconds > 0}
        onClick={() => send.mutate(flow.email.trim())}
      >
        {sendButtonText('다시 받기', flow)}
      </Button>
    </div>
  )
}
