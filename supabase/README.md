# 서버(Supabase) 구조

- `classes`: 수업(이름, 수업 코드, 관리자 비밀번호 해시, 잠금 여부)
- `members`: 수업에 들어온 사람(닉네임과 접속 토큰)
- `docs`: 다이어그램·댓글·스냅샷·변경 이력·알림

세 테이블은 브라우저에서 직접 읽거나 쓸 수 없습니다(RLS, 정책 없음).
브라우저는 `join_class`, `class_info`, `doc_get/doc_list/doc_set/doc_delete` 함수만 부르고,
이 함수들이 토큰과 잠금 여부를 확인합니다. 잠긴 수업은 서버가 모든 저장을 거부합니다.
선생님 기능(`admin_*`)은 관리자 비밀번호를 서버에서 확인합니다.

새 수업 만들기 (Supabase 대시보드 → SQL Editor):

```sql
insert into public.classes(name, code, admin_hash)
values ('수업 이름', 'CODE123', extensions.crypt('관리자비밀번호', extensions.gen_salt('bf')));
```
