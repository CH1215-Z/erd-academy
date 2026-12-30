// A Model Context Protocol server over plain HTTP (the "streamable HTTP" transport, answered with
// JSON, no sessions), so Claude, ChatGPT and Gemini can all add it as a connector by URL.
// The student's AI key is part of that URL (…/erd-mcp/erd_…) or an Authorization: Bearer header.
import { TABLE_COLORS } from '../colors.js';
import { ApiError, Conflict, connect, session, listErds, loadErd, saveErd, createErd, view, applySql, applyOps, sqlOf, EXPIRED } from './erd-api.js';
import { toSvg, layoutCheck } from './erd-view.js';
import { diffErd, diffJson } from '../diff.js';
import { commit, listSnapshots, saveSnapshot, restoreSnapshot, compareVersions, checkRequirements, dummyData, learnSql, dictionary, history, listComments, addComment, resolveComment, review, validateSql, syncForeignKeys, copyErd, deleteErd, exportCode, FORMATS } from './erd-extra.js';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const INSTRUCTIONS = `ERD 아카데미의 학생 ERD를 읽고 고치는 도구입니다. 이 연결은 한 학생 계정으로 동작하며, 그 학생의 "내 ERD"와 "우리 조 ERD"만 다룹니다.
- 먼저 list_erds로 erd_id를 확인하고, get_erd로 테이블·컬럼·관계·메모·도메인을 읽으세요.
- 테이블은 edit_erd의 add_table, 관계(외래키)는 add_relation으로 만듭니다. 큰 스키마를 한 번에 만들 때는 CREATE TABLE ... FOREIGN KEY SQL을 import_sql(mode: merge)로 보내도 됩니다.
- 바꾸기 전에 무엇을 바꿀지 학생에게 짧게 알려 주세요. 편집기를 열어 둔 사람에게는 바뀐 내용이 바로 보입니다.
- AI가 바꾸기 직전 상태는 스냅샷으로 저장됩니다. 학생이 되돌려 달라고 하면 restore_snapshot(snapshot_id: "last_ai")을 쓰세요.
- 화면 배치를 바꿨으면 view_erd로 그림과 점검 결과를 보고 겹치거나 얽힌 곳이 없는지 확인하세요.
- "점검해 줘", "검토해 줘"에는 review_erd 결과를 근거로 설명하세요.
- SQL을 내보내기 전이나 "실행되는지 봐 줘"에는 validate_sql로 그 DBMS에서 막히는 곳(제약조건 이름 중복, 외래키 타입·길이, 예약어, CHECK·인덱스 문제)을 먼저 확인하세요. 정적 검사일 뿐 실제 DB 실행 결과는 아니라고 말하세요.
- 큰 수정은 edit_erd에 dry_run: true로 바뀔 내용을 먼저 보여 주세요. 버전끼리 차이와 ALTER SQL은 compare_versions, 테이블·컬럼 하나만 되돌리기는 restore_snapshot의 tables/columns(먼저 dry_run)로 합니다.
- 설계 점검은 review_erd(design에 정규화·중복·카디널리티·개인정보 검토), 요구사항 대조는 check_requirements, 테스트 데이터는 generate_dummy_data, 정의서는 generate_dictionary, JOIN·CRUD·관계·오류 설명은 learn_sql을 쓰세요. 학생이 스스로 생각하도록 답만 주지 말고 근거와 확인할 것을 함께 보여 주세요.
- 관계선이 얽혔으면 edit_erd의 untangle로 줄이고 view_erd로 확인하세요. 외래키 논리명이 부모 PK와 다르면 sync_foreign_keys로 미리 보여 준 뒤 맞추세요.
- CHECK, 여러 컬럼 UNIQUE, 인덱스는 edit_erd의 add_check, add_unique, add_index로 넣습니다. 같은 두 테이블 사이 관계가 여럿이면 add_relation에 columns로 외래키 컬럼 이름을 주세요.
- 학생 역할(list_erds의 role, can)에 따라 서버가 저장을 막습니다: 조장·조원은 내 ERD와 자기 조 ERD를 고치고 지우며(다른 조 ERD는 화면에서 보고 댓글만, 복사·삭제 불가), 검토자는 댓글만, 방문자는 보기만 합니다. AI 연결로는 내 ERD와 우리 조 ERD만 다룹니다. 막히면 우회하지 말고 이유를 설명하세요.
- ERD 삭제(delete_erd)는 학생이 분명히 원할 때만, ERD 이름을 확인받은 뒤에 하세요.
- get_erd의 version을 고치는 도구(edit_erd, import_sql, sync_foreign_keys, restore_snapshot)에 based_on_version으로 주세요. 그 사이 다른 사람이 ERD를 고쳤으면 아무것도 바꾸지 않고 알려 주니, get_erd로 다시 읽고 학생에게 확인한 뒤 다시 하세요. 다른 사람이 같은 테이블을 동시에 고친 경우에도 저장하지 않고 알려 줍니다.
- 저장 중에 하나라도 실패하면 그 호출에서 바꾼 것은 모두 원래대로 되돌아갑니다.
- 연결 주소가 읽기 전용이면(list_erds의 connection.read_only) 읽기·점검·그림·SQL 내보내기만 하고, 고쳐 달라는 요청에는 읽기 전용이라 바꿀 수 없다고 말하세요. 학생이 기간을 정한 주소면 connection.expires에 끝나는 때가 나옵니다.
- 연결 주소(erd_로 시작하는 키)는 비밀번호와 같으니 답변에 절대 그대로 쓰지 마세요.`;

