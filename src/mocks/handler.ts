import type { FieldError } from '@/shared/api/client'

export interface MockRequest {
  params: Record<string, string | undefined>
  query: URLSearchParams
  body: unknown
}

export interface MockHandler {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH'
  /** 예: /api/study/items/:itemId/answer */
  path: string
  handle: (request: MockRequest) => unknown
  /** 넣지 않으면 200 */
  status?: 201 | 204
}

/** API명세서 1-6의 오류 응답이 된다. */
export class MockError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** 400에서만 채운다 */
    readonly fields: FieldError[] = [],
    /** 429에서만 넣는다 */
    readonly retryAfterSeconds?: number,
  ) {
    super(message)
  }
}
