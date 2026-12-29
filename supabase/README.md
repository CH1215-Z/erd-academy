# 서버(Supabase) 구조

- `classes`: 수업(이름, 수업 코드, 관리자 비밀번호 해시, 잠금 여부)
- `members`: 로그인한 접속(이름과 접속 토큰)
- `accounts`: 학생 계정(이름, 숫자 4자리 비밀번호 해시, 조). 처음 로그인하면 만들어지고, 5번 틀리면 5분 동안 막힙니다.
- `docs`: 다이어그램·댓글·스냅샷·변경 이력·알림

세 테이블은 브라우저에서 직접 읽거나 쓸 수 없습니다(RLS, 정책 없음).
브라우저는 `class_public`, `login`, `class_info`, `doc_get/doc_list/doc_changes/doc_set/doc_delete`, `my_erd_delete` 함수만 부르고,
이 함수들이 토큰과 잠금 여부를 확인합니다. 잠긴 수업은 서버가 모든 저장을 거부합니다.
관리자 기능(`admin_*`)은 관리자 비밀번호를 서버에서 확인합니다.

새 수업 만들기 (Supabase 대시보드 → SQL Editor):

```sql
insert into public.classes(name, code, admin_hash)
values ('수업 이름', 'CODE123', extensions.crypt('관리자비밀번호', extensions.gen_salt('bf')));
```

학생은 수업 코드 없이 가장 최근에 만든 수업으로 들어옵니다. 조 개수는 관리자 화면에서 정합니다(기본 6).
조 ERD는 `teams/<"N조"의 키>/...`, 내 ERD는 `teams/<"@계정id"의 키>/...`에 저장되고,
내 ERD 경로(`teams/t40…`)는 서버가 그 계정만 읽고 쓰게 막습니다.
ERD 문서(`…/diagrams/<id>`)에는 서버가 처음 쓴 계정을 `createdById`로 기록하고 이후에는 바꾸지 못하게 합니다.
ERD 삭제(`erd_delete`)는 내 ERD면 주인이, 조 ERD면 만든 사람만 할 수 있습니다. 조원은 내용 수정은 그대로 할 수 있습니다
(`20261217_erd_owner.sql`).
관리자 화면의 "조 ERD 관리"에서는 관리자가 만든 사람과 상관없이 조 ERD를 지울 수 있습니다. 학생의 내 ERD는 보이지 않습니다
(`admin_erds`, `admin_erd_delete`, `20261217_admin_erds.sql`).
역할(`20261218_roles.sql`): `accounts.role`은 조장(leader)·조원(member)·검토자(reviewer)·방문자(visitor)입니다.
학생의 조는 처음 고른 조로 정해지고, 조를 옮기는 건 관리자(`admin_set_account`)만 합니다.
조장은 조마다 한 명으로, 조에 가장 먼저 들어온 학생이 맡습니다. 조장이 없어지면 먼저 들어온 조원이 이어받습니다.
읽기와 쓰기는 서버(`_read_denied`, `_write_denied`, `20261219_role_rules.sql`)가 막습니다:
조장·조원은 내 ERD와 자기 조 ERD를 쓰고 지우며, 다른 조 ERD는 보고 댓글·알림만 씁니다(`20261221_view_other_groups.sql`; 복사·내보내기는 화면에서 막음). 검토자는 모든 조를 보고 댓글·알림만 쓰며,
방문자는 모든 조를 보기만 합니다. 검토자·방문자는 내 ERD도 쓰거나 지우지 못합니다(있던 것은 볼 수 있음). 조장은 `group_set_role`로 조원 역할을 바꾸거나 조장을 넘깁니다.
실시간 채널(`20261220_team_rooms.sql`): ERD 변경과 커서·드래그는 팀(조, 또는 내 ERD)마다 따로 있는 채널로만 오갑니다.
채널 이름은 `team_room`이 그 팀을 읽을 수 있는 사람에게만 주는 HMAC 값이라 그 팀을 읽을 수 없는 사람(다른 학생의 내 ERD 등)은 엿들을 수 없고, 수업 채널에는 누가 어디 있는지만 갑니다.
동시 편집(`20261225_concurrent_edits.sql`): `doc_set`에 `p_prev`(보고 고친 버전)를 주면 그 버전일 때만 저장하고, 아니면 저장하지 않고 지금 내용을 돌려줍니다.
`doc_delete`도 `p_prev`를 주면 그 버전일 때만 지우고, 아니면 지우지 않고 지금 내용을 돌려줍니다(`20261229_delete_check.sql`). AI 연결이 이렇게 지웁니다.
`doc_changes`는 최근에 바뀐 문서와, 문서 목록이 달라졌을 때만 목록을 돌려줍니다.
참여 수락(`20261228_join_accept.sql`): `accounts.joined`가 `ok`(조원)·`wait`(수락 대기)·`no`(거절)입니다. 조장이 없는 조의 첫 학생은 바로 조장이 되고, 다음 학생은 조장(`group_accept`)이나 관리자(`admin_set_account`)가 수락할 때까지 조 ERD 쓰기와 댓글이 거부됩니다. 수락 전에는 로그인할 때 다른 조를 고르면 신청이 그 조로 옮겨 갑니다. 이 기능 전에 있던 계정은 모두 `ok`입니다.
계정 삭제(`20261229_admin_account_delete.sql`): `admin_account_delete`는 계정과 그 로그인·AI 연결, 내 ERD를 지우고 조 ERD는 남깁니다. 조장을 지우면 `_fill_leader`가 다음 조장을 정합니다.
게스트(`20261228_guest.sql`): `guest_login`은 계정 없는 `members` 행(`guest = true`)을 만듭니다. 조 ERD는 읽지만 계정이 없어서 쓰기·댓글·AI 연결·다른 학생의 내 ERD는 모두 거부됩니다.
"모든 참여자 내보내기"를 하면 채널 비밀값도 새로 바뀝니다.

