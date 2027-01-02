import type { Consent } from '@/features/account/types'
import text from './consent.json'
import { MockError } from './handler'

/** 글의 원본은 docs의 동의_문구다. consent.json은 backend의 것과 같다 */
export const consent = text as Consent

/** 읽은 글이 지금 글이 아니면 400 (API명세서 2장) */
export function checkConsentVersion(version: unknown) {
  if (version === consent.version) return
  throw new MockError(400, 'INVALID_INPUT', '입력한 내용을 확인해 주세요.', [{ name: 'consentVersion', message: '동의 내용이 바뀌었어요. 다시 확인해 주세요.' }])
}
