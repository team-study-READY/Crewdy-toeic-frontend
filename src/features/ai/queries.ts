import { focusManager, onlineManager, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { inBackground } from '@/shared/api/client'
import { getAnalysis } from './api'
import type { Analysis } from './types'

export const analysisKey = ['analysis'] as const

const POLL_MS = 2_000

/** 아직 만드는 중이다. expectedDate가 있으면 그날 것이 아닌 분석도 기다린다 (화면설계 3-4) */
export const isWaiting = ({ status, date }: Analysis, expectedDate?: string) =>
  status === 'PENDING' || (date !== null && expectedDate !== undefined && date !== expectedDate)

export function useAnalysis(polling: boolean, expectedDate?: string) {
  const query = useQuery({ queryKey: analysisKey, queryFn: getAnalysis })
  const { data, isSuccess, refetch } = query
  const isPolling = polling && isSuccess && isWaiting(data, expectedDate)
  // refetchInterval은 화면을 열 때의 요청과 나눌 수 없어 직접 센다
  useEffect(() => {
    if (!isPolling) return
    const timer = setInterval(() => {
      if (focusManager.isFocused() && onlineManager.isOnline()) void inBackground(() => refetch({ cancelRefetch: false }))
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [isPolling, refetch])
  return query
}
