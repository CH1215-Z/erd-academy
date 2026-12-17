import { test, expect } from '@playwright/test';
import { createHandler } from '../src/api/mcp.js';
import { teamKey } from '../src/api/erd-api.js';

// The MCP server against an in-memory stand-in for the class server; fake key and names only.
const KEY = 'erd_' + 'ab'.repeat(24);
function fakeServer() {
  const docs = new Map();
  const broadcasts = [];
  const fetchImpl = async (url, init) => {
    const fn = url.split('/').pop();
    const a = init.body ? JSON.parse(init.body) : {};
    let result = null, status = 200;
    if (url.endsWith('/realtime/v1/api/broadcast')) { broadcasts.push(...a.messages); return new Response('{}'); }
    switch (fn) {
      case 'ai_session':
        if (a.p_key !== KEY) { status = 400; result = { message: 'bad_key' }; break; }
        result = { token: 't1', nick: '홍길동', group: 2, account: 'acc-1', class: '테스트', locked: false, room: 'r1' }; break;
      case 'doc_get': result = docs.get(a.p_path) ?? null; break;
      case 'doc_set': docs.set(a.p_path, a.p_data); break;
      case 'doc_delete': docs.delete(a.p_path); break;
      case 'doc_list': result = [...docs].filter(([k]) => k.slice(0, k.lastIndexOf('/')) === a.p_parent).map(([path, data]) => ({ path, data })); break;
    }
    return new Response(JSON.stringify(result), { status });
  };
  return { docs, broadcasts, handler: createHandler({ url: 'https://x.supabase.co', anonKey: 'pk', fetchImpl }) };
}
let n = 0;
async function call(h, method, params, key = KEY) {
  const r = await h(new Request(`https://x.supabase.co/functions/v1/erd-mcp/${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }) }));
  return r.json();
}
const tool = async (h, name, args, key) => {
  const r = await call(h, 'tools/call', { name, arguments: args }, key);
  const t = r.result.content[0].text;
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
  expect(list.result.tools.map((t) => t.name)).toEqual(['list_erds', 'get_erd', 'export_sql', 'create_erd', 'import_sql', 'edit_erd']);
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
  expect(broadcasts.some((m) => m.topic === 'erd-r1' && m.payload.path === base)).toBe(true);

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
});
