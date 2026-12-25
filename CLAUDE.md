# ERD 아카데미 인수인계

이 파일은 새 Claude Code 세션이 자동으로 읽어요. 사람이 읽어도 되는 인수인계 문서예요. (2026-12-25 기준)

수업에서 학생들이 조별로 함께 ERD를 그리는 사이트예요. 학생은 이름, 숫자 4자리 비밀번호, 조를 넣고 로그인해요. Claude 같은 AI 앱도 MCP로 연결해서 ERD를 읽고 고칠 수 있어요.

- 사이트: https://ch1215-z.github.io/erd-academy/ (관리자 화면은 주소 뒤에 `#admin`)
- 저장소: `ch1215-z/erd-academy`, **공개 저장소**예요. 기본 브랜치 `main`의 `docs/`를 GitHub Pages가 그대로 보여 줘요.
- 서버: Supabase 프로젝트 `ryopsvadirmbvxclbgve` (DB, 실시간, Edge Function `erd-mcp`)

## 꼭 지킬 규칙

사용자가 직접 정한 규칙이에요.

1. **수업 코드와 관리자 아이디·비밀번호는 절대 저장소에 넣지 않아요.** DB에만 있어요. 학생 이름, AI 연결 주소(`erd_…`), Supabase 비밀 키도 넣지 마세요. 코드에 있는 `sb_publishable_…` 키는 공개용이라 괜찮아요.
2. **클린룸:** 원본 사이트(ERDCloud)의 이름, 로고, 브랜딩을 쓰지 않아요. 원본 코드를 보지 않고, 화면에서 보이는 동작만 참고해 우리 방식으로 만들어요.
3. **답변과 진행 설명은 모두 한국어로** 해요. 사용자를 "사장님"이라고 부르지 않고, 다른 호칭도 붙이지 않아요.
4. **확인하지 않은 것을 완료라고 하지 않아요.** 실제로 실행한 것과 정적 검사만 한 것을 나눠서 말해요.
5. 학생의 ERD와 데이터를 임의로 지우거나 바꾸지 않아요. 원본을 고쳐야 하면 먼저 묻고, 스냅샷을 남긴 뒤에 해요.
6. 화면에서는 "선생님"이 아니라 "관리자"라고 써요.

`main`에 바로 push하는 것은 사용자가 이 저장소에서 허락한 방식이에요. 새 환경에서 push가 막히면 우회하지 말고 사용자에게 물어보세요.

## 시작하기

```bash
npm ci
npm run dev
```

테스트 (Playwright, 서버 응답은 가짜로 처리해서 운영 DB를 건드리지 않아요):

```bash
npx playwright install chromium
npm test
```

Claude Code 클라우드 환경에는 Chromium이 이미 있으니 설치하지 말고 경로만 알려 주세요:

```bash
CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --trace off --reporter=line
```

테스트는 116개이고 평소에는 모두 통과해요. 다만 드물게 실패할 수 있어요.

- 2026-12-25에 한 번, 어느 테스트인지 남기지 못한 `toHaveText` 실패가 1건 있었어요. 그 뒤 전체 테스트를 10번 다시 돌렸을 때는 모두 통과해서 원인을 찾지 못했어요. 다시 나오면 테스트 이름과 전체 메시지를 남겨 주세요.
- 한꺼번에 8개씩 돌려 컴퓨터를 바쁘게 하면 `team.spec.js`의 "drag previews…"처럼 1초 안팎의 제한 시간이 있는 테스트가 시간 초과로 실패할 수 있어요. 작업자 수를 줄이거나 그 테스트만 다시 돌려 보고, 계속 실패하면 진짜 문제로 보세요.

## 코드 구조

화면은 프레임워크 없는 JavaScript + Vite예요.

| 위치 | 하는 일 |
|---|---|
| `src/academy/main.js` | 로그인, 홈 화면, 관리자 화면, 역할별 권한 표시, AI 연결 화면과 안내 |
| `src/academy/backend.js` | Supabase와 통신 (RPC 함수와 실시간 채널) |
| `src/editor.js` | 편집기 전체. 5천 줄이 넘어서 필요한 부분만 검색해서 보세요 |
| `src/team.js`, `src/collab.js` | 함께 편집, 스냅샷·변경 기록·댓글 |
| `src/model.js` | ERD를 항목(테이블, 관계…)으로 나누는 규칙. 저장 형식의 기준이에요 |
| `src/render.js`, `src/route.js`, `src/shapes.js` | 테이블·관계선·도형 그리기 |
| `src/sql.js`, `src/constraints.js`, `src/schemaCheck.js` | SQL 내보내기·가져오기, 제약조건 이름, 실행 전 검사 |
| `src/groups.js`, `src/untangle.js`, `src/fkSync.js` | 테이블 그룹, 관계선 교차 줄이기, 참조키 맞추기 |
| `src/diff.js`, `src/designReview.js`, `src/requirements.js`, `src/dummy.js`, `src/learn.js`, `src/docs.js` | 버전 비교, 설계 검토, 요구사항 대조, 더미 데이터, SQL 학습, 정의서 |
| `src/api/` | AI 연결(MCP) 서버. `mcp.js` 도구 정의, `erd-api.js` 읽기·고치기·저장, `erd-extra.js` 스냅샷·댓글·검토, `erd-view.js` 그림 |
| `supabase/` | DB 마이그레이션과 Edge Function. 서버 구조 설명은 `supabase/README.md` |
| `docs/`, `public-academy/mcp/` | **빌드 결과물.** 직접 고치지 마세요 |

