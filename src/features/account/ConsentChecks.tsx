import { ConsentDetail } from './ConsentDetail'
import type { Consent } from './types'

interface ConsentChecksProps {
  items: Consent['items']
  checked: string[]
  /** 꼭 필요한데 체크하지 않은 것을 알린다 */
  showMissing: boolean
  /** 보내는 동안 막는다 */
  disabled: boolean
  onChange: (checked: string[]) => void
}

/** 하나씩 따로 체크한다. "모두 동의"는 두지 않는다 (동의_문구 1장) */
export function ConsentChecks({ items, checked, showMissing, disabled, onChange }: ConsentChecksProps) {
  return (
    <ul className="flex flex-col gap-3">
      {items.map(({ code, required, label, description, detail }) => {
        const isChecked = checked.includes(code)
        const isMissing = showMissing && required && !isChecked
        return (
          <li key={code} className="rounded-lg border border-line bg-white px-3 py-2">
            <label className="flex min-h-touch cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={isChecked}
                disabled={disabled}
                aria-invalid={isMissing || undefined}
                aria-describedby={isMissing ? `${code}-error` : undefined}
                onChange={() => onChange(isChecked ? checked.filter((one) => one !== code) : [...checked, code])}
                className="size-6 shrink-0 accent-primary"
              />
              {label}
            </label>
            {description && <p className="text-small text-muted">{description}</p>}
            {isMissing && (
              <p id={`${code}-error`} className="text-small text-wrong">
                {code === 'AGE_18' ? '만 18세 이상만 가입할 수 있어요' : '동의해야 가입할 수 있어요'}
              </p>
            )}
            {detail && <ConsentDetail blocks={detail} />}
          </li>
        )
      })}
    </ul>
  )
}