const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const TOOLS = [
  { name: 'list_erds', title: 'ERD 목록', description: '이 학생의 내 ERD와 우리 조 ERD 목록(erd_id, 이름, 테이블 수, 수정 시각)을 보여 줍니다.',
    inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  { name: 'get_erd', title: 'ERD 읽기', description: 'ERD 하나의 테이블, 컬럼(물리명·논리명·타입·PK·NOT NULL·주석), 테이블의 CHECK·UNIQUE·인덱스, 관계(id·제약조건 이름·부모·자식·식별 여부·카디널리티), 메모를 JSON으로 돌려줍니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('list_erds에서 받은 id') }, required: ['erd_id'] }, annotations: { readOnlyHint: true } },
  { name: 'export_sql', title: 'SQL로 내보내기', description: 'ERD를 SQL(DDL)로 만듭니다. 순서: CREATE TABLE(PK·UNIQUE·CHECK 포함) → FOREIGN KEY → INDEX → COMMENT. 그 DBMS로 만들 수 없는 것은 끝에 주석으로 적습니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), dialect: str('데이터베이스 종류 (기본: ERD 설정값)', { enum: ['mysql', 'postgresql', 'oracle', 'mssql', 'sqlite'] }) }, required: ['erd_id'] },
    annotations: { readOnlyHint: true } },
  { name: 'create_erd', title: '새 ERD 만들기', description: '새 ERD를 만듭니다. sql을 주면 그 CREATE TABLE 문으로 테이블과 관계까지 채웁니다.',
    inputSchema: { type: 'object', properties: { name: str('ERD 이름'), where: str('mine = 내 ERD, group = 우리 조 ERD (기본 mine)', { enum: ['mine', 'group'] }), sql: str('선택: CREATE TABLE 문들') }, required: ['name'] } },
  { name: 'import_sql', title: 'SQL 가져오기', description: 'CREATE TABLE / ALTER TABLE(FOREIGN KEY·UNIQUE·CHECK) / CREATE INDEX / COMMENT 문을 ERD에 반영합니다. 읽지 못한 문장은 skipped_list로 알려 줍니다. merge(기본)는 같은 이름 테이블을 바꾸고 새 테이블을 더하며, replace는 전부 지우고 SQL대로 다시 만듭니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), sql: str('SQL 문'), mode: str('merge 또는 replace', { enum: ['merge', 'replace'] }) }, required: ['erd_id', 'sql'] },
    annotations: { destructiveHint: true } },
  { name: 'edit_erd', title: 'ERD 고치기', description: `작은 수정 여러 개를 한 번에 합니다. operations의 각 항목은 op와 값으로 이뤄집니다:
rename_erd{name} · update_table{table, name?, logical?, comment?, owner? (담당자 이름, 빈 문자열이면 지움), locked? (위치 잠금: move_table·arrange·untangle이 옮기지 않음)} · remove_table{table} ·
add_column{table, name, type, logical?, pk?, not_null?, unique?, auto_increment?, default?, comment?, domain?, after?} ·
update_column{table, column, name?, logical?, type?, pk?, not_null?, unique?, auto_increment?, default?, comment?, domain?} · remove_column{table, column} ·
set_relation{relation | parent, child, columns?, identifying?, cardinality?(z-n, oz-n, z-1, o-n, o-1, n, 1), name?, keep_names?(true면 sync_foreign_keys가 이 관계의 논리명을 맞추지 않음)} · remove_relation{relation | parent, child, columns?} ·
add_table{name, logical?, comment?, color?, columns?[{name, type, logical?, pk?, not_null?, unique?, auto_increment?, default?, comment?, domain?}], x?, y?, near?, side?(right, below)} ·
add_relation{parent, child, identifying?, cardinality?, columns?[], name?} (부모 PK로 자식에 외래키 컬럼을 만들거나 같은 이름 컬럼을 씁니다. columns를 주면 그 이름의 자식 컬럼을 외래키로 쓰거나 만들어서, 같은 테이블을 여러 번 참조할 수 있습니다) ·
add_check{table, expr, name?} · update_check{table, check, expr?, name?} · remove_check{table, check | expr} ·
add_unique{table, columns[], name?} (여러 컬럼 UNIQUE; 하나면 컬럼의 UNIQUE) · remove_unique{table, unique | columns[]} ·
add_index{table, columns[] ("컬럼" 또는 "컬럼 DESC") | expr, unique?, name?} · remove_index{table, index | columns[]} ·
move_column{table, column, first? | last? | after? | before? | position?} ·
add_domain{name, type, default?, comment?} · update_domain{domain, name?, type?, default?, comment?} · remove_domain{domain} · set_domain{table, column, domain | null} 또는 set_domain{columns[{table, column}], domain} ·
set_description{text} · set_tags{tags[]} ·
add_memo{text, color?, text_color?, x?, y?} · update_memo{memo, text?, append?, color?, text_color?, x?, y?, dx?, dy?, width?, height?} · remove_memo{memo | memos[] | all:true} ·
comments_to_logical{table?} · set_dialect{dialect} ·
set_color{table | tables[] | all:true, color?, text_color?} · move_table{table, x?, y?, dx?, dy?, near?, side?(right, left, below, above)} · arrange{tables?} ·
untangle{tables?} (배치는 두고, 들어갈 자리가 맞는 테이블끼리 자리를 바꿔 관계선 교차와 테이블 위를 지나는 선을 줄임; 결과에 전후 개수) ·
create_group{name, tables[], color?(default, blue, green, red, purple, orange, white, #RRGGBB), locked?} (테이블들을 둘러싼 그룹 상자; 왼쪽 위 모서리가 상자 안에 있는 테이블이 그 그룹) · update_group{group, name?, color?, locked?, tables?[] (이 테이블들에 맞게 상자를 다시 그림), dx?, dy? (그룹째 이동)} · remove_group{group} (상자만 지우고 테이블은 그대로) · arrange_groups{groups?[]} (그룹마다 안의 테이블을 격자로 정리하고 그룹을 나란히 놓음; 잠긴 그룹은 그대로).
group은 get_erd groups의 name이나 no입니다.
table·column에는 물리명이나 논리명을 씁니다. relation은 get_erd relations의 id나 name(제약조건 이름)입니다.
제약조건 이름(name)을 주지 않으면 SQL로 낼 때 FK_자식_컬럼, UQ_테이블_컬럼, CK_테이블_컬럼, IDX_테이블_컬럼으로 겹치지 않게 지어집니다.
expr은 그 DBMS의 SQL 조건입니다. 예: is_active IN ('Y', 'N') · status IN ('ACTIVE', 'INACTIVE') · confidence BETWEEN 0 AND 1 · end_at >= start_at · start_node_id <> end_node_id · roi IS JSON.
한 번의 edit_erd에서 하나라도 실패하면 아무것도 저장되지 않습니다.
color는 키나 한국어 이름: ${TABLE_COLORS.map(([k, l]) => `${k}(${l})`).join(', ')}. 테이블·메모·그룹 모두 #FF6B35 같은 색깔 코드도 됩니다. text_color(글자 색)는 색깔 코드나 auto이고, 정하지 않으면 바탕에 맞춰 자동으로 밝거나 어둡게 나옵니다.
memo는 get_erd memos의 no(1부터)나 메모 내용 일부입니다. 메모 color: yellow(노랑), pink(분홍), blue(파랑), green(초록), gray(회색).
위치는 캔버스 좌표(px, 오른쪽·아래로 커짐)이며 get_erd의 x·y로 지금 위치를 볼 수 있습니다. near는 다른 테이블 옆에 붙이고, arrange는 격자로 다시 배치합니다.`,
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), operations: { type: 'array', items: { type: 'object', properties: { op: str('작업 이름') }, required: ['op'], additionalProperties: true } }, dry_run: { type: 'boolean', description: 'true면 저장하지 않고 바뀔 내용(추가·삭제·수정 요약)만 돌려줌. 큰 수정 전에 학생에게 보여 줄 때' } }, required: ['erd_id', 'operations'] },
    annotations: { destructiveHint: true } },
  { name: 'view_erd', title: 'ERD 화면 보기', description: 'ERD를 편집기 화면처럼 그린 그림(PNG)과 화면 점검 결과(겹치는 테이블, 메모에 가린 테이블, 서로 교차하는 관계선, 테이블 위를 지나는 관계선, 각 테이블의 위치·크기)를 돌려줍니다. 배치나 색을 바꾼 뒤 결과를 확인할 때 쓰세요. 테이블이 많으면 focus에 테이블 이름을 주어 그 주변만 크게 볼 수 있습니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), focus: { type: 'array', items: { type: 'string' }, description: '선택: 크게 볼 테이블 이름들 (관계로 이어진 테이블도 함께 그림)' } }, required: ['erd_id'] },
    annotations: { readOnlyHint: true } },
  { name: 'review_erd', title: 'ERD 점검', description: '설계를 점검해 문제 목록을 돌려줍니다. design에는 설계 검토(제1·2·3정규형 위반 의심, 부모 데이터를 다시 저장하는 중복 컬럼, 빠진 관계, 키와 맞지 않는 카디널리티, 풀리지 않은 다대다, 순환 참조, 연결 없는 테이블, 빠진 CHECK·UNIQUE, 인덱스, 개인정보)가 근거(why)·확인할 것(confirm)·고치는 방법(fix)과 함께 들어 있습니다. issues: PK 없음, 관계 없는 테이블, 관계 없이 _id로 끝나는 컬럼, 외래키 타입 불일치, 식별 관계 PK·필수 관계 NOT NULL, 빈 타입, 길이 없는 VARCHAR, 중복 이름, 논리명 누락, 이름 짓기 방식 혼용, 그리고 validate_sql의 SQL 검사 항목(제약조건·인덱스·CHECK·DEFAULT·예약어·순환 참조 등). level은 error, warn, info.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id') }, required: ['erd_id'] }, annotations: { readOnlyHint: true } },
  { name: 'validate_sql', title: 'SQL 실행 검사', description: '내보낼 SQL이 그 DBMS에서 실행될지 정적으로 검사합니다: 테이블·컬럼·제약조건 이름 중복과 길이, PK 누락, 외래키 대상이 PK/UNIQUE인지, 외래키 타입·길이, 예약어, DBMS 타입, DEFAULT, CHECK 문법, 자동 증가, 인덱스 중복(Oracle ORA-01408), 순환 참조, 필수 관계와 NULL, 같은 이름 외래키의 논리명. runnable이 false면 error를 먼저 고치세요. 실제 DB에서 실행한 결과는 아닙니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), dialect: str('데이터베이스 종류 (기본: ERD 설정값)', { enum: ['mysql', 'postgresql', 'oracle', 'mssql', 'sqlite'] }) }, required: ['erd_id'] }, annotations: { readOnlyHint: true } },
  { name: 'sync_foreign_keys', title: '참조키 맞추기', description: '외래키 컬럼의 논리명과 타입이 참조하는 부모 PK와 다른 곳을 찾아 맞춥니다. apply가 없거나 false면 바뀔 목록만 보여 줍니다(먼저 학생에게 보여 주세요). 부모 PK와 컬럼 이름이 다른 외래키(START_NODE_ID처럼 역할을 나타내는 이름)는 기본으로 빼고, columns에 "테이블.컬럼"으로 고르면 포함합니다. 설명·NOT NULL·UNIQUE·자동 증가는 바꾸지 않습니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), apply: { type: 'boolean', description: 'true면 실제로 바꿈 (기본 false: 미리보기)' }, include_roles: { type: 'boolean', description: '역할 이름인 외래키도 목록에 보이기' }, columns: { type: 'array', items: { type: 'string' }, description: '선택: 맞출 외래키 "테이블.컬럼" 목록' } }, required: ['erd_id'] },
    annotations: { destructiveHint: true } },
  { name: 'check_requirements', title: '요구사항 대조', description: '프로젝트 요구사항(한 줄에 하나)을 ERD의 테이블·컬럼 이름과 견줘 반영·부분 반영·미반영으로 나누고, 관련 테이블·컬럼과 근거를 돌려줍니다. text를 주면 ERD에 요구사항으로 저장되고, 빼면 저장된 요구사항을 씁니다. 이름만 비교하므로 결과를 학생과 확인하세요.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), text: str('선택: 요구사항 문서 (한 줄에 하나)') }, required: ['erd_id'] } },
  { name: 'generate_dummy_data', title: '더미 데이터 만들기', description: '테스트용 INSERT 문을 부모 테이블부터 만듭니다. 외래키는 만든 부모 행을 가리키고, 기본키·UNIQUE는 겹치지 않으며, CHECK의 IN 목록·범위·비교·컬럼 순서·IS JSON을 지킵니다. 한글 이름·주소·전화번호, 날짜 범위, DBMS별 문법을 씁니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), rows: { type: 'number', description: '테이블마다 행 수 (기본 10, 최대 200)' }, tables: { type: 'object', additionalProperties: { type: 'number' }, description: '선택: {"테이블": 행 수}. 주면 그 테이블과 부모만 만듭니다' },
      dialect: str('데이터베이스 종류 (기본: ERD 설정값)', { enum: ['mysql', 'postgresql', 'oracle', 'mssql', 'sqlite'] }), date_from: str('날짜 범위 시작 YYYY-MM-DD'), date_to: str('날짜 범위 끝 YYYY-MM-DD'), seed: { type: 'number', description: '같은 값이면 같은 데이터' } }, required: ['erd_id'] },
    annotations: { readOnlyHint: true } },
  { name: 'learn_sql', title: 'SQL 학습', description: '학생의 ERD로 SQL을 설명합니다. kind: join(tables 2개 이상을 관계를 따라 잇는 SELECT, join: inner|left와 결과 차이 설명) · crud(tables[0]의 INSERT·SELECT·UPDATE·DELETE와 키 때문에 지켜야 할 순서) · relation(관계를 말로 풀고 외래키를 두는 이유) · error(error에 DB 오류 메시지를 주면 원인·해결·관련 테이블).',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), kind: str('join, crud, relation, error', { enum: ['join', 'crud', 'relation', 'error'] }), tables: { type: 'array', items: { type: 'string' }, description: '테이블 이름들' },
      join: str('inner 또는 left', { enum: ['inner', 'left'] }), relation: str('선택: 관계 id나 제약조건 이름'), error: str('kind가 error일 때 오류 메시지'), dialect: str('데이터베이스 종류', { enum: ['mysql', 'postgresql', 'oracle', 'mssql', 'sqlite'] }) }, required: ['erd_id', 'kind'] },
    annotations: { readOnlyHint: true } },
  { name: 'generate_dictionary', title: '정의서·데이터 사전', description: '설계 문서를 만듭니다: 테이블 목록, 테이블 정의서, 컬럼 정의서, 데이터 사전(같은 용어의 물리명·타입이 다르면 표시), 테이블 관계 정의서, 제약조건 정의서, 인덱스 정의서. format은 markdown(한 문서) 또는 csv(문서마다 하나). 편집기의 내보내기에서는 Excel·Word·PDF로도 받을 수 있습니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), format: str('markdown 또는 csv', { enum: ['markdown', 'csv'] }), parts: { type: 'array', items: { type: 'string', enum: ['tables', 'definition', 'columns', 'dictionary', 'relations', 'constraints', 'indexes'] }, description: '선택: 넣을 문서' },
      dialect: str('제약조건 이름을 지을 데이터베이스', { enum: ['mysql', 'postgresql', 'oracle', 'mssql', 'sqlite'] }) }, required: ['erd_id'] },
    annotations: { readOnlyHint: true } },
  { name: 'export_code', title: '다른 형식으로 내보내기', description: 'ERD를 MongoDB($jsonSchema 검증이 있는 mongosh 스크립트), Mongoose 모델, MongoDB 예시 문서, TypeScript 타입으로 만듭니다. SQL은 export_sql을 쓰세요.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), format: str('형식', { enum: FORMATS }) }, required: ['erd_id', 'format'] }, annotations: { readOnlyHint: true } },
  { name: 'compare_versions', title: '버전 비교', description: '두 버전(스냅샷 또는 지금 상태)을 비교해 추가·삭제·수정된 테이블, 컬럼(타입 전후), 관계, 제약조건을 요약하고, 이전 버전 DB를 새 버전에 맞추는 ALTER SQL을 만듭니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), from: str('이전 버전: snapshot_id, "latest"(가장 최근 스냅샷, 기본) 또는 "current"'), to: str('새 버전: snapshot_id 또는 "current"(기본)'),
      dialect: str('ALTER SQL의 데이터베이스 (기본: ERD 설정값)', { enum: ['mysql', 'postgresql', 'oracle', 'mssql', 'sqlite'] }), sql: { type: 'boolean', description: 'false면 ALTER SQL을 빼고 요약만' } }, required: ['erd_id'] },
    annotations: { readOnlyHint: true } },
  { name: 'list_snapshots', title: '스냅샷 목록', description: 'ERD의 스냅샷(저장해 둔 상태) 목록입니다. AI가 바꾸기 직전 상태는 made_by_ai로 표시됩니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id') }, required: ['erd_id'] }, annotations: { readOnlyHint: true } },
  { name: 'save_snapshot', title: '스냅샷 저장', description: '지금 ERD 상태를 이름을 붙여 저장합니다. 편집기의 스냅샷 목록에도 보입니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), name: str('스냅샷 이름') }, required: ['erd_id'] } },
  { name: 'restore_snapshot', title: '스냅샷으로 되돌리기', description: 'ERD를 스냅샷 상태로 되돌립니다. snapshot_id에 "last_ai"를 주면 아직 되돌리지 않은 가장 최근 AI 수정을 취소합니다(여러 번 부르면 한 단계씩 더 거슬러 갑니다). tables나 columns를 주면 그 테이블·컬럼만 스냅샷대로 되돌리고(부분 복구), 함께 다시 만들어지거나 없어지는 관계를 알려 줍니다. dry_run: true면 저장하지 않고 영향만 보여 줍니다. 되돌리기 직전 상태도 스냅샷으로 남습니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), snapshot_id: str('list_snapshots의 snapshot_id 또는 "last_ai"'),
      tables: { type: 'array', items: { type: 'string' }, description: '선택: 이 테이블들만 되돌리기 (지금 없는 테이블은 다시 만들고, 스냅샷에 없던 테이블은 지움)' },
      columns: { type: 'array', items: { type: 'object', properties: { table: str('테이블'), column: str('컬럼') }, required: ['table', 'column'] }, description: '선택: 이 컬럼들만 되돌리기' },
      dry_run: { type: 'boolean', description: 'true면 바꾸지 않고 무엇이 바뀌는지만 보여 줌' } }, required: ['erd_id', 'snapshot_id'] },
    annotations: { destructiveHint: true } },
  { name: 'get_history', title: '변경 기록', description: '최근 변경 기록(무엇을, 누가, 언제)을 최신순으로 보여 줍니다. 편집기 기록 패널과 같은 내용입니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), limit: { type: 'number', description: '몇 개 (기본 30, 최대 200)' } }, required: ['erd_id'] }, annotations: { readOnlyHint: true } },
  { name: 'list_comments', title: '댓글 읽기', description: 'ERD에 달린 댓글을 오래된 순으로 보여 줍니다. 해결된 댓글은 include_resolved가 true일 때만 보입니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), include_resolved: { type: 'boolean' } }, required: ['erd_id'] }, annotations: { readOnlyHint: true } },
  { name: 'add_comment', title: '댓글 달기', description: 'ERD 전체나 테이블 하나에 댓글을 달거나, reply_to로 댓글에 답합니다. 작성자는 "학생 이름 · AI"로 표시됩니다.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), text: str('댓글 내용'), table: str('선택: 테이블 이름'), reply_to: str('선택: 답할 comment_id') }, required: ['erd_id', 'text'] } },
  { name: 'resolve_comment', title: '댓글 해결 표시', description: '댓글을 해결됨으로 표시하거나(resolved: true, 기본) 다시 엽니다(false).',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), comment_id: str('comment_id'), resolved: { type: 'boolean' } }, required: ['erd_id', 'comment_id'] } },
  { name: 'copy_erd', title: 'ERD 복사', description: 'ERD를 통째로 복사합니다. to가 group이면 우리 조 ERD로, mine이면 내 ERD로 복사합니다(조 ERD를 내 ERD로 가져오기도 됨).',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), to: str('mine 또는 group', { enum: ['mine', 'group'] }), name: str('선택: 새 이름 (기본: "원래 이름 복사")') }, required: ['erd_id', 'to'] } },
  { name: 'delete_erd', title: 'ERD 삭제', description: 'ERD 하나를 스냅샷·댓글·기록까지 모두 지웁니다. 되돌릴 수 없습니다. 내 ERD는 지울 수 있고, 조장·조원은 우리 조 ERD도 지울 수 있고, 검토자·방문자는 지울 수 없습니다. confirm_name에 ERD 이름을 정확히 넣어야 하며, 학생에게 먼저 확인받으세요.',
    inputSchema: { type: 'object', properties: { erd_id: str('ERD id'), confirm_name: str('지울 ERD의 이름 (확인용)') }, required: ['erd_id', 'confirm_name'] },
    annotations: { destructiveHint: true } },
];

