export interface FieldError {
  name: string
  message: string
  row?: number | null
}

/** 응답이 없으면(연결 끊김, 시간 초과) status가 0, code가 '-'다. 화면은 message가 아니라 code로 동작을 나눈다 (API명세서 1-6). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: FieldError[] = [],
    /** 429에서 다시 할 수 있을 때까지 남은 초. 서버가 알려 주지 않으면 null */
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** 로그인하지 않았거나 세션이 끝났다. 비밀번호가 틀린 LOGIN_FAILED는 아니다. 모르는 code의 401은 상태로 본다 (API명세서 1-6) */
export const isLoggedOut = (error: unknown) => error instanceof ApiError && error.status === 401 && error.code !== 'LOGIN_FAILED'

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH'

/** 파일 등록처럼 오래 걸리는 요청은 request의 마지막 값으로 늘린다 */
const TIMEOUT_MS = 10_000

/** 로그인과 로그아웃을 하면 값이 바뀐다. 따로 보관하지 않고 보낼 때마다 읽는다 (API명세서 1-1) */
const readCsrfToken = () => /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1]

let isBackground = false

/** 누르지 않았는데 저절로 보낼 때 쓴다. run이 바로 부르는 request에 X-Background를 넣어, 서버가 로그인이 이어지는 시간을 늘리지 않게 한다 (API명세서 1-1) */
export function inBackground<T>(run: () => T): T {
  isBackground = true
  try {
    return run()
  } finally {
    isBackground = false
  }
}

async function send(method: Method, path: string, body: unknown, timeoutMs: number, background: boolean) {
  const headers = new Headers()
  if (background) headers.set('X-Background', 'true')
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  const token = method === 'GET' ? undefined : readCsrfToken()
  if (token) headers.set('X-XSRF-TOKEN', token)
  try {
    const response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    // 본문을 받다가 끊긴 것도 연결 끊김이다
    return { response, text: await response.text() }
  } catch {
    throw new ApiError(0, '-', '연결이 끊겼어요. 다시 시도해 주세요.')
  }
}

function parse(text: string) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** features/<도메인>/api.ts에서만 부른다. 연결이 끊겨도 스스로 다시 보내지 않는다. 로그인이 끝난 401은 app/queryClient.ts가 받는다. */
export async function request<T>(method: Method, path: string, body?: unknown, timeoutMs = TIMEOUT_MS): Promise<T> {
  const background = isBackground
  let { response, text } = await send(method, path, body, timeoutMs, background)
  if (response.status === 403 && parse(text)?.code === 'CSRF_INVALID') {
    // 토큰이 틀린 요청은 서버가 처리하지 않았다. 쿠키를 새로 받고 한 번만 다시 보낸다
    await send('GET', '/api/me', undefined, TIMEOUT_MS, background)
    ;({ response, text } = await send(method, path, body, timeoutMs, background))
  }
  if (response.status === 204) return undefined as T
  const json = parse(text)
  if (!response.ok || json === null) {
    throw new ApiError(
      response.status,
      json?.code ?? 'INTERNAL_ERROR',
      json?.message ?? '잠시 뒤 다시 시도해 주세요.',
      json?.fields,
      Number(response.headers.get('Retry-After')) || null,
    )
  }
  return json as T
}
