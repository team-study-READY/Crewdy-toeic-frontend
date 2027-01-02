# Crewdy-frontend

Vite + React 앱 하나 (학습자·관리자). 구조는 [코드컨벤션_FE](https://github.com/Team-Crewdy-READY/Crewdy-docs/blob/develop/docs/05-convention/코드컨벤션_FE.md), 버전은 [기술스택](https://github.com/Team-Crewdy-READY/Crewdy-docs/blob/develop/docs/01-overview/기술스택.md).

무엇을 만드는지는 [도메인 문서](https://github.com/Team-Crewdy-READY/Crewdy-docs/blob/develop/docs/02-planning/domains/README.md)의 「프론트엔드」 절에 있다.

**지금은 가짜 데이터로 움직이는 프로토타입만 만든다.** 화면 목록은 [기획안 4장](https://github.com/Team-Crewdy-READY/Crewdy-docs/blob/develop/docs/02-planning/토익_학습앱_기획안.md)에 있다.

## 실행

Node.js 24가 필요하다. `pnpm`이 없으면 아래의 `pnpm`을 `corepack pnpm`으로 바꿔 쓴다.

```
pnpm install
pnpm dev
```

| 명령 | 데이터 |
| --- | --- |
| `pnpm dev` · `pnpm build:mock` | 가짜 데이터. 서버가 없어도 된다 |
| `pnpm dev:server` · `pnpm build` | 실서버. 개발할 때는 `/api`를 `localhost:8080`의 백엔드로 넘긴다 |

**가짜 데이터에는 정답이 있어서 `pnpm build`에는 넣지 않는다.** 들어가면 CI가 실패한다. Vercel은 `build:mock`을 쓴다 (`vercel.json`).

올리기 전에 `pnpm lint && pnpm typecheck && pnpm test && pnpm build`를 돌린다.

## 화면을 만들 때

- 맡은 화면은 `src/pages/`의 파일에서 시작한다. 경로와 메뉴는 이미 이어져 있다 (`src/app/routes.tsx`).
- 문제를 푸는 화면은 `SolvingFrame`으로 감싼다. 아래쪽 메뉴가 숨고 나가기와 진행이 보인다.
- 색·글자·여백은 `src/index.css`에 있는 이름만 쓴다 (`bg-primary`, `text-small`, `p-4`). 없는 값은 클래스가 만들어지지 않는다.
- 새 API는 `features/<도메인>/`의 `types.ts`·`api.ts`·`queries.ts`에 쓰고, 가짜 응답은 `mocks/`에 도메인 파일로 만들어 `mocks/server.ts`에 더한다.
- 주소 끝에 `?mock=loading`이나 `?mock=error`를 붙이면 불러오는 중과 오류 화면을 볼 수 있다. `&api=/api/me/plan`을 더하면 그 API만 그렇게 된다.
- 앱은 로그인된 채로 시작한다. `?mock=expired`를 붙이면 로그인이 끝난 채로 시작하고, 다시 로그인할 가짜 계정은 `src/mocks/auth.ts`에 있다. 가입과 비밀번호 재설정은 `/signup?mock=expired`, `/password/reset?mock=expired`로 연다. 인증번호는 늘 `123456`이고 브라우저 콘솔에도 보인다. `/admin`으로 시작하는 주소로 열면 콘텐츠 관리자다.
- `?time=23:44:50`을 붙이면 앱을 연 시각이 그때(KST)가 된다. 종료 알림을 볼 때 `?state=l2&time=23:44:50`처럼 쓴다.
- `?state=l2`를 붙이면 며칠 푼 사람으로 시작한다. 홈의 상태는 `skipped`, `solving`, `done`, `noweak`, `short`, `empty`다 (`src/mocks/scenarios.ts`). `l3`는 AI 분석에 동의하지 않은 사람이다. `closed`는 자정이 지난 화면이라 새 답을 내면 다음 날로 넘어가고, `nextday`는 넘어간 뒤다. 분석 칸은 `l2done`(기다린 뒤 AI 예시 문장), `pending`(계속 기다림), `fallback`(정해진 문장), `done`(분석 없음)이고, 개념 자료는 `lesson`에만 있다. 콘텐츠 관리는 `rights`(허락이 중지된 문제), `fewlearners`(학습한 사람이 5명보다 적음)다.
- 답은 메모리에만 남아서 새로고침하면 처음으로 돌아간다.

## 배포

구조와 순서는 docs의 시스템설계 4-1·4-2에 있다. **키는 코드에 적지 않는다.** GitHub 환경의 Secrets에만 둔다.

처음 한 번 준비한다. **환경과 제한을 먼저 저장한 뒤에 배포 워크플로를 `develop`에 머지한다.** 없는 환경으로 실행하면 승인 규칙이 없는 환경이 저절로 생긴다. 백엔드 레포의 환경은 여기에 적용되지 않는다.

| 어디 | 무엇 |
| --- | --- |
| GitHub 환경 `demo`, `production` | `production`에는 승인자와 `main` 제한을, `demo`에는 `develop`과 `main` 제한을 건다. `production`은 스스로 승인하지 못하게 하고(Prevent self-review), 관리자도 건너뛰지 못하게 한다("Allow administrators to bypass configured protection rules"를 끈다) |
| 두 환경의 Secrets | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `WEB_BUCKET`, `CLOUDFRONT_DISTRIBUTION_ID`. OIDC 권한을 받은 환경에는 `AWS_ROLE_ARN`. 있으면 액세스 키 대신 OIDC로 접속한다 |
| GitHub 레포 변수 | `AWS_REGION` |
| 배포 키의 권한 | 자기 환경의 버킷에 `s3:PutObject`, 자기 환경의 배포에 `cloudfront:CreateInvalidation`. **`demo`의 키로 운영에 닿지 않아야 한다** |
| S3 버킷 | 환경마다 하나. 퍼블릭 액세스를 모두 막고 CloudFront만 읽게 한다(OAC) |
| CloudFront | 환경마다 하나. 기본 경로는 S3로 보내고 `deploy/cloudfront-function.js`를 뷰어 요청에 건다. `/api/*`는 백엔드로 보내고 캐시하지 않으며, 쿠키·헤더·쿼리를 넘기고 모든 메서드를 허용한다. **오류 페이지 설정은 쓰지 않는다.** 나머지 설정은 docs의 아키텍처 9-2·9-5를 따른다 |

**배포를 켜기 전에:** 로그인이 들어오기 전에는 시연도 바깥에 열지 않는다. 키를 나누고 `demo`의 키로 운영에 닿지 않는 것을 **확인하기 전에는** 운영에 배포하지 않는다.

- **배포:** Actions > deploy > Run workflow에서 환경을 고른다. 운영은 브랜치를 `main`으로 고르고 승인을 받는다. 백엔드도 바뀌었으면 백엔드를 먼저 올린다. 빌드 결과는 하루만 남으므로, 운영 승인이 하루를 넘겨 올리기가 실패하면 Run workflow로 다시 실행한다.
- **되돌리기:** 앞의 커밋 번호를 적어 다시 배포한다.
- 옛 파일은 S3에서 지우지 않는다. 앞의 화면을 열어 둔 사람이 계속 쓴다.
- **스크립트 검사:** Linux에서 `bash deploy/test.sh`. CI에서도 돈다.
- **Vercel은 그대로 둔다.** 가짜 데이터로 화면만 보는 곳이고 AWS와 이어지지 않는다. 시연 서버를 열기 전에 화면에 "예시 화면"이라고 표시한다 (docs의 아키텍처 9-2).

## 옮겨 온 이력

이 코드는 Crewdy-docs의 `frontend/`에서 이력과 함께 옮겼다. **옛 커밋 메시지의 `#66` 같은 번호는 docs 레포의 이슈와 PR 번호다.** 이 레포의 번호가 아니다.