### 저장 형식

- ERD 하나는 `docs` 테이블의 `teams/<팀 키>/diagrams/<id>` 문서예요.
- 테이블과 관계는 그 아래 `items/tb~<id>`, `items/rl~<id>`에 하나씩 따로 저장해요. 그래서 여러 명이 동시에 고쳐도 서로 덮어쓰지 않아요.
- 항목 문서의 `s`는 항목 내용의 JSON 문자열, `rev`는 버전, `by`는 고친 사람이에요.
- 항목을 저장할 때는 내가 보고 고친 버전(`prev`)을 `doc_set`의 `p_prev`로 같이 보내요. 다른 사람이 먼저 저장했으면 DB는 저장하지 않고 최신 내용을 돌려주고, 화면이 합쳐서 다시 저장해요. 이걸 빼면 여러 명이 같은 테이블을 고칠 때 입력이 사라져요.
- 열어 둔 화면은 `doc_changes`로 바뀐 것만 5초(항목) 또는 15초(나머지)마다 확인해요.
- 스냅샷은 `snaps/`, 변경 기록은 `log/`, 댓글은 `comments/`에 있어요. DB 트리거가 ERD마다 스냅샷 40개, 기록 200건만 남겨요.
- 팀 키는 `t` + 팀 이름의 UTF-8 16진수예요. 조는 `N조`, 내 ERD는 `@계정id`예요.

### 권한

화면에서만 막지 않고 **DB 함수 `_read_denied`, `_write_denied`가 막아요.** 권한을 바꿀 때는 DB와 `main.js`를 같이 고치세요.

| 역할 | 내 ERD | 자기 조 ERD | 다른 조 ERD |
|---|---|---|---|
| 조장·조원 | 만들기·고치기·지우기 | 만들기·고치기·지우기 | 보기·댓글 |
| 검토자 | 있던 것 보기 | 보기·댓글 | 보기·댓글 |
| 방문자 | 있던 것 보기 | 보기 | 보기 |

- 다른 조 ERD는 복사·내보내기·인쇄가 안 돼요. 이건 읽기 권한이 있는 상태라 화면에서만 막아요(`editor.js`의 `noCopyWhyNow`). 새 복사·다운로드 버튼을 만들면 이 검사도 넣으세요.
- 조장은 조에 처음 들어온 학생이에요. 조를 옮기는 것은 관리자만 해요.
- AI는 그 학생의 내 ERD와 자기 조 ERD만 열 수 있어요.

## 배포

### 1. 화면만 바꿨을 때

```bash
npm run build
```

빌드로 바뀐 `docs/`까지 함께 커밋해서 `main`에 push하면 몇 분 안에 사이트에 반영돼요. 커밋 메시지는 한국어로 써요. push 전에 `git fetch origin main`으로 다른 곳에서 올린 변경이 없는지 확인하고, `main`에는 강제 push하지 마세요.

### 2. AI 연결(MCP) 코드가 바뀌었을 때

`src/api/`뿐 아니라 여기서 불러오는 `sql.js`, `dummy.js`, `render.js` 등을 고쳐도 해당돼요. 빌드 뒤 `docs/mcp/`의 파일 이름이 바뀌었으면 다시 배포해야 해요.

1. 위 1번대로 빌드, 커밋, push 해요.
2. push한 커밋에 서버를 고정해요.

   ```bash
   ERD_MCP_COMMIT=$(git rev-parse --short=7 HEAD) node scripts/build-mcp.mjs
   ```

3. 바뀐 `supabase/functions/erd-mcp/index.ts`를 커밋하고 push 해요.
4. 그 `index.ts`를 Edge Function `erd-mcp`로 배포해요. **JWT 확인은 끄세요**(`verify_jwt: false`). 주소에 든 키로 확인하기 때문이에요.
5. 20초쯤 뒤 `tools/list`를 불러 도구 25개가 나오는지 확인해요. 이 확인에는 진짜 키가 필요 없어요.

   ```bash
   curl -s -X POST "https://ryopsvadirmbvxclbgve.supabase.co/functions/v1/erd-mcp/erd_$(printf 'ab%.0s' $(seq 24))" -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
   ```

서버를 새로 배포해도 학생의 연결 주소는 그대로예요.