const json = (body, status = 200, extra = {}) => new Response(body == null ? null : JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', ...extra },
});
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS', 'Access-Control-Allow-Headers': '*', 'Access-Control-Expose-Headers': 'Mcp-Session-Id' };

function base64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }] });

// tools that change an ERD and so take based_on_version
const VERSIONED = new Set(['edit_erd', 'import_sql', 'sync_foreign_keys', 'restore_snapshot']);
for (const t of TOOLS) if (VERSIONED.has(t.name)) t.inputSchema.properties.based_on_version = str('선택: get_erd가 준 version. 그 뒤 다른 사람이 ERD를 고쳤으면 아무것도 바꾸지 않고 알려 줍니다');
const when = (t) => { try { return new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }); } catch { return ''; } };

async function callTool(server, key, name, a = {}) {
  const s = await session(server, key, name);
  if (VERSIONED.has(name) && a.based_on_version && a.erd_id) {
    const cur = await loadErd(server, s, a.erd_id);
    if (cur.version !== String(a.based_on_version)) {
      const last = [...cur.raw.values()].filter((x) => x.at).sort((x, y) => y.at - x.at)[0];
      throw new Conflict(`get_erd로 읽은 뒤(버전 ${a.based_on_version}) ERD가 바뀌었어요 (지금 버전 ${cur.version}${last ? `, 마지막으로 고친 사람 ${last.by || '?'} · ${when(last.at)}` : ''}). 아무것도 바꾸지 않았어요. get_erd로 다시 읽고 바뀐 내용을 반영해서 다시 시도하세요.`);
    }
  }
  switch (name) {
    case 'list_erds': return text({ ...(await listErds(server, s)), connection: { read_only: !!s.read_only, ...(s.expires ? { expires: when(s.expires) } : {}) } });
    case 'get_erd': return text(view(await loadErd(server, s, a.erd_id), a.erd_id));
    case 'export_sql': return text(sqlOf(await loadErd(server, s, a.erd_id), a.dialect));
    case 'create_erd': {
      const e = await createErd(server, s, a.name, a.where);
      const info = a.sql ? applySql(e.d, a.sql, 'replace') : null;
      if (info) await saveErd(server, s, e);
      return text({ erd_id: e.id, name: e.d.name, where: e.where, ...(info ? { imported: info } : {}) });
    }
    case 'import_sql': {
      const e = await loadErd(server, s, a.erd_id);
      const pre = JSON.stringify(e.d);
      const info = applySql(e.d, a.sql, a.mode === 'replace' ? 'replace' : 'merge');
      return text({ ...info, saved: await commit(server, s, e, pre, 'AI SQL 가져오기') });
    }
    case 'edit_erd': {
      const e = await loadErd(server, s, a.erd_id);
      const pre = JSON.stringify(e.d);
      const done = applyOps(e.d, a.operations);
      if (a.dry_run) {
        const x = diffErd(JSON.parse(pre), e.d);
        return text({ dry_run: true, done, would_change: diffJson(x), note: '저장하지 않았어요. 괜찮으면 dry_run 없이 같은 operations로 다시 부르세요.' });
      }
      return text({ done, saved: await commit(server, s, e, pre, `AI 수정: ${[...new Set(done)].slice(0, 3).join(', ')}`) });
    }
    case 'view_erd': {
      const e = await loadErd(server, s, a.erd_id);
      const check = layoutCheck(e.d);
      const pic = toSvg(e.d, { focus: Array.isArray(a.focus) ? a.focus : null });
      if (!pic) throw new ApiError('focus에 준 테이블을 찾지 못했어요.');
      const content = [];
      if (server.renderPng) {
        try { content.push({ type: 'image', data: base64(await server.renderPng(pic.svg)), mimeType: 'image/png' }); } catch (err) { check.image_error = `그림을 만들지 못했어요: ${err.message}`; }
      } else check.image_error = '이 서버에서는 그림을 만들 수 없어요.';
      content.push({ type: 'text', text: JSON.stringify({ erd_id: a.erd_id, name: e.d.name, ...check }, null, 1) });
      return { content };
    }
    case 'sync_foreign_keys': return text(await syncForeignKeys(server, s, a.erd_id, a));
    case 'validate_sql': return text(validateSql(await loadErd(server, s, a.erd_id), a.erd_id, a.dialect));
    case 'review_erd': return text(review(await loadErd(server, s, a.erd_id), a.erd_id));
    case 'check_requirements': return text(await checkRequirements(server, s, a.erd_id, a.text));
    case 'generate_dummy_data': return text(dummyData(await loadErd(server, s, a.erd_id), a));
    case 'learn_sql': return text(learnSql(await loadErd(server, s, a.erd_id), a));
    case 'generate_dictionary': return text(dictionary(await loadErd(server, s, a.erd_id), a));
    case 'export_code': return text(exportCode(await loadErd(server, s, a.erd_id), a.format));
    case 'list_snapshots': return text(await listSnapshots(server, s, a.erd_id));
    case 'save_snapshot': return text(await saveSnapshot(server, s, a.erd_id, a.name));
    case 'restore_snapshot': return text(await restoreSnapshot(server, s, a.erd_id, a.snapshot_id, { tables: a.tables, columns: a.columns, dry_run: !!a.dry_run }));
    case 'compare_versions': return text(await compareVersions(server, s, a.erd_id, { from: a.from || 'latest', to: a.to || 'current', dialect: a.dialect, sql: a.sql !== false }));
    case 'get_history': return text(await history(server, s, a.erd_id, a.limit));
    case 'list_comments': return text(await listComments(server, s, a.erd_id, !!a.include_resolved));
    case 'add_comment': return text(await addComment(server, s, a.erd_id, a));
    case 'resolve_comment': return text(await resolveComment(server, s, a.erd_id, a.comment_id, a.resolved !== false));
    case 'copy_erd': return text(await copyErd(server, s, a.erd_id, a.to, a.name));
    case 'delete_erd': return text(await deleteErd(server, s, a.erd_id, a.confirm_name));
    default: throw new ApiError(`모르는 도구: ${name}`);
  }
}

