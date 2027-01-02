import type { QueryClient } from '@tanstack/react-query'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { Choice } from './types'

/** 풀던 문제 하나와 고르던 답. 조회 결과와 함께 두어, 계정이 바뀌면 app/queryClient.ts가 같이 지운다 (Crewdy-docs#168) */
interface Draft {
  /** 어느 문제인지. 예: study-31 */
  question: string
  /** 그 문제를 낼 수 있는 날 (서버가 준 날짜). 날이 바뀌어도 낼 수 있으면 null */
  date: string | null
  /** 아직 고르지 않았으면 null */
  choice: Choice | null
  /** 풀던 중에 로그인이 끝났거나 새로고침했다. 이때만 되살린다 */
  resume: boolean
}

export const draftKey = ['draft'] as const

const readDraft = (queryClient: QueryClient) => queryClient.getQueryData<Draft>(draftKey)

/** 로그인이 끝났을 때 부른다. 풀던 문제가 없으면 아무 일도 없다 */
export const keepDraft = (queryClient: QueryClient) =>
  queryClient.setQueryData<Draft>(draftKey, (draft) => draft && { ...draft, resume: true })

const STORAGE_KEY = 'draft'

/** 이 탭에만 둔 것. 정답, 이름, 이메일은 넣지 않는다 */
interface SavedDraft {
  accountId: number
  /** 풀던 화면. 새로고침한 것인지 본다 */
  path: string
  draft: Draft
}

/** 새로고침해도 남게 이 탭에 적는다. 고르던 답을 지웠으면 같이 지운다. 저장소를 못 쓰면 새로고침할 때만 사라진다 */
export function saveDraft(queryClient: QueryClient, accountId: number | null, path: string) {
  const draft = readDraft(queryClient)
  try {
    if (draft && accountId !== null) sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ accountId, path, draft } satisfies SavedDraft))
    else sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // 저장소가 막힌 브라우저
  }
}

/**
 * 앱을 켤 때 새로고침하기 전의 답을 되살리고, 그 답을 고른 계정을 준다. 없으면 null.
 * 다른 화면을 열었으면 스스로 나간 것이라 버린다. 로그인 화면은 풀던 화면으로 돌아가는 길이라 남긴다.
 */
export function restoreDraft(queryClient: QueryClient, path: string): number | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as SavedDraft | null
    if (saved?.draft && (saved.path === path || path === '/login')) {
      queryClient.setQueryData<Draft>(draftKey, { ...saved.draft, resume: true })
      return saved.accountId
    }
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // 저장소가 막혔거나 내용이 깨졌다
  }
  return null
}

/** 날짜가 바뀌었으면 지운다. 고르던 답을 지웠으면 true */
export function dropOldDraft(queryClient: QueryClient, today: string) {
  const draft = readDraft(queryClient)
  if (!draft?.date || draft.date === today) return false
  queryClient.removeQueries({ queryKey: draftKey })
  return draft.choice !== null
}

/** 화면을 열 때, 다시 로그인했거나 새로고침해서 이어 풀 문제. 없으면 null */
export function useResumedQuestion() {
  const queryClient = useQueryClient()
  return useState(() => {
    const draft = readDraft(queryClient)
    return draft?.resume ? draft.question : null
  })[0]
}

/** 되살릴 문제를 찾지 못했으면 지운다. 두면 화면을 열 때마다 다시 찾는다 */
export function useDropDraft(notFound: boolean) {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (notFound) queryClient.removeQueries({ queryKey: draftKey })
  }, [queryClient, notFound])
}

/** 고른 답을 들고 있는다. 풀던 중에 로그인이 끝났거나 새로고침했으면 되살리고, 그냥 나가면 버린다 */
export function useChoice<T extends Choice>(question: string, date: string | null) {
  const queryClient = useQueryClient()
  const [restored] = useState(() => {
    const draft = readDraft(queryClient)
    return draft?.resume && draft.question === question ? { choice: draft.choice as T | null } : null
  })
  const [choice, setChoice] = useState<T | null>(restored?.choice ?? null)

  useEffect(() => {
    // 고르기 전에도 적어 둔다. 돌아왔을 때 앞에 쓴 시간을 모른다는 것을 알 수 있다
    queryClient.setQueryData<Draft>(draftKey, { question, date, choice, resume: false })
    return () => {
      if (!readDraft(queryClient)?.resume) queryClient.removeQueries({ queryKey: draftKey })
    }
  }, [queryClient, question, date, choice])

  return {
    choice,
    setChoice,
    /** 로그인이 끝났거나 새로고침했다가 돌아온 문제다. 앞에 쓴 시간을 알 수 없다 */
    restored: restored !== null,
    /** 답을 냈으면 부른다 */
    forget: () => queryClient.removeQueries({ queryKey: draftKey }),
  }
}
