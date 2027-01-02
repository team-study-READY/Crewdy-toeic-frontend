import { isLoggedOut, request } from '@/shared/api/client'
import type { AiConsentChange, Consent, Goal, Me, SignupRequest } from './types'

export const getMe = () => request<Me>('GET', '/api/me')

/** 바꾼 칸만 보낸다. 모두 건너뛰면 {} (API명세서 2장) */
export const saveGoal = (changes: Partial<Goal>) => request<Me>('PUT', '/api/me/goal', changes)

/** 로그인하면 CSRF 쿠키가 바뀌어 GET /api/me를 다시 부른다 (API명세서 1-1) */
export async function login(body: { email: string; password: string }) {
  await request<Me>('POST', '/api/auth/login', body)
  return getMe()
}

export async function logout() {
  try {
    await request<void>('POST', '/api/auth/logout')
  } catch (error) {
    // 이미 로그인이 끝나 있었으면 로그아웃한 것과 같다 (화면설계 3-11)
    if (!isLoggedOut(error)) throw error
  }
  // 바뀐 CSRF 쿠키만 받는다 (API명세서 1-1). 답은 401이 맞고 기다리지 않는다
  void getMe().catch(() => {})
}

export const getConsent = () => request<Consent>('GET', '/api/auth/consent')

export const saveAiConsent = (change: AiConsentChange) => request<Me>('PUT', '/api/me/ai-consent', change)

export const sendSignupCode = (body: { email: string; consentVersion: string }) => request<void>('POST', '/api/auth/email-codes', body)

/** 로그인처럼 바뀐 CSRF 쿠키를 받는다. 가입은 이미 됐으므로 그 조회가 실패해도 가입한 것으로 본다 */
export async function signup(body: SignupRequest) {
  const me = await request<Me>('POST', '/api/auth/signup', body)
  return getMe().catch(() => me)
}

export const sendResetCode = (email: string) => request<void>('POST', '/api/auth/password-resets', { email })

export const resetPassword = (body: { email: string; emailCode: string; newPassword: string }) => request<void>('PUT', '/api/auth/password-resets', body)