// a connection key never goes back out whole
const mask = (m) => String(m).replace(/erd_[0-9a-f]{44}([0-9a-f]{4})/g, 'erd_…$1');

async function answer(server, key, msg) {
  const { id, method, params = {} } = msg || {};
  if (id === undefined || id === null) return null; // a notification
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const err = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  try {
    switch (method) {
      case 'initialize':
        return ok({ protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
          capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'erd-academy', title: 'ERD 아카데미', version: '1.0.0' }, instructions: INSTRUCTIONS });
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: TOOLS });
      case 'resources/list': return ok({ resources: [] });
      case 'prompts/list': return ok({ prompts: [] });
      case 'tools/call':
        try { return ok(await callTool(server, key, params.name, params.arguments || {})); } catch (e) {
          if (!(e instanceof ApiError)) throw e;
          const m = e.message === 'bad_key' ? 'AI 연결 키가 맞지 않거나 취소되었어요. ERD 아카데미 홈의 "AI 연결"에서 새 주소를 받아 커넥터를 다시 연결하세요.'
            : e.message === EXPIRED ? 'AI 연결 주소의 기간이 끝났어요. 학생이 ERD 아카데미 홈의 "AI 연결"에서 새 주소를 만들고 커넥터를 다시 연결해야 해요.' : e.message;
          return ok({ ...text(mask(m)), isError: true });
        }
      default: return err(-32601, `Method not found: ${method}`);
    }
  } catch (e) {
    return err(-32603, mask(`서버 오류: ${e.message}`));
  }
}

