import { Button } from '@/shared/ui/Button'
import { focusOnShow } from '@/shared/ui/focusOnShow'
import type { EmailCode } from './useEmailCode'

/** 제목과 몇 단계인지. 2단계에는 [뒤로 가기]가 있다 */
export function StepHeader({ title, flow, disabled }: { title: string; flow: EmailCode; disabled: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <h1 key={String(flow.isStep2)} ref={focusOnShow} tabIndex={-1} className="text-title outline-none">
        {title} <span className="text-small font-normal text-muted">{flow.isStep2 ? '2/2' : '1/2'}</span>
      </h1>
      {flow.isStep2 && (
        <Button variant="secondary" disabled={disabled} onClick={flow.back}>
          뒤로 가기
        </Button>
      )}
    </div>
  )
}