### 3. DB를 바꿀 때

1. `supabase/migrations/날짜_이름.sql`을 새로 만들어요. 이미 적용한 파일은 고치지 않아요.
2. 로컬 PostgreSQL에서 먼저 시험해요.
3. 운영에 적용하고, 결과를 조회해서 확인해요.

빈 DB에 처음부터 만드는 순서는 `supabase/README.md`에 있어요.

새 함수는 필요한 것만 `anon`에 실행 권한을 주고, `_`로 시작하는 내부 함수는 권한을 빼세요.

## 필요한 연결

- **GitHub:** 이 저장소에 push할 수 있어야 해요. 화면 작업은 이것만 있으면 돼요.
- **Supabase:** DB나 AI 서버를 바꾸려면 위 프로젝트에 접근할 수 있는 Supabase 커넥터나 계정이 필요해요.

비밀번호나 키가 필요하면 저장소나 채팅에 적지 말고, 사용자가 Supabase 대시보드에서 직접 다루게 하세요.

### 수업 코드와 관리자 비밀번호

이 저장소는 누구나 볼 수 있어서 실제 값은 적지 않아요. 확인하거나 바꾸는 방법만 적어요.

- **수업 코드:** 관리자 화면에 로그인하면 보여요. Supabase 대시보드 → Table Editor → `classes` 테이블의 `code` 칸에서 볼 수 있어요.
- **관리자 아이디:** 같은 테이블의 `admin_user` 칸에서 볼 수 있어요.
- **관리자 비밀번호:** 암호화된 값(`admin_hash`)만 저장돼서 다시 볼 수 없어요. 잊어버리면 `supabase/README.md` 맨 아래의 SQL을 대시보드 SQL Editor에서 실행해 새로 정하세요. 실제 값을 넣은 SQL은 파일로 저장하지 마세요.
- **학생 비밀번호:** 이것도 다시 볼 수 없어요. 관리자 화면에서 초기화해요.

### 저장소를 비공개로 바꾸지 마세요

- GitHub 무료 요금제에서는 비공개 저장소의 Pages가 꺼져서 사이트가 열리지 않아요.
- AI 연결 서버가 jsDelivr를 거쳐 이 공개 저장소의 코드를 받아 와서, 비공개가 되면 멈출 수 있어요.

비공개로 하려면 사이트를 올릴 곳과 AI 서버 배포 방식을 먼저 바꿔야 해요.

## 지금 상태

요청받은 기능은 모두 끝났고 운영에 반영돼 있어요. `sample2` ERD로 한 최종 검증 결과는 `VERIFICATION.md`에 있어요.

사용자가 정한 것 중 헷갈리기 쉬운 것:

- AI 연결 주소에는 **사용 기간이 없어요.** 처음에는 있었는데 사용자 요청으로 없앴어요. 다시 넣지 마세요.
- 갤러리 카드의 삭제 버튼은 제목 줄 오른쪽 위에 있어요.
- 관리자 화면의 계정과 ERD는 조별로 접어서 보여 줘요.

### 알려진 한계와 남은 일

- Oracle 19c에서는 실제로 실행해 보지 못했어요. 21c XE에서 실행했고 19c는 정적 검사만 했어요.
- 동시 편집은 2026-12-25에 **실제 Supabase와 사이트에서** 브라우저 30개(6개 조 × 5명)로 약 2분 시험했어요. 입력 80건 중 유실 0건, 연결 끊김 0번이었어요. 한 컴퓨터에서 돌렸고, 한 시간 넘게 이어지는 수업이나 학교 인터넷에서는 시험하지 않았어요.
- Supabase 무료 요금제의 실시간 한도는 초당 100건, 한 달 200만 건이에요(보낸 1건 + 받은 사람 수만큼 세요). 실제 서버에서 30명이 보통 속도로 움직이면 평균 초당 75건, 쉬지 않고 움직이면 109건이었고, 순간적으로 209건까지 올라갔지만 끊기지 않았어요. 그래서 사람이 많을수록 커서·드래그·선택 신호를 덜 보내요(`backend.js`의 `pace`). 실시간 신호를 새로 만들면 이 한도를 먼저 계산하세요.
- 휴대폰 화면은 Chromium의 휴대폰 흉내(360·390px 세로, 667·844px 가로)로 점검했어요. 실제 아이폰(Safari)과 안드로이드 기기에서는 확인하지 않았어요. 폭 760px 이하에서는 위쪽 버튼 줄 대신 `edMenu`가 나오니, 위쪽에 새 버튼을 만들면 이 메뉴에도 넣으세요.
- AI가 항목을 **지울 때는** 충돌 확인과 삭제 사이에 아주 짧은 틈이 있어요. 고칠 때는 DB가 버전을 확인해서 틈이 없어요.
- DB에 직접 저장하면 실시간 신호가 가지 않아요. 열어 둔 화면은 새로고침해야 바뀐 내용이 보여요.