### 빈 DB에 처음부터 만들기

`migrations/`의 파일을 아래 순서로 실행합니다. 같은 날짜 파일은 이름순이 아니라 이 순서로 실행하세요.

1. `20261210_academy_core`
2. `20261216_accounts` → `20261216_accounts_hardening` → `20261216_ai_keys`
3. `20261217_admin_login` → `20261217_erd_owner` → `20261217_admin_erds`
4. `20261218_roles`부터는 날짜순 (`20261228_guest` → `20261228_join_accept`)

그다음 위의 "새 수업 만들기"로 수업을 하나 넣습니다.

## AI connection (MCP server `erd-mcp`)

Students make a connection address on the home page ("AI 연결"). It looks like
`https://ryopsvadirmbvxclbgve.supabase.co/functions/v1/erd-mcp/erd_…`, and they add it to Claude
(custom connector), ChatGPT (developer mode app, no authentication) or Gemini (custom app, or
`httpUrl` in Gemini CLI, which since June 2026 needs a paid key or Code Assist). Only a hash of the key is stored (`ai_keys`). A new address cancels the old
one, and "everyone out" on the teacher page ends every AI connection.

The server code lives in `src/api` and is tested in `tests/mcp.spec.js`. `npm run build` bundles it
into `docs/mcp/erd-mcp.<hash>.js`. To deploy a change:
1. build, commit, and push;
2. `ERD_MCP_COMMIT=<pushed commit> node scripts/build-mcp.mjs` (points `index.ts` at that commit via jsDelivr);
3. deploy `supabase/functions/erd-mcp/index.ts` with JWT verification off (the key in the URL is the check).

관리자 아이디·비밀번호 바꾸기 (SQL Editor, 값은 저장소에 적지 마세요):

```sql
update public.classes set admin_user = '아이디', admin_hash = extensions.crypt('비밀번호', extensions.gen_salt('bf')),
  admin_fails = 0, admin_locked_until = null where code = '수업코드';
```
