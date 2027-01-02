/** 문의할 곳 (D-115). 주소는 레포에 적지 않고 빌드할 때 넣는다. 로그인하지 못한 사람도 볼 수 있어야 한다 */
export function Contact() {
  const email = import.meta.env.VITE_CONTACT_EMAIL
  return (
    <p className="text-small text-muted wrap-anywhere">
      {email ? (
        <>
          문의:{' '}
          {/* 메일 앱이 없는 PC에서도 베껴 쓸 수 있게 주소를 글로 보인다 */}
          <a href={`mailto:${email}`} className="inline-flex min-h-touch items-center text-primary underline">
            {email}
          </a>
        </>
      ) : (
        '문의할 곳은 준비하고 있어요.'
      )}
    </p>
  )
}
