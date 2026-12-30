import { test, expect } from '@playwright/test';
import { createHandler } from '../src/api/mcp.js';
import { teamKey } from '../src/api/erd-api.js';
import { renderPng } from './png.js';

// The MCP server against an in-memory stand-in for the class server; fake key and names only.
const KEY = 'erd_' + 'ab'.repeat(24);
function fakeServer({ png = false } = {}) {
  const docs = new Map();
  // knobs for the safety tests: a read-only or expired address, a write that fails, and a log
  const state = { readOnly: false, expired: false, failSet: null, tools: [] };
  const broadcasts = [];
  const fetchImpl = async (url, init) => {
    const fn = url.split('/').pop();
    const a = init.body ? JSON.parse(init.body) : {};
    let result = null, status = 200;
    if (url.endsWith('/realtime/v1/api/broadcast')) { broadcasts.push(...a.messages); return new Response('{}'); }
    switch (fn) {
      case 'ai_session':
        if (a.p_key !== KEY) { status = 400; result = { message: 'bad_key' }; break; }
        if (state.expired) { result = { error: 'key_expired' }; break; }
        state.tools.push(a.p_tool);
        result = { token: 't1', nick: '홍길동', group: 2, account: 'acc-1', class: '테스트', locked: false, room: 'r1', read_only: state.readOnly, expires: '2026-12-24T00:00:00Z' }; break;
      case 'team_room': result = 'room-' + a.p_team; break;
      case 'doc_get': result = docs.get(a.p_path) ?? null; break;
      case 'doc_set': {
        if (state.readOnly) { status = 400; result = { message: 'ai_read_only' }; break; }
        if (state.failSet?.(a.p_path)) { status = 500; result = { message: 'network down' }; break; }
        // like the server: someone saved this item after the writer read it
        if (state.saved?.(a)) { result = state.saved(a); break; }
        // like the server: an ERD's own document keeps the creator it was first written by
        const erd = /^teams\/[^/]+\/diagrams\/[^/]+$/.test(a.p_path);
        const old = docs.get(a.p_path);
        const data = { ...a.p_data };
        delete data.createdById;
        if (erd) { if (!old) data.createdById = 'acc-1'; else if (old.createdById) data.createdById = old.createdById; }
        docs.set(a.p_path, data);
        break;
      }
      case 'doc_delete': if (state.readOnly) { status = 400; result = { message: 'ai_read_only' }; break; }
        result = state.saved?.(a) ?? null;
        if (!result) docs.delete(a.p_path); break;
      case 'erd_delete': {
        const p = a.p_path, d = docs.get(p);
        if (d && !p.startsWith('teams/t40') && d.createdById !== 'acc-1') { status = 400; result = { message: 'not_creator' }; break; }
        for (const k of [...docs.keys()]) if (k === p || k.startsWith(p + '/')) docs.delete(k);
        break;
      }
      case 'doc_list': result = [...docs].filter(([k]) => k.slice(0, k.lastIndexOf('/')) === a.p_parent).map(([path, data]) => ({ path, data })); break;
    }
    return new Response(JSON.stringify(result), { status });
  };
  return { docs, broadcasts, state, handler: createHandler({ url: 'https://x.supabase.co', anonKey: 'pk', fetchImpl, ...(png ? { renderPng } : {}) }) };
}
let n = 0;
async function call(h, method, params, key = KEY) {
  const r = await h(new Request(`https://x.supabase.co/functions/v1/erd-mcp/${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }) }));
  return r.json();
}
const tool = async (h, name, args, key) => {
  const r = await call(h, 'tools/call', { name, arguments: args }, key);
  const t = r.result.content.find((c) => c.type === 'text').text;
  return { error: !!r.result.isError, text: t, data: (() => { try { return JSON.parse(t); } catch { return null; } })() };
};

const SQL = `CREATE TABLE member (
  member_id BIGINT PRIMARY KEY COMMENT '회원 번호',
  name VARCHAR(50) NOT NULL COMMENT '이름'
);
CREATE TABLE orders (
  order_id BIGINT PRIMARY KEY,
  member_id BIGINT NOT NULL,
  FOREIGN KEY (member_id) REFERENCES member(member_id)
);`;

test('handshake and tool list follow the MCP shape', async () => {
  const { handler } = fakeServer();
  const init = await call(handler, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  expect(init.result.protocolVersion).toBe('2025-06-18');
  expect(init.result.capabilities.tools).toBeTruthy();
  const note = await handler(new Request('https://x/erd-mcp/' + KEY, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) }));
  expect(note.status).toBe(202);
  const list = await call(handler, 'tools/list', {});
  expect(list.result.tools.map((t) => t.name)).toEqual(['list_erds', 'get_erd', 'export_sql', 'create_erd', 'import_sql', 'edit_erd', 'view_erd', 'review_erd', 'validate_sql', 'sync_foreign_keys', 'check_requirements', 'generate_dummy_data', 'learn_sql', 'generate_dictionary', 'export_code',
    'compare_versions', 'list_snapshots', 'save_snapshot', 'restore_snapshot', 'get_history', 'list_comments', 'add_comment', 'resolve_comment', 'copy_erd', 'delete_erd']);
  const unknown = await call(handler, 'nope', {});
  expect(unknown.error.code).toBe(-32601);
});

test('a wrong key is refused with a message the AI can pass on', async () => {
  const { handler } = fakeServer();
  const r = await tool(handler, 'list_erds', {}, 'erd_' + 'cd'.repeat(24));
  expect(r.error).toBe(true);
  expect(r.text).toContain('AI 연결 키');
});

test('create from SQL, read, edit, export, and editors are told', async () => {
  const { handler, docs, broadcasts } = fakeServer();
  const made = await tool(handler, 'create_erd', { name: '쇼핑몰', sql: SQL });
  expect(made.error).toBe(false);
  const id = made.data.erd_id;
  // stored where the editor looks: the student's own space, one item per table and relation
  const base = `teams/${teamKey('@acc-1')}/diagrams/${id}`;
  expect(docs.get(base).name).toBe('쇼핑몰');
  expect([...docs.keys()].filter((k) => k.startsWith(base + '/items/tb~'))).toHaveLength(2);
  // editors hear about it on the ERD's own team channel, not the class-wide one
  const team = base.split('/')[1];
  expect(broadcasts.some((m) => m.topic === `erd-room-${team}` && m.payload.path === base)).toBe(true);
  expect(broadcasts.some((m) => m.topic === 'erd-r1')).toBe(false);

  const list = await tool(handler, 'list_erds', {});
  expect(list.data.mine.map((x) => x.erd_id)).toEqual([id]);
  expect(list.data.group).toBe('2조');

  const erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(erd.tables.map((t) => t.name)).toEqual(['member', 'orders']);
  expect(erd.tables[0].columns[0]).toMatchObject({ name: 'member_id', pk: true, comment: '회원 번호' });
  expect(erd.relations[0]).toMatchObject({ parent: 'member', child: 'orders', identifying: false, cardinality: 'z-n' });

  const edited = await tool(handler, 'edit_erd', { erd_id: id, operations: [
    { op: 'comments_to_logical' },
    { op: 'update_table', table: 'member', logical: '회원' },
    { op: 'add_column', table: 'member', name: 'email', type: 'VARCHAR(100)', unique: true, comment: '이메일' },
    { op: 'set_relation', parent: 'member', child: 'orders', cardinality: 'o-n' },
  ] });
  expect(edited.error).toBe(false);
  const after = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(after.tables[0].logical).toBe('회원');
  expect(after.tables[0].columns.map((c) => c.logical)).toEqual(['회원 번호', '이름', 'email']);
  expect(after.relations[0].cardinality).toBe('o-n');

  const sql = (await tool(handler, 'export_sql', { erd_id: id, dialect: 'postgresql' })).text;
  expect(sql).toContain('CREATE TABLE');
  expect(sql).toContain('email');

  // merge keeps positions and relations to tables the script leaves out
  const before = JSON.parse(docs.get(`${base}/items/${[...docs.keys()].find((k) => k.startsWith(base + '/items/tb~')).split('/').pop()}`).s);
  const merged = await tool(handler, 'import_sql', { erd_id: id, sql: 'CREATE TABLE member (member_id BIGINT PRIMARY KEY, name VARCHAR(80), phone VARCHAR(20));' });
  expect(merged.error).toBe(false);
  const m2 = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(m2.tables.find((t) => t.name === 'member').columns.map((c) => c.name)).toEqual(['member_id', 'name', 'phone']);
  expect(m2.relations).toHaveLength(1);
  const memberNow = [...docs.entries()].map(([, v]) => v.s && JSON.parse(v.s)).find((t) => t && t.physical === 'member');
  expect([memberNow.x, memberNow.y]).toEqual([before.x, before.y]);

  const bad = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'remove_column', table: 'orders', column: 'member_id' }] });
  expect(bad.error).toBe(true);
  expect(bad.text).toContain('관계');
});

test('the AI can colour tables and move them', async () => {
  const { handler } = fakeServer();
  const id = (await tool(handler, 'create_erd', { name: '색과 위치', sql: SQL })).data.erd_id;
  const start = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(start.tables[0]).toMatchObject({ color: 'default' });
  const ok = await tool(handler, 'edit_erd', { erd_id: id, operations: [
    { op: 'set_color', table: 'member', color: '파랑' },
    { op: 'set_color', tables: ['orders'], color: 'Mint' },
    { op: 'move_table', table: 'member', x: 100, y: 200 },
    { op: 'move_table', table: 'orders', near: 'member', side: 'below' },
    { op: 'move_table', table: 'orders', dx: 10 },
  ] });
  expect(ok.error).toBe(false);
  const e = (await tool(handler, 'get_erd', { erd_id: id })).data;
  const [m, o] = e.tables;
  expect([m.color, o.color]).toEqual(['blue', 'mint']);
  expect([m.x, m.y]).toEqual([100, 200]);
  expect(o.x).toBe(110);
  expect(o.y).toBeGreaterThan(200);
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'set_color', all: true, color: 'red' }, { op: 'arrange' }] });
  const a = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(a.tables.map((t) => t.color)).toEqual(['red', 'red']);
  expect(a.tables[0]).toMatchObject({ x: 40, y: 40 });
  // a colour code works too, and only a real one
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'set_color', table: 'member', color: '#f63' }] });
  expect((await tool(handler, 'get_erd', { erd_id: id })).data.tables.find((t) => t.name === 'member').color).toBe('#FF6633');
  expect((await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'set_color', table: 'member', color: '#12345"' }] })).error).toBe(true);
  const inkNow = async () => (await tool(handler, 'get_erd', { erd_id: id })).data.tables.find((t) => t.name === 'member').text_color;
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'set_color', table: 'member', text_color: '#112233' }] });
  expect(await inkNow()).toBe('#112233');
  expect((await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'set_color', table: 'member', text_color: 'red"' }] })).error).toBe(true);
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'set_color', table: 'member', text_color: 'auto' }] });
  expect(await inkNow()).toBe(undefined);
  const bad = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'set_color', table: 'member', color: '무지개' }] });
  expect(bad.error).toBe(true);
  expect(bad.text).toContain('파랑');
});

test('the AI can edit and delete memos', async () => {
  const { handler, docs } = fakeServer();
  const id = (await tool(handler, 'create_erd', { name: '메모', sql: SQL })).data.erd_id;
  const base = `teams/${teamKey('@acc-1')}/diagrams/${id}/items/`;
  const memoItems = () => [...docs.keys()].filter((k) => k.startsWith(base) && !k.slice(base.length).startsWith('tb~') && docs.get(k)?.s && JSON.parse(docs.get(k).s).text != null);
  await tool(handler, 'edit_erd', { erd_id: id, operations: [
    { op: 'add_memo', text: '회원 가입 규칙' }, { op: 'add_memo', text: '주문 상태 정리', color: '분홍', x: 500, y: 60 }, { op: 'add_memo', text: '나중에 지울 것' },
  ] });
  let e = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(e.memos.map((m) => [m.no, m.text, m.color])).toEqual([[1, '회원 가입 규칙', 'yellow'], [2, '주문 상태 정리', 'pink'], [3, '나중에 지울 것', 'yellow']]);
  expect(e.memos[1]).toMatchObject({ x: 500, y: 60 });
  expect(memoItems()).toHaveLength(3);
  const ok = await tool(handler, 'edit_erd', { erd_id: id, operations: [
    { op: 'update_memo', memo: 1, text: '회원 가입: 이메일 필수', color: 'green' },
    { op: 'update_memo', memo: '주문 상태', append: '결제 → 배송 → 완료', dx: 20 },
    { op: 'remove_memo', memo: '지울 것' },
  ] });
  expect(ok.error).toBe(false);
  e = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(e.memos.map((m) => [m.text, m.color])).toEqual([['회원 가입: 이메일 필수', 'green'], ['주문 상태 정리\n결제 → 배송 → 완료', 'pink']]);
  expect(e.memos[1].x).toBe(520);
  expect(memoItems()).toHaveLength(2);
  // a bad memo number stops the whole batch: nothing is saved
  const missing = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'update_memo', memo: 1, text: 'x' }, { op: 'remove_memo', memo: 9 }] });
  expect(missing.error).toBe(true);
  expect(missing.text).toContain('9번 메모가 없어요');
  expect((await tool(handler, 'get_erd', { erd_id: id })).data.memos[0].text).toBe('회원 가입: 이메일 필수');
  // part of a text that two memos share is refused instead of guessing
  const amb = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'add_memo', text: '주문 취소 규칙' }, { op: 'remove_memo', memo: '주문' }] });
  expect(amb.error).toBe(true);
  expect(amb.text).toContain('2개예요');
  expect((await tool(handler, 'get_erd', { erd_id: id })).data.memos).toHaveLength(2);
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'remove_memo', all: true }] });
  expect((await tool(handler, 'get_erd', { erd_id: id })).data.memos).toEqual([]);
  expect(memoItems()).toHaveLength(0);
});

test('tables and relations are made directly, with key columns, column order and domains', async () => {
  const { handler } = fakeServer();
  const id = (await tool(handler, 'create_erd', { name: '직접' })).data.erd_id;
  const r = await tool(handler, 'edit_erd', { erd_id: id, operations: [
    { op: 'add_domain', name: '이름', type: 'VARCHAR(40)', comment: '사람 이름' },
    { op: 'add_table', name: 'member', logical: '회원', color: '파랑', columns: [
      { name: 'name', domain: '이름', not_null: true }, { name: 'member_id', type: 'BIGINT', pk: true, auto_increment: true }] },
    { op: 'add_table', name: 'orders', logical: '주문', near: 'member', columns: [{ name: 'order_id', type: 'BIGINT', pk: true }, { name: 'note', type: 'TEXT' }] },
    { op: 'add_relation', parent: 'member', child: 'orders', cardinality: 'o-n' },
    { op: 'add_table', name: 'order_item', columns: [{ name: 'line_no', type: 'INT', pk: true }] },
    { op: 'add_relation', parent: 'orders', child: 'order_item', identifying: true },
    { op: 'move_column', table: 'orders', column: 'note', first: true },
    { op: 'move_column', table: 'orders', column: 'note', after: 'order_id' },
    { op: 'set_description', text: '쇼핑몰 연습' }, { op: 'set_tags', tags: ['연습', '쇼핑몰'] },
  ] });
  expect(r.error, r.text).toBe(false);
  let e = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(e).toMatchObject({ description: '쇼핑몰 연습', tags: ['연습', '쇼핑몰'] });
  const t = (n) => e.tables.find((x) => x.name === n);
  expect(t('member').columns.map((c) => c.name)).toEqual(['member_id', 'name']);
  expect(t('member').columns[1]).toMatchObject({ type: 'VARCHAR(40)', domain: '이름' });
  expect(t('member').color).toBe('blue');
  expect(t('orders').x).toBeGreaterThan(t('member').x);
  expect(t('orders').columns.map((c) => c.name)).toEqual(['order_id', 'note', 'member_id']);
  expect(t('orders').columns[2]).toMatchObject({ type: 'BIGINT', not_null: true });
  expect(t('order_item').columns.map((c) => [c.name, !!c.pk])).toEqual([['line_no', true], ['order_id', true]]);
  expect(e.relations.map((x) => [x.parent, x.child, x.identifying, x.cardinality])).toEqual([['member', 'orders', false, 'o-n'], ['orders', 'order_item', true, 'z-n']]);
  expect(e.domains).toEqual([{ name: '이름', type: 'VARCHAR(40)', comment: '사람 이름', used: 1 }]);
  const sql = (await tool(handler, 'export_sql', { erd_id: id })).text;
  expect(sql).toMatch(/FOREIGN KEY \(`member_id`\)\s+REFERENCES `member`/);
  // a domain's type change reaches its columns; removing it keeps the type
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'update_domain', domain: '이름', type: 'VARCHAR(60)' }, { op: 'remove_domain', domain: '이름' }] });
  e = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(e.tables[0].columns[1]).toMatchObject({ type: 'VARCHAR(60)' });
  expect(e.tables[0].columns[1].domain).toBeUndefined();
  const noPk = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'add_table', name: 'x' }, { op: 'add_relation', parent: 'x', child: 'member' }] });
  expect(noPk.text).toContain('기본키');
});

test('every AI change can be undone step by step, and snapshots and history are shared with the editor', async () => {
  const { handler, docs } = fakeServer();
  const id = (await tool(handler, 'create_erd', { name: '되돌리기', sql: SQL })).data.erd_id;
  const base = `teams/${teamKey('@acc-1')}/diagrams/${id}`;
  const one = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'remove_table', table: 'orders' }] });
  expect(one.data.saved.snapshot_id).toMatch(/^s/);
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'update_table', table: 'member', logical: '회원' }] });
  const snaps = (await tool(handler, 'list_snapshots', { erd_id: id })).data.snapshots;
  expect(snaps).toHaveLength(2);
  expect(snaps.every((x) => x.made_by_ai)).toBe(true);
  // stored as the editor's snapshot panel reads it
  const raw = docs.get(`${base}/snaps/${snaps[1].snapshot_id}`);
  expect(JSON.parse(raw.data).tables).toHaveLength(2);
  // history: what the editor's history panel lists
  const h = (await tool(handler, 'get_history', { erd_id: id })).data.changes;
  expect(h[0].what).toContain('update_table');
  expect(h[1]).toMatchObject({ by: '홍길동 · AI', items: ['테이블 orders', '관계'] });
  expect(Object.keys(docs.get([...docs.keys()].find((k) => k.startsWith(base + '/log/'))).ch).length).toBeGreaterThan(0);
  // undo twice: first the rename, then the removal
  await tool(handler, 'restore_snapshot', { erd_id: id, snapshot_id: 'last_ai' });
  let e = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(e.tables.map((t) => [t.name, t.logical])).toEqual([['member', 'member']]);
  await tool(handler, 'restore_snapshot', { erd_id: id, snapshot_id: 'last_ai' });
  e = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(e.tables.map((t) => t.name)).toEqual(['member', 'orders']);
  expect(e.relations).toHaveLength(1);
  const none = await tool(handler, 'restore_snapshot', { erd_id: id, snapshot_id: 'last_ai' });
  expect(none.text).toContain('되돌릴 AI 수정이 없어요');
  // a named snapshot, restored by id
  const saved = (await tool(handler, 'save_snapshot', { erd_id: id, name: '완성본' })).data.snapshot_id;
  await tool(handler, 'import_sql', { erd_id: id, mode: 'replace', sql: 'CREATE TABLE only_one (id INT PRIMARY KEY);' });
  await tool(handler, 'restore_snapshot', { erd_id: id, snapshot_id: saved });
  expect((await tool(handler, 'get_erd', { erd_id: id })).data.tables.map((t) => t.name)).toEqual(['member', 'orders']);
  // nothing changed: no snapshot, no log line
  const before = docs.size;
  const same = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'set_dialect', dialect: 'mysql' }] });
  expect(same.data.saved.changed).toBe(0);
  expect(docs.size).toBe(before);
});

test('comments, review, copy, delete and other exports', async () => {
  const { handler, docs } = fakeServer();
  const id = (await tool(handler, 'create_erd', { name: '검토', sql: SQL + 'CREATE TABLE lonely (code VARCHAR, item_id INT);' })).data.erd_id;
  // review
  const rv = (await tool(handler, 'review_erd', { erd_id: id })).data;
  const msg = (tb) => rv.issues.filter((x) => x.table === tb).map((x) => x.message).join(' | ');
  expect(rv.summary.errors).toBeGreaterThan(0);
  expect(rv.issues[0].level).toBe('error');
  expect(msg('lonely')).toContain('기본키(PK)가 없어요');
  expect(msg('lonely')).toContain('관계가 없어요');
  expect(msg('lonely')).toContain('길이가 없어요');
  expect(msg('member')).not.toContain('기본키');
  // comments
  const c1 = (await tool(handler, 'add_comment', { erd_id: id, text: 'PK를 정해 주세요', table: 'lonely' })).data.comment_id;
  await tool(handler, 'add_comment', { erd_id: id, text: '전체적으로 좋아요' });
  await tool(handler, 'add_comment', { erd_id: id, text: 'code를 PK로 할게요', reply_to: c1 });
  let cs = (await tool(handler, 'list_comments', { erd_id: id })).data.comments;
  expect(cs.map((c) => [c.text, c.on ?? null, c.reply_to ? 'reply' : null])).toEqual([['PK를 정해 주세요', 'lonely', null], ['전체적으로 좋아요', null, null], ['code를 PK로 할게요', 'lonely', 'reply']]);
  expect(cs[0].by).toBe('홍길동 · AI');
  for (const c of cs.filter((x) => x.on === 'lonely')) await tool(handler, 'resolve_comment', { erd_id: id, comment_id: c.comment_id });
  cs = (await tool(handler, 'list_comments', { erd_id: id })).data.comments;
  expect(cs.map((c) => c.text)).toEqual(['전체적으로 좋아요']);
  expect((await tool(handler, 'list_comments', { erd_id: id, include_resolved: true })).data.comments).toHaveLength(3);
  // other exports
  expect((await tool(handler, 'export_code', { erd_id: id, format: 'mongo_schema' })).text).toContain('$jsonSchema');
  expect((await tool(handler, 'export_code', { erd_id: id, format: 'mongoose' })).text).toContain('mongoose');
  expect((await tool(handler, 'export_code', { erd_id: id, format: 'typescript' })).text).toContain('interface');
  // copy to the group and back to mine
  const g = (await tool(handler, 'copy_erd', { erd_id: id, to: 'group' })).data;
  expect(g).toMatchObject({ where: 'group', name: '검토 복사', tables: 3 });
  expect([...docs.keys()].some((k) => k.startsWith(`teams/${teamKey('2조')}/diagrams/${g.erd_id}/items/tb~`))).toBe(true);
  const list = (await tool(handler, 'list_erds', {})).data;
  expect(list.group_erds.map((x) => x.name)).toEqual(['검토 복사']);
  expect(list.group_erds[0]).toMatchObject({ made_by_me: true, created_by: '홍길동' });
  // a group ERD someone else made cannot be deleted; one I made can
  const other = `teams/${teamKey('2조')}/diagrams/dother1`;
  docs.set(other, { name: '남의 것', createdBy: '김철수', createdById: 'acc-9' });
  expect((await tool(handler, 'list_erds', {})).data.group_erds.find((x) => x.erd_id === 'dother1').made_by_me).toBe(false);
  const refused = await tool(handler, 'delete_erd', { erd_id: 'dother1', confirm_name: '남의 것' });
  expect(refused.error).toBe(true);
  expect(refused.text).toContain('지울 권한이 없어요');
  expect(docs.has(other)).toBe(true);
  expect((await tool(handler, 'delete_erd', { erd_id: g.erd_id, confirm_name: '검토 복사' })).error).toBe(false);
  expect([...docs.keys()].some((k) => k.includes(g.erd_id))).toBe(false);
  // only with the right name
  expect((await tool(handler, 'delete_erd', { erd_id: id, confirm_name: '틀린 이름' })).text).toContain('"검토"');
  const del = await tool(handler, 'delete_erd', { erd_id: id, confirm_name: '검토' });
  expect(del.error).toBe(false);
  expect([...docs.keys()].some((k) => k.includes(id))).toBe(false);
});

test('constraints: two keys to one table, CHECK, UNIQUE, indexes, names and the SQL check', async () => {
  const { handler } = fakeServer();
  const made = await tool(handler, 'create_erd', { name: '지도', sql: `CREATE TABLE MAP_NODES (NODE_ID NUMBER(19) PRIMARY KEY, NAME VARCHAR2(50), IS_ACTIVE CHAR(1));
CREATE TABLE MAP_EDGES (EDGE_ID NUMBER(19) PRIMARY KEY, DISTANCE NUMBER(10,2), CHECK (DISTANCE > 0));
CREATE SEQUENCE SEQ_EDGES;` });
  const id = made.data.erd_id;
  expect(made.data.imported).toMatchObject({ checks: 1, skipped: 1, skipped_list: ['CREATE SEQUENCE SEQ_EDGES — ERD에 담지 않는 객체라 건너뛰었어요.'] });
  const ok = await tool(handler, 'edit_erd', { erd_id: id, operations: [
    { op: 'add_relation', parent: 'MAP_NODES', child: 'MAP_EDGES', columns: ['START_NODE_ID'], cardinality: 'o-n' },
    { op: 'add_relation', parent: 'MAP_NODES', child: 'MAP_EDGES', columns: ['END_NODE_ID'], cardinality: 'o-n' },
    { op: 'add_check', table: 'MAP_EDGES', expr: 'START_NODE_ID <> END_NODE_ID' },
    { op: 'add_check', table: 'MAP_NODES', expr: "IS_ACTIVE IN ('Y', 'N')", name: 'CK_NODE_ACTIVE' },
    { op: 'add_unique', table: 'MAP_EDGES', columns: ['START_NODE_ID', 'END_NODE_ID'] },
    { op: 'add_index', table: 'MAP_EDGES', columns: ['END_NODE_ID DESC', 'DISTANCE'] },
    { op: 'set_relation', parent: 'MAP_NODES', child: 'MAP_EDGES', columns: ['END_NODE_ID'], name: 'FK_EDGE_END' },
  ] });
  expect(ok.error).toBe(false);
  // with two relations between the same tables, the AI must say which one
  const which = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'set_relation', parent: 'MAP_NODES', child: 'MAP_EDGES', identifying: true }] });
  expect(which.error).toBe(true);
  expect(which.text).toContain('관계가 2개예요');
  const erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(erd.relations.map((r) => r.name)).toEqual(['FK_MAP_EDGES_START_NODE_ID', 'FK_EDGE_END']);
  const edges = erd.tables.find((t) => t.name === 'MAP_EDGES');
  expect(edges.checks.map((k) => k.expr)).toEqual(['DISTANCE > 0', 'START_NODE_ID <> END_NODE_ID']);
  expect(edges.uniques).toEqual([{ name: 'UQ_MAP_EDGES_START_NODE_ID_END_NODE_ID', columns: ['START_NODE_ID', 'END_NODE_ID'] }]);
  expect(edges.indexes).toEqual([{ name: 'IDX_MAP_EDGES_END_NODE_ID_DISTANCE', columns: ['END_NODE_ID DESC', 'DISTANCE'] }]);

  const sql = (await tool(handler, 'export_sql', { erd_id: id, dialect: 'oracle' })).text;
  expect(sql).toContain('ADD CONSTRAINT FK_MAP_EDGES_START_NODE_ID FOREIGN KEY (START_NODE_ID)');
  expect(sql).toContain('ADD CONSTRAINT FK_EDGE_END FOREIGN KEY (END_NODE_ID)');
  expect(sql).toContain("CONSTRAINT CK_NODE_ACTIVE CHECK (IS_ACTIVE IN ('Y', 'N'))");
  expect(sql).toContain('CREATE INDEX IDX_MAP_EDGES_END_NODE_ID_DISTANCE ON MAP_EDGES (END_NODE_ID DESC, DISTANCE);');

  let v = (await tool(handler, 'validate_sql', { erd_id: id, dialect: 'oracle' })).data;
  expect(v).toMatchObject({ runnable: true, summary: { errors: 0, checks: 3, uniques: 1, indexes: 1, relations: 2 } });
  // a name used twice and a typo in a condition stop the script
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'update_check', table: 'MAP_NODES', check: 'CK_NODE_ACTIVE', name: 'FK_EDGE_END' }, { op: 'add_check', table: 'MAP_NODES', expr: 'NAMEE IS NOT NULL' }] });
  v = (await tool(handler, 'validate_sql', { erd_id: id, dialect: 'oracle' })).data;
  expect(v.runnable).toBe(false);
  expect(v.issues.map((x) => x.code)).toEqual(expect.arrayContaining(['name_duplicate', 'check_no_column']));
  expect((await tool(handler, 'review_erd', { erd_id: id })).text).toContain('FK_EDGE_END');
  // and they go again
  const fixed = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'remove_check', table: 'MAP_NODES', expr: 'NAMEE IS NOT NULL' }, { op: 'update_check', table: 'MAP_NODES', check: 'FK_EDGE_END', name: '' }, { op: 'remove_index', table: 'MAP_EDGES', columns: ['END_NODE_ID', 'DISTANCE'] }, { op: 'remove_unique', table: 'MAP_EDGES', columns: ['START_NODE_ID', 'END_NODE_ID'] }] });
  expect(fixed.error).toBe(false);
  v = (await tool(handler, 'validate_sql', { erd_id: id, dialect: 'oracle' })).data;
  expect(v).toMatchObject({ runnable: true, summary: { checks: 3, uniques: 0, indexes: 0 } });
});

test('view_erd shows the ERD as a picture and says what overlaps or crosses', async () => {
  const { handler } = fakeServer({ png: true });
  const id = (await tool(handler, 'create_erd', { name: '화면', sql: SQL })).data.erd_id;
  // tidy: a PNG of the canvas and no layout problems
  let r = await call(handler, 'tools/call', { name: 'view_erd', arguments: { erd_id: id } });
  const img = r.result.content.find((c) => c.type === 'image');
  expect(img.mimeType).toBe('image/png');
  const png = Buffer.from(img.data, 'base64');
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  expect(png.readUInt32BE(16)).toBeGreaterThan(300); // width
  let check = JSON.parse(r.result.content.find((c) => c.type === 'text').text);
  expect(check).toMatchObject({ ok: true, name: '화면' });
  expect(check.tables.map((t) => t.name)).toEqual(['member', 'orders']);
  // a table between member and orders, twin on top of orders, and a memo over member
  await tool(handler, 'edit_erd', { erd_id: id, operations: [
    { op: 'add_table', name: 'blocker', x: 420, y: 40, columns: [{ name: 'id', type: 'INT', pk: true }] },
    { op: 'move_table', table: 'member', x: 40, y: 40 }, { op: 'move_table', table: 'orders', x: 800, y: 40 },
    { op: 'add_memo', text: '가리는 메모', x: 60, y: 50 },
    { op: 'add_table', name: 'twin', x: 820, y: 60, columns: [{ name: 'id', type: 'INT', pk: true }] },
  ] });
  check = JSON.parse((await tool(handler, 'view_erd', { erd_id: id })).text);
  const kinds = check.issues.map((x) => x.kind);
  expect(check.ok).toBe(false);
  expect(kinds).toContain('tables_overlap');
  expect(kinds).toContain('memo_covers_table');
  // the member → orders line goes around blocker, as in the editor, so it is not reported
  expect(kinds).not.toContain('line_through_table');
  expect(check.tip).toContain('move_table');
  // two relations whose lines cross
  const crossing = (await tool(handler, 'create_erd', { name: '교차' })).data.erd_id;
  await tool(handler, 'edit_erd', { erd_id: crossing, operations: [
    { op: 'add_table', name: 'a', x: 0, y: 0, columns: [{ name: 'a_id', type: 'INT', pk: true }] },
    { op: 'add_table', name: 'b', x: 600, y: 400, columns: [{ name: 'b_id', type: 'INT', pk: true }] },
    { op: 'add_table', name: 'c', x: 600, y: 0, columns: [{ name: 'c_id', type: 'INT', pk: true }] },
    { op: 'add_table', name: 'e', x: 0, y: 400, columns: [{ name: 'e_id', type: 'INT', pk: true }] },
    { op: 'add_relation', parent: 'a', child: 'b' }, { op: 'add_relation', parent: 'c', child: 'e' },
  ] });
  check = JSON.parse((await tool(handler, 'view_erd', { erd_id: crossing })).text);
  expect(check.issues.find((x) => x.kind === 'lines_cross')?.count).toBeGreaterThan(0);
  // focus on one table; an unknown name is an error the AI can read
  r = await call(handler, 'tools/call', { name: 'view_erd', arguments: { erd_id: id, focus: ['orders'] } });
  expect(r.result.content[0].type).toBe('image');
  expect((await tool(handler, 'view_erd', { erd_id: id, focus: ['없는표'] })).text).toContain('찾지 못했어요');
});

test('without a picture renderer view_erd still answers in words', async () => {
  const { handler } = fakeServer();
  const id = (await tool(handler, 'create_erd', { name: '글만', sql: SQL })).data.erd_id;
  const r = await call(handler, 'tools/call', { name: 'view_erd', arguments: { erd_id: id } });
  expect(r.result.content.map((c) => c.type)).toEqual(['text']);
  expect(JSON.parse(r.result.content[0].text)).toMatchObject({ ok: true, image_error: '이 서버에서는 그림을 만들 수 없어요.' });
});

test('group ERDs are made in the group space', async () => {
  const { handler, docs } = fakeServer();
  const made = await tool(handler, 'create_erd', { name: '조 과제', where: 'group' });
  expect(docs.has(`teams/${teamKey('2조')}/diagrams/${made.data.erd_id}`)).toBe(true);
  const list = await tool(handler, 'list_erds', {});
  expect(list.data.group_erds[0].name).toBe('조 과제');
});

test('an ERD written by the AI opens in the editor with its tables and relation', async ({ page }) => {
  const { handler, docs } = fakeServer();
  const made = await tool(handler, 'create_erd', { name: 'AI가 만든 ERD', sql: SQL });
  await tool(handler, 'edit_erd', { erd_id: made.data.erd_id, operations: [{ op: 'comments_to_logical' }] });
  await tool(handler, 'add_comment', { erd_id: made.data.erd_id, text: 'AI가 남긴 의견', table: 'member' });
  await page.routeWebSocket('**/*.supabase.co/**', () => {});
  await page.route('**/*.supabase.co/**', async (route) => {
    const fn = route.request().url().split('/').pop();
    const a = route.request().postDataJSON() || {};
    let result = null;
    if (fn === 'login' || fn === 'class_info') result = { token: 't1', room: 'r1', class: '테스트', nick: '홍길동', locked: false, group: 2, groups: 4, account: 'acc-1' };
    else if (fn === 'doc_get') result = docs.get(a.p_path) ?? null;
    else if (fn === 'doc_set') docs.set(a.p_path, a.p_data);
    else if (fn === 'doc_list') result = [...docs].filter(([k]) => k.slice(0, k.lastIndexOf('/')) === a.p_parent).map(([path, data]) => ({ path, data }));
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(result) });
  });
  await page.goto('/');
  await page.fill('#jName', '홍길동'); await page.fill('#jPin', '1234'); await page.click('#joinForm button');
  await expect(page.locator('#hMine .home-card')).toContainText('AI가 만든 ERD');
  await page.click('#hMine .home-card');
  await expect(page.locator('.erd-table')).toHaveCount(2);
  await expect(page.locator('.erd-table').first()).toContainText('회원 번호');
  await expect(page.locator('#rels path, #rels g').first()).toBeAttached();
  await expect(page.locator('#savedState')).not.toContainText('불러오는 중');
  // what the AI saved beside the ERD shows in the editor's panels
  await page.click('[data-panel=snapshots]');
  await expect(page.locator('#panelBody')).toContainText('AI 수정: comments_to_logical 전');
  await page.click('[data-panel=history]');
  await expect(page.locator('#panelBody')).toContainText('AI 수정: comments_to_logical');
  await expect(page.locator('#panelBody')).toContainText('홍길동 · AI');
  await page.click('[data-panel=comments]');
  await expect(page.locator('#panelBody')).toContainText('AI가 남긴 의견');
});

test('untangle swaps tables to cut crossings, and foreign keys follow their parent key', async () => {
  const { handler } = fakeServer();
  const id = (await tool(handler, 'create_erd', { name: '맞추기', sql: SQL })).data.erd_id;
  // a role name (two keys to one table) stays out unless asked for
  const set = await tool(handler, 'edit_erd', { erd_id: id, operations: [
    { op: 'update_column', table: 'member', column: 'member_id', logical: '회원 번호' },
    { op: 'update_column', table: 'orders', column: 'member_id', logical: '주문자' },
    { op: 'add_relation', parent: 'member', child: 'orders', columns: ['referrer_id'] },
    { op: 'update_column', table: 'orders', column: 'referrer_id', logical: '추천인' },
    { op: 'untangle' },
  ] });
  expect(set.error).toBe(false);
  expect(set.text).toMatch(/교차/);
  const pre = await tool(handler, 'sync_foreign_keys', { erd_id: id });
  expect(pre.data.apply).toBe(false);
  expect(pre.data.would_change).toEqual([{ column: 'orders.member_id', field: 'logical', from: '주문자', to: '회원 번호', parent: 'member.member_id' }]);
  expect(pre.data.not_chosen.map((x) => x.column)).toContain('orders.referrer_id');
  const done = await tool(handler, 'sync_foreign_keys', { erd_id: id, apply: true });
  expect(done.data.changed).toBe(1);
  let erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  const col = (t, c) => erd.tables.find((x) => x.name === t).columns.find((x) => x.name === c);
  expect(col('orders', 'member_id').logical).toBe('회원 번호');
  expect(col('orders', 'referrer_id').logical).toBe('추천인');
  // renaming the parent key carries over to the child with the same name, not to the role name
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'update_column', table: 'member', column: 'member_id', logical: '회원 ID' }] });
  erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(col('orders', 'member_id').logical).toBe('회원 ID');
  expect(col('orders', 'referrer_id').logical).toBe('추천인');
  // a parent type change reaches every key column
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'update_column', table: 'member', column: 'member_id', type: 'INT' }] });
  erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect([col('orders', 'member_id').type, col('orders', 'referrer_id').type]).toEqual(['INT', 'INT']);
});

test('versions are compared with an ALTER script, and one table or column comes back on its own', async () => {
  const { handler } = fakeServer();
  const id = (await tool(handler, 'create_erd', { name: '비교', sql: SQL })).data.erd_id;
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'set_dialect', dialect: 'oracle' }] });
  await tool(handler, 'save_snapshot', { erd_id: id, name: '1차 제출' });
  // a preview changes nothing
  const ops = [
    { op: 'update_column', table: 'member', column: 'name', type: 'VARCHAR(100)' },
    { op: 'add_column', table: 'member', name: 'phone', type: 'VARCHAR(20)' },
    { op: 'remove_table', table: 'orders' },
  ];
  const dry = await tool(handler, 'edit_erd', { erd_id: id, operations: ops, dry_run: true });
  expect(dry.data.dry_run).toBe(true);
  expect(dry.data.would_change.summary).toMatchObject({ '삭제된 테이블': 1, '추가된 컬럼': 1, '수정된 컬럼': 1, '삭제된 관계': 1 });
  expect((await tool(handler, 'get_erd', { erd_id: id })).data.tables).toHaveLength(2);
  await tool(handler, 'edit_erd', { erd_id: id, operations: ops });
  const cmp = await tool(handler, 'compare_versions', { erd_id: id, from: (await tool(handler, 'list_snapshots', { erd_id: id })).data.snapshots.find((x) => x.name === '1차 제출').snapshot_id });
  expect(cmp.data.summary).toMatchObject({ '삭제된 테이블': 1, '추가된 컬럼': 1, '수정된 컬럼': 1 });
  const member = cmp.data.tables.find((t) => t.table === 'member');
  expect(member.columns).toContainEqual({ column: 'name', change: '수정', details: ['타입 VARCHAR(50) → VARCHAR(100)'] });
  for (const s of ['DROP TABLE orders CASCADE CONSTRAINTS;', 'ALTER TABLE member MODIFY (name VARCHAR2(100));', 'ALTER TABLE member ADD (phone VARCHAR2(20));']) {
    expect(cmp.data.alter_sql).toContain(s);
  }
  // by default: the latest snapshot (the AI's own, taken just before the edit) against now
  expect((await tool(handler, 'compare_versions', { erd_id: id, dialect: 'mysql' })).data.alter_sql).toContain('ALTER TABLE `member` MODIFY COLUMN `name` VARCHAR(100)');
  const snaps = (await tool(handler, 'list_snapshots', { erd_id: id })).data.snapshots;
  const first = snaps.find((x) => x.name === '1차 제출').snapshot_id;
  // the dropped table, checked first, then back with its key to member
  const look = await tool(handler, 'restore_snapshot', { erd_id: id, snapshot_id: first, tables: ['orders'], dry_run: true });
  expect(look.data.would_do).toEqual(['테이블 orders을(를) 이전 버전대로 다시 만들어요.']);
  expect(look.data.also_changes).toEqual(['관계 member → orders를 다시 만들어요.']);
  await tool(handler, 'restore_snapshot', { erd_id: id, snapshot_id: first, tables: ['orders'], columns: [{ table: 'member', column: 'name' }] });
  const erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(erd.tables.map((t) => t.name)).toEqual(['member', 'orders']);
  expect(erd.relations).toHaveLength(1);
  const m = erd.tables.find((t) => t.name === 'member');
  expect(m.columns.map((c) => `${c.name} ${c.type}`)).toEqual(['member_id BIGINT', 'name VARCHAR(50)', 'phone VARCHAR(20)']);
});

test('study tools: design review, requirements, test data, SQL lessons and documents', async () => {
  const { handler } = fakeServer();
  const id = (await tool(handler, 'create_erd', { name: '학습', sql: `${SQL}
CREATE TABLE coupon (coupon_id BIGINT PRIMARY KEY, code VARCHAR(20));
ALTER TABLE orders ADD COLUMN member_name VARCHAR(50);` })).data.erd_id;
  const ed = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'add_column', table: 'orders', name: 'coupon_id', type: 'BIGINT' }, { op: 'add_column', table: 'member', name: 'password', type: 'VARCHAR(20)' }] });
  expect(ed.error).toBe(false);
  const rv = (await tool(handler, 'review_erd', { erd_id: id })).data;
  const cats = rv.design.map((x) => x.category);
  for (const c of ['누락된 관계', '개인정보']) expect(cats).toContain(c);
  expect(rv.design.find((x) => x.category === '누락된 관계')).toMatchObject({ table: 'orders', column: 'coupon_id' });
  expect(rv.design.every((x) => x.why && x.confirm)).toBe(true);

  const req = (await tool(handler, 'check_requirements', { erd_id: id, text: '1. 회원은 이름을 등록한다.\n2. 회원은 주문을 한다.\n3. 리뷰를 작성할 수 있다.' })).data;
  expect(req).toMatchObject({ total: 3, done: 2, missing: 1, requirements_saved: true });
  expect(req.items[2]).toMatchObject({ result: '미반영', not_found: ['리뷰'] });
  // saved with the ERD: the next call reads it back
  expect((await tool(handler, 'check_requirements', { erd_id: id })).data.total).toBe(3);

  const dm = (await tool(handler, 'generate_dummy_data', { erd_id: id, tables: { orders: 4 }, dialect: 'oracle' })).data;
  expect(dm.order).toEqual(['member', 'orders']);
  expect(dm.rows).toEqual({ member: 10, orders: 4 });
  expect(dm.sql).toContain('INSERT INTO member (member_id, name, password) VALUES (1,');
  expect(dm.sql.match(/INSERT INTO orders/g)).toHaveLength(4);
  expect(dm.sql).toContain('COMMIT;');

  const join = (await tool(handler, 'learn_sql', { erd_id: id, kind: 'join', tables: ['member', 'orders'], join: 'left', dialect: 'postgresql' })).data;
  expect(join.sql).toContain('LEFT JOIN orders o\n    ON o.member_id = m.member_id');
  expect(join.explain.at(-1)).toContain('LEFT JOIN은 member의 행을 모두 남겨요');
  const crud = (await tool(handler, 'learn_sql', { erd_id: id, kind: 'crud', tables: ['member'], dialect: 'oracle' })).data;
  expect(crud.sql).toContain('DELETE FROM member WHERE member_id = :member_id;');
  expect(crud.explain.join(' ')).toContain('orders의 행이 이 행을 가리키고 있으면 지울 수 없어요');
  const rel = (await tool(handler, 'learn_sql', { erd_id: id, kind: 'relation', tables: ['member', 'orders'] })).data;
  expect(rel.relations[0].explain[0]).toBe('member 하나에 orders는 없거나 여러 개 있을 수 있어요.');
  const err = (await tool(handler, 'learn_sql', { erd_id: id, kind: 'error', error: 'ORA-02292: integrity constraint violated - child record found (orders)' })).data;
  expect(err).toMatchObject({ kind: '자식 행 있음 (외래키)', related: ['orders'] });

  const md = (await tool(handler, 'generate_dictionary', { erd_id: id, parts: ['columns', 'constraints'] })).data;
  expect(md.document).toContain('## 컬럼 정의서');
  expect(md.document).toContain('| orders | 2 | member_id | member_id | BIGINT |  | member.member_id | Y |');
  expect(md.document).toContain('| orders | FK_orders_member_id | FOREIGN KEY | member_id | REFERENCES member (member_id) |');
  const csv = (await tool(handler, 'generate_dictionary', { erd_id: id, format: 'csv', parts: ['dictionary'] })).data;
  expect(csv.files[0].name).toBe('데이터 사전.csv');
  expect(csv.files[0].csv.split('\r\n')[0]).toBe('용어 (논리명),물리명,데이터 타입,쓰는 테이블,설명,확인');
});

test('groups: the AI makes, changes, arranges and removes table groups', async () => {
  const { handler } = fakeServer();
  const id = (await tool(handler, 'create_erd', { name: '그룹', sql: SQL })).data.erd_id;
  const made = await tool(handler, 'edit_erd', { erd_id: id, operations: [
    { op: 'add_table', name: 'product', columns: [{ name: 'product_id', type: 'BIGINT', pk: true }], x: 1400, y: 900 },
    { op: 'create_group', name: '회원', tables: ['member', 'orders'], color: 'blue' },
    { op: 'create_group', name: '상품', tables: ['product'] },
  ] });
  expect(made.error).toBe(false);
  let erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(erd.groups.map((g) => [g.name, g.color, g.tables.sort()])).toEqual([['상품', 'default', ['product']], ['회원', 'blue', ['member', 'orders']]]);
  // a duplicate name, an unknown colour or an unknown group fails, and nothing is saved
  for (const op of [{ op: 'create_group', name: '회원', tables: ['member'] }, { op: 'create_group', name: 'x', tables: ['member'], color: '빨강' }, { op: 'remove_group', group: '없음' }]) {
    const bad = await tool(handler, 'edit_erd', { erd_id: id, operations: [op] });
    expect(bad.error).toBe(true);
  }
  // moving a group carries its tables; a locked group does not move
  const before = erd.tables.find((t) => t.name === 'member').x;
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'update_group', group: '회원', dx: 100, name: '회원 영역' }] });
  erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(erd.tables.find((t) => t.name === 'member').x).toBe(before + 100);
  expect(erd.groups.find((g) => g.name === '회원 영역').tables.sort()).toEqual(['member', 'orders']);
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'update_group', group: '상품', locked: true }] });
  const locked = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'update_group', group: '상품', dx: 50 }] });
  expect(locked.error).toBe(true);
  expect(locked.text).toContain('잠겨');
  // arranging packs the unlocked group and keeps its members inside the box
  const arr = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'arrange_groups' }] });
  expect(arr.text).toContain('잠긴 그룹 1개는 그대로');
  erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  const g = erd.groups.find((x) => x.name === '회원 영역');
  for (const name of ['member', 'orders']) {
    const t = erd.tables.find((x) => x.name === name);
    expect(t.x >= g.x && t.y >= g.y && t.x < g.x + g.width && t.y < g.y + g.height).toBe(true);
  }
  expect(erd.tables.find((t) => t.name === 'product').x).toBe(1400);
  // removing a group keeps its tables
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'remove_group', group: 2 }] });
  erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(erd.groups.map((x) => x.name)).toEqual(['상품']);
  expect(erd.tables).toHaveLength(3);
});

test('owner and position lock: the AI names an owner and does not move locked tables', async () => {
  const { handler } = fakeServer();
  const id = (await tool(handler, 'create_erd', { name: '잠금', sql: SQL })).data.erd_id;
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'update_table', table: 'member', owner: '김담당', locked: true }] });
  let erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  const member = erd.tables.find((t) => t.name === 'member');
  expect(member).toMatchObject({ owner: '김담당', locked: true });
  const moved = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'move_table', table: 'member', dx: 100 }] });
  expect(moved.error).toBe(true);
  expect(moved.text).toContain('잠겨');
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'arrange' }, { op: 'untangle' }] });
  erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(erd.tables.find((t) => t.name === 'member')).toMatchObject({ x: member.x, y: member.y });
  // a table in a locked group keeps its place too; unlocking and clearing the owner work
  await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'update_table', table: 'member', owner: '', locked: false }, { op: 'create_group', name: '주문', tables: ['orders'], locked: true }] });
  const inGroup = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'move_table', table: 'orders', dx: 10 }] });
  expect(inGroup.text).toContain('잠긴 그룹 안');
  erd = (await tool(handler, 'get_erd', { erd_id: id })).data;
  expect(erd.tables.find((t) => t.name === 'member').owner).toBeUndefined();
  expect(erd.tables.find((t) => t.name === 'member').locked).toBeUndefined();
});

test('AI safety: read-only and expired addresses, version conflicts, and rollback when a save fails', async () => {
  const { handler, docs, state } = fakeServer();
  const id = (await tool(handler, 'create_erd', { name: '안전', sql: SQL })).data.erd_id;
  expect(state.tools).toContain('create_erd');

  // a read-only address reads but never writes
  state.readOnly = true;
  const list = (await tool(handler, 'list_erds', {})).data;
  expect(list.connection).toMatchObject({ read_only: true });
  expect((await tool(handler, 'get_erd', { erd_id: id })).error).toBe(false);
  const ro = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'add_memo', text: 'x' }] });
  expect(ro.error).toBe(true);
  expect(ro.text).toContain('읽기 전용');
  state.readOnly = false;

  // based_on_version: a change by someone else since get_erd stops the edit
  const v1 = (await tool(handler, 'get_erd', { erd_id: id })).data.version;
  expect(v1).toMatch(/^v[0-9a-f]{8}$/);
  const ok = await tool(handler, 'edit_erd', { erd_id: id, based_on_version: v1, operations: [{ op: 'add_memo', text: '첫 메모' }] });
  expect(ok.error).toBe(false);
  const v2 = ok.data.saved.version;
  expect(v2).not.toBe(v1);
  expect((await tool(handler, 'get_erd', { erd_id: id })).data.version).toBe(v2);
  // a student edits the member table in the editor meanwhile
  const base = [...docs.keys()].find((k) => k.endsWith(`/diagrams/${id}`));
  const [tkey, tdoc] = [...docs].find(([k, v]) => k.startsWith(base + '/items/tb') && JSON.parse(v.s).physical === 'member');
  docs.set(tkey, { ...tdoc, s: JSON.stringify({ ...JSON.parse(tdoc.s), comment: '학생이 고침' }), rev: 'student:1', by: '김학생', at: Date.now() });
  const stale = await tool(handler, 'edit_erd', { erd_id: id, based_on_version: v2, operations: [{ op: 'add_memo', text: '늦은 메모' }] });
  expect(stale.error).toBe(true);
  expect(stale.text).toContain('김학생');
  expect((await tool(handler, 'get_erd', { erd_id: id })).data.memos.map((m) => m.text)).toEqual(['첫 메모']);

  // rollback: the second item write fails, so the first goes back and nothing is half saved
  const before = new Map([...docs].filter(([k]) => k.startsWith(base + '/items/')));
  const snapCount = (await tool(handler, 'list_snapshots', { erd_id: id })).data.snapshots.length;
  let n = 0;
  state.failSet = (p) => p.startsWith(base + '/items/') && ++n === 2;
  const bad = await tool(handler, 'edit_erd', { erd_id: id, operations: [
    { op: 'update_table', table: 'member', logical: '회원2' }, { op: 'update_table', table: 'orders', logical: '주문2' }, { op: 'add_memo', text: '실패할 메모' },
  ] });
  state.failSet = null;
  expect(bad.error).toBe(true);
  expect(bad.text).toContain('원래대로 되돌렸어요');
  const after = new Map([...docs].filter(([k]) => k.startsWith(base + '/items/')));
  expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
  for (const [k, v] of before) expect(after.get(k).s).toBe(v.s);
  // and no "before" snapshot is left behind for a change that did not happen
  expect((await tool(handler, 'list_snapshots', { erd_id: id })).data.snapshots).toHaveLength(snapCount);

  // a student saves the same table between the check and the write: the server refuses the write
  // and the AI's other items go back too
  state.saved = (a) => (a.p_path === tkey && a.p_prev ? { ...docs.get(tkey), rev: 'student:2', by: '박학생' } : null);
  const late = await tool(handler, 'edit_erd', { erd_id: id, operations: [
    { op: 'add_memo', text: '늦은 메모' }, { op: 'update_table', table: 'member', logical: '회원3' },
  ] });
  state.saved = null;
  expect(late.error).toBe(true);
  expect(late.text).toContain('박학생');
  for (const [k, v] of before) expect(docs.get(k).s).toBe(v.s);
  expect([...docs.keys()].filter((k) => k.startsWith(base + '/items/')).sort()).toEqual([...before.keys()].sort());

  // the same for a delete: the table a student has just saved stays, and so does everything else
  const revs = [];
  state.saved = (a) => {
    if (a.p_path !== tkey || a.p_data) return null;
    revs.push(a.p_prev);
    return { ...docs.get(tkey), rev: 'student:3', by: '최학생' };
  };
  const lateDel = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'add_memo', text: '늦은 메모' }, { op: 'remove_table', table: 'member' }] });
  state.saved = null;
  expect(lateDel.error).toBe(true);
  expect(lateDel.text).toContain('최학생');
  expect(revs).toEqual([docs.get(tkey).rev]);
  for (const [k, v] of before) expect(docs.get(k).s).toBe(v.s);
  expect([...docs.keys()].filter((k) => k.startsWith(base + '/items/')).sort()).toEqual([...before.keys()].sort());

  // while a failed save is put back, an item a student has saved on top of the AI's stays theirs
  const okey = [...before.keys()].find((k) => k !== tkey && JSON.parse(before.get(k).s).physical === 'orders');
  state.failSet = (p) => p === base; // the last write of a save
  state.saved = (a) => (a.p_path === okey && a.p_prev !== before.get(okey).rev ? { ...docs.get(okey), by: '정학생' } : null);
  const mixed = await tool(handler, 'edit_erd', { erd_id: id, operations: [{ op: 'update_table', table: 'member', logical: '회원4' }, { op: 'update_table', table: 'orders', logical: '주문4' }] });
  state.failSet = state.saved = null;
  expect(mixed.error).toBe(true);
  expect(mixed.text).toContain('2개 중 1개는 그 사이 다른 사람이 고쳐서');
  expect(docs.get(tkey).s).toBe(before.get(tkey).s);
  expect(JSON.parse(docs.get(okey).s).logical).toBe('주문4');

  // an expired address is refused with a clear message, and the key is never echoed
  state.expired = true;
  const ex = await tool(handler, 'list_erds', {});
  expect(ex.error).toBe(true);
  expect(ex.text).toContain('기간이 끝났어요');
  expect(ex.text).not.toContain(KEY);
});
