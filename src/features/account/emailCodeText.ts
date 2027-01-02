import { ApiError } from '@/shared/api/client'
import type { EmailCode } from './useEmailCode'

/** 서버가 준 이메일 칸의 오류 */
export const emailErrorOf = (error: Error | null) => (error instanceof ApiError ? error.fields.find(({ name }) => name === 'email')?.message : undefined)

/** 번호를 받지 못한 까닭. 이메일 칸의 오류와 바뀐 동의 글은 그 자리에 따로 보인다 */
export function sendErrorText(error: Error | null, resendSeconds: number) {
  if (!(error instanceof ApiError) || emailErrorOf(error) || error.fields.some(({ name }) => name === 'consentVersion')) return undefined
  if (error.code === 'MAIL_LIMIT_REACHED') return '오늘은 메일을 더 보낼 수 없어요. 내일 다시 시도해 주세요.'
  if (error.status !== 429) return '인증번호를 보내지 못했어요. 넣은 값은 그대로 있어요.'
  return resendSeconds > 0 || error.retryAfterSeconds === null ? '조금 전에 번호를 보냈어요. 먼저 받은 번호는 만료되기 전까지 쓸 수 있어요.' : undefined
}

/** 번호를 청하는 버튼의 글. 500이거나 응답이 없었으면 [다시 시도]다 (화면설계 3-10) */
export function sendButtonText(label: string, { send, resendSeconds }: EmailCode) {
  if (send.isPending) return '보내는 중'
  if (resendSeconds > 0) return `${label} (${waitText(resendSeconds)})`
  return sendErrorText(send.error, 0) && !(send.error instanceof ApiError && send.error.status === 429) ? '다시 시도' : label
}

/** 번호가 틀렸거나 만료됐을 때만 글이 있다 */
export function codeErrorText(error: Error | null) {
  if (!(error instanceof ApiError)) return undefined
  if (error.code === 'INVALID_EMAIL_CODE') return '인증번호가 맞지 않아요. 다시 확인하거나 새로 받아 주세요.'
  if (error.code === 'EXPIRED_EMAIL_CODE') return '인증번호가 만료됐어요. 새로 받아 주세요.'
  return undefined
}

/** 하루에 받을 수 있는 수를 넘기면 몇 시간을 기다린다 */
function waitText(seconds: number) {
  if (seconds < 60) return `${seconds}초 뒤`
  if (seconds < 3_600) return `${Math.ceil(seconds / 60)}분 뒤`
  return `${Math.ceil(seconds / 3_600)}시간 뒤`
}

/** 10~64자 (D-097). 공백을 지우지 않는다 */
export function passwordError(password: string) {
  const { length } = [...password]
  return length < 10 || length > 64 ? '10자부터 64자까지 넣어 주세요.' : undefined
}