const keyFrom = (req) => {
  const u = new URL(req.url);
  const seg = u.pathname.split('/').find((x) => /^erd_[0-9a-f]{48}$/.test(x));
  const bearer = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  return seg || u.searchParams.get('key') || (/^erd_/.test(bearer) ? bearer : '');
};

export function createHandler(config) {
  const server = connect(config);
  return async (req) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (req.method === 'GET') {
      // no server-to-client stream; a browser visit gets a short note
      if ((req.headers.get('accept') || '').includes('text/event-stream')) return new Response(null, { status: 405, headers: { ...CORS, Allow: 'POST' } });
      return new Response('ERD 아카데미 MCP 서버입니다. 이 주소를 AI의 커넥터(MCP 서버)로 추가하세요.', { headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS } });
    }
    if (req.method === 'DELETE') return new Response(null, { status: 204, headers: CORS });
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: { ...CORS, Allow: 'POST' } });
    const key = keyFrom(req);
    let body;
    try { body = await req.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400); }
    if (!key) return json({ jsonrpc: '2.0', id: body?.id ?? null, error: { code: -32001, message: 'AI 연결 키가 없어요. 주소 끝에 /erd_… 키를 붙이세요.' } }, 401);
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((m) => answer(server, key, m)))).filter(Boolean);
      return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
    }
    const out = await answer(server, key, body);
    return out ? json(out) : new Response(null, { status: 202, headers: CORS });
  };
}
