// What an AI assistant can do with a student's ERDs, through the same server functions the
// site uses. Runs in the erd-mcp edge function (bundled by scripts/build-mcp.mjs) and in tests.
// The diagram format is the editor's: one stored item per table / relation / memo (model.js).
import { importSql, exportSql } from '../sql.js';
import { cleanConstraints, attachImported, importedFkName, newCheck, newUnique, newIndex, constraintNames } from '../constraints.js';
import { itemsOf, setItem, parseKey } from '../model.js';
import { TABLE_COLORS, hexOf, ownInk } from '../colors.js';
import { layout } from './erd-view.js';
import { untangle } from '../untangle.js';
import { groupBoxesOf, membersOf, boxAround, packGroups, GROUP_COLORS, inBox } from '../groups.js';
import { followKeyName } from '../fkSync.js';

export const teamKey = (name) => 't' + Array.from(new TextEncoder().encode(name.trim().toLowerCase()))
  .map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 120);
export const uid = (p) => p + Math.random().toString(36).slice(2, 9);
const DIALECTS = ['mysql', 'postgresql', 'oracle', 'mssql', 'sqlite'];
const CARDS = ['z-n', 'oz-n', 'z-1', 'o-n', 'o-1', 'n', '1'];
// a colour by its key (blue), Korean name (파랑) or code (#FF6B35)
const CODE = '중 하나이거나 #FF6B35 같은 색깔 코드예요.';
const codeOf = (v) => (String(v ?? '').trim()[0] === '#' ? hexOf(v) : null);
const colorKey = (v) => {
  const k = String(v ?? '').trim().toLowerCase();
  const hit = TABLE_COLORS.find(([key, label]) => key === k || label === k);
  return hit ? hit[0] : codeOf(v) || fail(`color는 ${TABLE_COLORS.map(([key, label]) => `${key}(${label})`).join(', ')} ${CODE}`);
};
// the text colour of a table or memo: a code, or auto (follows the background)
const setInk = (x, v) => {
  if (['auto', '자동'].includes(String(v).trim().toLowerCase())) delete x.ink;
  else x.ink = codeOf(v) || fail('text_color는 #222222 같은 색깔 코드이거나 auto(바탕에 맞춰 자동)예요.');
};
const inkView = (x) => (ownInk(x) ? { text_color: ownInk(x) } : {});
// memo colours, as in the editor's memo palette
const MEMO_COLORS = [['yellow', '노랑'], ['pink', '분홍'], ['blue', '파랑'], ['green', '초록'], ['gray', '회색']];
const memoColor = (v) => {
  const k = String(v ?? '').trim().toLowerCase();
  const hit = MEMO_COLORS.find(([key, label]) => key === k || label === k);
  return hit ? hit[0] : codeOf(v) || fail(`메모 color는 ${MEMO_COLORS.map(([key, label]) => `${key}(${label})`).join(', ')} ${CODE}`);
};
// a memo by its number in get_erd (1, 2, …) or by part of its text
const needMemo = (d, ref) => {
  if (ref == null || ref === '') fail('memo에는 get_erd의 메모 번호나 메모 내용 일부가 필요해요.');
  if (typeof ref === 'number' || /^\d+$/.test(String(ref).trim())) {
    return d.memos[Number(ref) - 1] || fail(`${ref}번 메모가 없어요. 메모는 ${d.memos.length}개예요.`);
  }
  const q = String(ref).trim();
  const exact = d.memos.filter((m) => (m.text || '').trim() === q);
  if (exact.length === 1) return exact[0];
  const part = d.memos.filter((m) => (m.text || '').includes(q));
  if (part.length === 1) return part[0];
  return fail(part.length ? `"${q}"이(가) 들어간 메모가 ${part.length}개예요. 번호로 골라 주세요.` : `"${q}"이(가) 들어간 메모가 없어요.`);
};
const num = (v, what) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : fail(`${what}는 숫자여야 해요.`));

export class ApiError extends Error {}
export const READ_ONLY = '이 연결 주소는 읽기 전용이라 ERD를 바꿀 수 없어요. 고치려면 학생이 ERD 아카데미 홈의 "AI 연결"에서 "고치기 가능" 주소를 새로 만들어야 해요.';
export const EXPIRED = 'key_expired';
export const fail = (m) => { throw new ApiError(m); };

// ---------------------------------------------------------------- server access
export function connect({ url, anonKey, fetchImpl = fetch, renderPng = null }) {
  const rpc = async (fn, args) => {
    const r = await fetchImpl(`${url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    const text = await r.text();
    const body = text ? JSON.parse(text) : null;
    if (!r.ok) {
      const m = String(body?.message || r.status);
      fail(m.includes('bad_key') ? 'bad_key' : m.includes('ai_read_only') ? READ_ONLY : m.includes('locked') ? '수업이 잠겨 있어 지금은 바꿀 수 없어요.' : m.includes('not_creator') ? '이 ERD를 지울 권한이 없어요.' : m.includes('role_denied') ? '내 역할로는 이 ERD를 바꿀 수 없어요. 조장·조원은 내 ERD와 자기 조 ERD를 고치고 지우며(다른 조는 보기와 댓글만), 검토자는 모든 조에 댓글만, 방문자는 보기만 할 수 있어요. 새로 들어온 학생은 조장이 수락하기 전까지 내 ERD만 고칠 수 있어요.' : m.includes('not_owner') ? '이 ERD를 바꿀 권한이 없어요.' : m.includes('too_large') ? '내용이 너무 커서 저장할 수 없어요.' : `서버 오류: ${m}`);
    }
    return body;
  };
  // open editors hear about the change and fetch it themselves, on the channel of the change's
  // team (a group or My ERD), whose name the server gives only to those who may read the team
  const announce = async (s, paths) => {
    try {
      const rooms = s.rooms || (s.rooms = new Map());
      const messages = [];
      for (const path of paths) {
        const k = (/^teams\/(t[0-9a-f]{2,120})(?:\/|$)/.exec(path) || [])[1];
        if (!k) continue;
        if (!rooms.has(k)) rooms.set(k, await rpc('team_room', { p_token: s.token, p_team: k }).catch(() => null));
        const room = rooms.get(k);
        if (room) messages.push({ topic: `erd-${room}`, event: 'doc', payload: { path, fetch: true } });
      }
      if (!messages.length) return;
      await fetchImpl(`${url}/realtime/v1/api/broadcast`, {
        method: 'POST',
        headers: { apikey: anonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages }),
      });
    } catch { /* editors catch up on their next refresh */ }
  };
  return { rpc, announce, renderPng };
}

// tool: the tool being called, for the student's log of what the AI did
export async function session(server, key, tool = null) {
  if (!/^erd_[0-9a-f]{48}$/.test(key || '')) fail('bad_key');
  const s = await server.rpc('ai_session', { p_key: key, ...(tool ? { p_tool: tool } : {}) });
  if (s?.error === 'key_expired') fail(EXPIRED);
  return { ...s, mine: '@' + s.account, groupName: `${s.group}조` };
}

// a short fingerprint of everything stored for an ERD; it changes with any edit by anyone
export function versionOf(raw) {
  let h = 0x811c9dc5;
  for (const k of [...raw.keys()].sort()) {
    const x = raw.get(k);
    const str = `${k}=${x?.rev ?? x?.s ?? ''};`;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  }
  return 'v' + h.toString(16).padStart(8, '0');
}
const rawOf = (rows) => new Map((rows || []).filter((r) => typeof r.data?.s === 'string').map((r) => [r.path.slice(r.path.lastIndexOf('/') + 1), r.data]));

// ---------------------------------------------------------------- reading and writing one ERD
export const blank = () => ({ name: '', description: '', tables: [], relations: [], memos: [], domains: [], shapes: [], links: [], msgs: [], settings: { dialect: 'mysql' } });

async function listIn(server, s, team) {
  const rows = await server.rpc('doc_list', { p_token: s.token, p_parent: `teams/${teamKey(team)}/diagrams`, p_order: 'updatedAt', p_desc: true, p_limit: 200 });
  return (rows || []).map((r) => ({ id: r.path.slice(r.path.lastIndexOf('/') + 1), ...r.data }));
}

export async function listErds(server, s) {
  const [mine, grp] = await Promise.all([listIn(server, s, s.mine), listIn(server, s, s.groupName)]);
  const mineMade = (d) => (d.createdById ? d.createdById === String(s.account) : !!d.createdBy && d.createdBy.toLowerCase() === String(s.nick || '').toLowerCase());
  const row = (where) => (d) => ({ erd_id: d.id, name: d.name || '이름 없는 ERD', where, created_by: d.createdBy || '', ...(where === 'group' ? { made_by_me: mineMade(d) } : {}), tables: d.tables ?? 0, updated_by: d.updatedBy || d.createdBy || '', updated_at: d.updatedAt ? new Date(d.updatedAt).toISOString() : null });
  const ROLE = { leader: '조장', member: '조원', reviewer: '검토자', visitor: '방문자' };
  const role = ROLE[s.role] || '조원';
  const can = s.role === 'reviewer' ? 'ERD를 만들거나 고칠 수 없고 댓글만 달 수 있습니다' : s.role === 'visitor' ? '보기만 됩니다' : '내 ERD와 우리 조 ERD를 만들고 고치고 지울 수 있습니다';
  return { student: s.nick, group: s.groupName, role, can, class: s.class, locked: s.locked, mine: mine.map(row('mine')), group_erds: grp.map(row('group')) };
}

export async function loadErd(server, s, id) {
  if (!/^d[a-z0-9]{4,64}$/.test(id || '')) fail('erd_id가 올바르지 않아요. list_erds로 확인하세요.');
  for (const [team, where] of [[s.mine, 'mine'], [s.groupName, 'group']]) {
    const base = `teams/${teamKey(team)}/diagrams/${id}`;
    const parent = await server.rpc('doc_get', { p_token: s.token, p_path: base });
    if (!parent) continue;
    const rows = await server.rpc('doc_list', { p_token: s.token, p_parent: `${base}/items`, p_limit: 2000 });
    const d = blank();
    // an ERD saved by the earliest version keeps everything in one field
    if (typeof parent.data === 'string' && parent.v !== 2) { try { Object.assign(d, JSON.parse(parent.data)); } catch { /* unreadable */ } }
    const order = new Map();
    (rows || []).filter((r) => typeof r.data?.s === 'string')
      .sort((a, b) => (a.data.o ?? 0) - (b.data.o ?? 0))
      .forEach((r) => {
        const key = r.path.slice(r.path.lastIndexOf('/') + 1);
        order.set(key, r.data.o);
        try { setItem(d, key, JSON.parse(r.data.s)); } catch { /* skip a broken item */ }
      });
    if (!d.name) d.name = parent.name || '';
    const raw = rawOf(rows);
    return { d, parent, base, where, team, before: itemsOf(d), order, raw, version: versionOf(raw) };
  }
  fail('그 ERD를 찾지 못했어요. 내 ERD나 우리 조 ERD만 열 수 있어요.');
}

export class Conflict extends ApiError {}
// the version of a stored item, worked out like _item_rev in the database (old items have no rev)
const revOf = (x) => x.rev || `${x.c ?? 'undefined'}:${x.at ?? 'undefined'}`;
const itemLabel = (key, data) => {
  try { const o = JSON.parse(data?.s || 'null'); const n = o && (o.physical || o.logical || o.name || o.text); if (n) return `${key.split('~')[0] === 'tb' ? '테이블' : key.split('~')[0] === 'rl' ? '관계' : '항목'} ${String(n).slice(0, 24)}`; } catch { /* unreadable */ }
  return key;
};

// Writes the change item by item. Before writing it checks that nobody else changed the same
// items since the ERD was read (then nothing is written: Conflict). If a write fails half way,
// everything already written goes back to how it was, so the ERD is never left half changed.
export async function saveErd(server, s, e) {
  if (s.locked) fail('수업이 잠겨 있어 지금은 바꿀 수 없어요.');
  if (s.read_only) fail(READ_ONLY);
  const after = itemsOf(e.d);
  const now = Date.now();
  const writes = [], gone = [];
  let n = 0;
  for (const [key, L] of after) {
    if (e.before.get(key) === L) continue;
    writes.push([key, { s: L, rev: `ai:${now}:${++n}`, prev: e.raw?.get(key)?.rev || '', clock: now, k: key.split('~')[0], by: `${s.nick} · AI`, at: now, c: 'ai', o: e.order.get(key) ?? now + n }]);
  }
  for (const key of e.before.keys()) if (!after.has(key)) gone.push(key);

  // the same items changed by someone else meanwhile?
  if (e.raw) {
    const rows = await server.rpc('doc_list', { p_token: s.token, p_parent: `${e.base}/items`, p_limit: 2000 });
    const now2 = rawOf(rows);
    const same = (a, b) => (a?.rev ?? a?.s ?? null) === (b?.rev ?? b?.s ?? null);
    const clash = [...writes.map(([k]) => k), ...gone].filter((k) => !same(e.raw.get(k), now2.get(k)));
    if (clash.length) {
      const who = [...new Set(clash.map((k) => now2.get(k)?.by).filter(Boolean))];
      throw new Conflict(`다른 사람이 같은 부분을 먼저 고쳤어요${who.length ? ` (${who.join(', ')})` : ''}: ${clash.slice(0, 5).map((k) => itemLabel(k, now2.get(k) || e.raw.get(k))).join(', ')}${clash.length > 5 ? ` 외 ${clash.length - 5}개` : ''}. 아무것도 저장하지 않았어요. get_erd로 다시 읽고 다시 시도하세요.`);
    }
  }

  const paths = [];
  const done = []; // the keys that went through
  // saved by someone else between the check above and this step: the database changed nothing
  const refuse = (key, now) => { if (now) throw new Conflict(`다른 사람이 같은 부분을 먼저 고쳤어요${now.by ? ` (${now.by})` : ''}: ${itemLabel(key, now)}. get_erd로 다시 읽고 다시 시도하세요`); };
  const jobs = [
    ...writes.map(([key, data]) => () => server.rpc('doc_set', { p_token: s.token, p_path: `${e.base}/items/${key}`, p_data: data, ...(e.raw && (data.prev || !e.raw.has(key)) ? { p_prev: data.prev } : {}) }).then((now) => {
      refuse(key, now);
      done.push(key); paths.push(`${e.base}/items/${key}`); })),
    ...gone.map((key) => () => server.rpc('doc_delete', { p_token: s.token, p_path: `${e.base}/items/${key}`, ...(e.raw?.has(key) ? { p_prev: revOf(e.raw.get(key)) } : {}) }).then((now) => { refuse(key, now); done.push(key); paths.push(`${e.base}/items/${key}`); })),
  ];
  let failed = null;
  const run = async () => { while (jobs.length && !failed) { const job = jobs.shift(); try { await job(); } catch (err) { failed ||= err; } } };
  await Promise.all(Array.from({ length: 6 }, run));
  const meta = { ...e.parent, name: String(e.d.name || '이름 없는 ERD').slice(0, 120), tables: e.d.tables.length, shapes: (e.d.shapes || []).length, updatedBy: `${s.nick} · AI`, updatedAt: now, client: 'ai', v: 2 };
  delete meta.data;
  if (!failed) await server.rpc('doc_set', { p_token: s.token, p_path: e.base, p_data: meta }).catch((err) => { failed = err; });
  if (failed) {
    // put back every item already written: old ones as they were, new ones away. Only what is still
    // as this save left it (p_prev '' = still deleted): a teammate's newer save stays.
    const wrote = new Map(writes);
    const undo = await Promise.allSettled(done.map((key) => {
      const old = e.raw?.get(key);
      const at = { p_token: s.token, p_path: `${e.base}/items/${key}`, p_prev: wrote.get(key)?.rev ?? '' };
      return old ? server.rpc('doc_set', { ...at, p_data: old }) : server.rpc('doc_delete', at);
    }));
    const left = undo.filter((x) => x.status === 'rejected').length;
    const kept = undo.filter((x) => x.value).length;
    if (paths.length) await server.announce(s, paths);
    fail(`저장하다가 멈췄어요 (${failed.message}). ${left ? `이미 쓴 ${done.length}개 중 ${left}개는 되돌리지 못했어요. restore_snapshot의 last_ai로 되돌리세요.` : kept ? `이미 쓴 ${done.length}개 중 ${kept}개는 그 사이 다른 사람이 고쳐서 그대로 두고 나머지는 되돌렸어요. get_erd로 확인하세요.` : done.length ? `이미 쓴 ${done.length}개는 모두 원래대로 되돌렸어요.` : '아무것도 바뀌지 않았어요.'}`);
  }
  paths.push(e.base);
  await server.announce(s, paths);
  e.before = after;
  if (e.raw) {
    for (const [key, data] of writes) e.raw.set(key, data);
    for (const key of gone) e.raw.delete(key);
    e.version = versionOf(e.raw);
  }
  return { changed: writes.length, removed: gone.length, ...(e.version ? { version: e.version } : {}) };
}

export async function createErd(server, s, name, where) {
  if (s.locked) fail('수업이 잠겨 있어 지금은 만들 수 없어요.');
  if (s.read_only) fail(READ_ONLY);
  const team = where === 'group' ? s.groupName : s.mine;
  const id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const base = `teams/${teamKey(team)}/diagrams/${id}`;
  const now = Date.now();
  const parent = { createdBy: s.nick, name: String(name || '이름 없는 ERD').slice(0, 120), tables: 0, shapes: 0, updatedBy: `${s.nick} · AI`, updatedAt: now, client: 'ai', v: 2 };
  await server.rpc('doc_set', { p_token: s.token, p_path: base, p_data: parent });
  const d = blank();
  d.name = parent.name;
  return { d, parent, base, where: where === 'group' ? 'group' : 'mine', team, before: new Map(), order: new Map(), id, raw: new Map(), version: versionOf(new Map()) };
}

// ---------------------------------------------------------------- the ERD as an AI reads it
const colView = (d, t, c) => {
  const out = { name: c.physical, logical: c.logical, type: (c.domainId && d.domains.find((x) => x.id === c.domainId)?.type) || c.type || '' };
  if (c.pk) out.pk = true;
  if (c.nn) out.not_null = true;
  if (c.uq) out.unique = true;
  if (c.ai) out.auto_increment = true;
  if (c.def) out.default = c.def;
  if (c.comment) out.comment = c.comment;
  const dm = c.domainId && d.domains.find((x) => x.id === c.domainId);
  if (dm) out.domain = dm.name;
  return out;
};
export function view(e, id) {
  const { d } = e;
  const tname = (tid) => d.tables.find((t) => t.id === tid)?.physical;
  const cname = (tid, cid) => d.tables.find((t) => t.id === tid)?.columns.find((c) => c.id === cid)?.physical;
  const N = constraintNames(d, d.settings?.dialect || 'mysql');
  const cons = (t) => ({
    ...(t.checks?.length ? { checks: t.checks.map((k) => ({ name: N.check.get(k.id), expr: k.expr })) } : {}),
    ...(t.uniques?.length ? { uniques: t.uniques.map((u) => ({ name: N.unique.get(u.id), columns: u.cols.map((cid) => cname(t.id, cid)) })) } : {}),
    ...(t.indexes?.length ? { indexes: t.indexes.map((x) => ({ name: N.index.get(x.id), ...(x.unique ? { unique: true } : {}), ...(x.expr ? { expr: x.expr } : { columns: x.cols.map((c) => cname(t.id, c.id) + (c.desc ? ' DESC' : '')) }) })) } : {}),
  });
  return {
    erd_id: id, name: d.name, where: e.where, version: e.version, dialect: d.settings?.dialect || 'mysql',
    ...(d.description ? { description: d.description } : {}), ...(d.tags?.length ? { tags: d.tags } : {}),
    tables: d.tables.map((t) => ({ name: t.physical, logical: t.logical, ...(t.comment ? { comment: t.comment } : {}), ...(t.owner ? { owner: t.owner } : {}), ...(t.locked ? { locked: true } : {}), color: t.color || 'default', ...inkView(t), x: Math.round(t.x || 0), y: Math.round(t.y || 0), columns: t.columns.map((c) => colView(d, t, c)), ...cons(t) })),
    relations: d.relations.map((r) => ({ id: r.id, name: N.fk.get(r.id), parent: tname(r.from), child: tname(r.to), identifying: !!r.identifying, cardinality: r.card || 'z-n',
      columns: r.cols.map((p) => ({ parent: cname(r.from, p.parent), child: cname(r.to, p.child) })) })),
    ...(d.domains.length ? { domains: d.domains.map((x) => ({ name: x.name, type: x.type || '', ...(x.def ? { default: x.def } : {}), ...(x.comment ? { comment: x.comment } : {}),
      used: d.tables.reduce((n, t) => n + t.columns.filter((c) => c.domainId === x.id).length, 0) })) } : {}),
    memos: d.memos.map((m, i) => ({ no: i + 1, text: m.text || '', color: m.color || 'yellow', ...inkView(m), x: Math.round(m.x || 0), y: Math.round(m.y || 0) })),
    ...(groupBoxesOf(d).length ? { groups: groupBoxesOf(d).map((g, i) => ({ no: i + 1, name: g.text, color: g.stroke || 'default', ...(g.locked ? { locked: true } : {}), x: Math.round(g.x), y: Math.round(g.y), width: Math.round(g.w), height: Math.round(g.h), tables: membersOf(d, g).map((t) => t.physical) })) } : {}),
  };
}

// ---------------------------------------------------------------- changing it
const tableByName = (d, n) => d.tables.find((t) => t.physical.toLowerCase() === String(n || '').toLowerCase())
  || d.tables.find((t) => (t.logical || '').toLowerCase() === String(n || '').toLowerCase());
export const needTable = (d, n) => tableByName(d, n) || fail(`테이블 "${n}"이(가) 없어요.`);
// a locked table, or one inside a locked group box, keeps its place
const pinned = (d, t) => !!t.locked || groupBoxesOf(d).some((g) => g.locked && inBox(t, g));
const needGroup = (d, n) => {
  const list = groupBoxesOf(d);
  const k = String(n ?? '').trim().toLowerCase();
  return list.find((g) => g.text.toLowerCase() === k) || (/^\d+$/.test(k) && list[+k - 1]) || fail(`그룹 "${n}"이(가) 없어요. get_erd의 groups를 보세요.`);
};
const groupColor = (c) => (GROUP_COLORS.includes(String(c)) ? String(c) : codeOf(c) || fail(`그룹 색은 ${GROUP_COLORS.join(', ')} ${CODE}`));
const colByName = (t, n) => t.columns.find((c) => c.physical.toLowerCase() === String(n || '').toLowerCase())
  || t.columns.find((c) => (c.logical || '').toLowerCase() === String(n || '').toLowerCase());
const needCol = (t, n) => colByName(t, n) || fail(`${t.physical}에 컬럼 "${n}"이(가) 없어요.`);
// sizes as view_erd draws them (close to the editor's)
const boxOf = (t) => layout({ tables: [t], domains: [], relations: [] })[t.id];
const tableW = (t) => boxOf(t).w;
const tableH = (t) => boxOf(t).h;
const bottomOf = (d, skip) => d.tables.filter((t) => !skip.has(t)).reduce((m, t) => Math.max(m, t.y + tableH(t)), 0);

// lay new tables on a grid under what is there, so nothing overlaps
function place(d, list) {
  if (!list.length) return;
  const startY = d.tables.length > list.length ? bottomOf(d, new Set(list)) + 80 : 40;
  const perRow = Math.max(3, Math.ceil(Math.sqrt(list.length)));
  const colW = [], rowH = [];
  list.forEach((t, i) => {
    colW[i % perRow] = Math.max(colW[i % perRow] || 0, tableW(t));
    rowH[Math.floor(i / perRow)] = Math.max(rowH[Math.floor(i / perRow)] || 0, tableH(t));
  });
  list.forEach((t, i) => {
    const c = i % perRow, r = Math.floor(i / perRow);
    t.x = 40 + colW.slice(0, c).reduce((a, b) => a + b + 60, 0);
    t.y = startY + rowH.slice(0, r).reduce((a, b) => a + b + 60, 0);
  });
}

// SQL in, the editor's own import rules: comments stay comments, a key inherited into the child's
// key makes the relation identifying, every relation starts 0..N. In merge mode a table of the same
// name is replaced in place and keeps the relations to tables the script does not mention.
export function applySql(d, sql, mode = 'merge') {
  const res = importSql(String(sql || ''));
  if (!res.tables.length) fail('CREATE TABLE 문을 찾지 못했어요.');
  if (mode === 'replace') { d.tables = []; d.relations = []; d.memos = []; }
  if (res.dialect && (mode === 'replace' || !d.tables.length)) d.settings.dialect = res.dialect;
  const created = {}, fresh = [], keptRel = [];
  for (const it of res.tables) {
    const name = it.physical;
    const old = d.tables.find((t) => t.physical.toLowerCase() === name.toLowerCase());
    const t = { id: uid('t'), logical: name, physical: name, comment: it.comment || '', color: 'default', x: 40, y: 40,
      columns: it.columns.map((c) => ({ id: uid('c'), domainId: '', ...c, logical: c.physical })) };
    attachImported(t, it);
    if (old) {
      t.x = old.x; t.y = old.y; t.color = old.color; if (old.ink) t.ink = old.ink; t.logical = old.logical !== old.physical ? old.logical : t.logical;
      for (const c of t.columns) { const oc = colByName(old, c.physical); if (oc && oc.logical && oc.logical !== oc.physical) c.logical = oc.logical; }
      // relations to tables outside the script are kept by column name
      for (const r of d.relations) if (r.from === old.id || r.to === old.id) keptRel.push({ r, old });
      d.relations = d.relations.filter((r) => r.from !== old.id && r.to !== old.id);
      d.tables = d.tables.filter((x) => x !== old);
    } else fresh.push(t);
    d.tables.push(t);
    created[name.toLowerCase()] = t;
  }
  const findT = (n) => created[n.toLowerCase()] || tableByName(d, n);
  const identFk = new Map();
  for (const fk of res.fks) {
    const parent = findT(fk.parent), child = findT(fk.child);
    if (!parent || !child) continue;
    const pcols = fk.pcols ? fk.pcols.map((n) => colByName(parent, n)) : parent.columns.filter((c) => c.pk);
    const ccols = fk.cols.map((n) => colByName(child, n));
    if (pcols.some((x) => !x) || ccols.some((x) => !x) || !pcols.length) continue;
    pcols.forEach((pc) => { pc.pk = true; });
    const identifying = parent !== child && ccols.every((c) => c.pk);
    if (identifying) identFk.set(child, [...(identFk.get(child) || []), ...ccols]);
    d.relations.push({ id: uid('r'), from: parent.id, to: child.id, card: 'z-n', identifying, ...(importedFkName(fk, res.fks) ? { name: importedFkName(fk, res.fks) } : {}), cols: pcols.map((pc, i) => ({ parent: pc.id, child: ccols[i].id })) });
  }
  for (const { r, old } of keptRel) {
    const swap = (tid) => (tid === old.id ? created[old.physical.toLowerCase()] : d.tables.find((t) => t.id === tid));
    const p = swap(r.from), c = swap(r.to);
    if (!p || !c || d.relations.some((x) => x.from === p.id && x.to === c.id)) continue;
    const oldP = r.from === old.id ? old : p, oldC = r.to === old.id ? old : c;
    const cols = r.cols.map((x) => ({ parent: colByName(p, oldP.columns.find((k) => k.id === x.parent)?.physical)?.id, child: colByName(c, oldC.columns.find((k) => k.id === x.child)?.physical)?.id }));
    if (cols.some((x) => !x.parent || !x.child)) continue;
    d.relations.push({ ...r, id: uid('r'), from: p.id, to: c.id, cols });
  }
  for (const [t, fkCols] of identFk) {
    const own = t.columns.filter((c) => c.pk && !fkCols.includes(c));
    const inherited = t.columns.filter((c) => c.pk && fkCols.includes(c));
    t.columns = [...own, ...inherited, ...t.columns.filter((c) => !c.pk)];
  }
  place(d, fresh);
  return { tables: res.tables.length, relations: res.fks.length, new_tables: fresh.map((t) => t.physical), skipped: res.warnings.length, ...(res.warnings.length ? { skipped_list: res.warnings.slice(0, 30) } : {}),
    checks: res.tables.reduce((n, t) => n + t.checks.length, 0), uniques: res.tables.reduce((n, t) => n + t.uniques.length, 0), indexes: res.tables.reduce((n, t) => n + t.indexes.length, 0) };
}

const domainByName = (d, n) => d.domains.find((x) => x.name.toLowerCase() === String(n ?? '').trim().toLowerCase());
const needDomain = (d, n) => domainByName(d, n) || fail(`도메인 "${n}"이(가) 없어요.${d.domains.length ? ` 있는 도메인: ${d.domains.map((x) => x.name).join(', ')}` : ' add_domain으로 먼저 만드세요.'}`);
let curD = null; // the diagram colFields works on, for domains
const colFields = (c, o) => {
  if (o.name != null) c.physical = String(o.name);
  if (o.logical != null) c.logical = String(o.logical);
  if (o.type != null) { c.type = String(o.type); c.domainId = ''; }
  if (o.pk != null) c.pk = !!o.pk;
  if (o.not_null != null) c.nn = !!o.not_null;
  if (o.unique != null) c.uq = !!o.unique;
  if (o.auto_increment != null) c.ai = !!o.auto_increment;
  if (o.default != null) c.def = String(o.default);
  if (o.comment != null) c.comment = String(o.comment);
  if (o.domain !== undefined && curD) {
    if (o.domain === null || o.domain === '') c.domainId = '';
    else { const dm = needDomain(curD, o.domain); c.domainId = dm.id; if (dm.type) c.type = dm.type; }
  }
  if (c.pk) c.nn = true;
};
// child key columns for a new relation: the parent's key, reusing a child column of that name
function fkColumns(p, c, identifying, names = null) {
  const pks = p.columns.filter((x) => x.pk);
  if (!pks.length) fail(`${p.physical}에 기본키(PK)가 없어서 관계를 만들 수 없어요. 먼저 PK 컬럼을 정하세요.`);
  if (names && names.length !== pks.length) fail(`columns는 ${p.physical}의 PK(${pks.map((x) => x.physical).join(', ')})와 개수가 같아야 해요.`);
  return pks.map((pc, i) => {
    const name = names ? String(names[i]) : pc.physical === 'id' ? `${p.physical}_id` : pc.physical;
    let cc = p === c && !names ? null : colByName(c, name);
    if (names && cc && cc === pc) fail(`${name}은(는) 참조되는 PK 자신이라 외래키로 쓸 수 없어요.`);
    if (names && !cc) {
      cc = { id: uid('c'), physical: name, logical: pc.logical || name, type: pc.type, domainId: pc.domainId || '', pk: false, nn: p !== c, uq: false, ai: false, def: '', comment: '' };
      if (identifying && p !== c) c.columns.splice(c.columns.filter((x) => x.pk).length, 0, cc); else c.columns.push(cc);
    } else if (p === c && !cc) {
      let n2 = `parent_${pc.physical}`, i = 2;
      while (colByName(c, n2)) n2 = `parent_${pc.physical}_${i++}`;
      cc = { id: uid('c'), physical: n2, logical: `상위 ${pc.logical || pc.physical}`, type: pc.type, domainId: pc.domainId || '', pk: false, nn: false, uq: false, ai: false, def: '', comment: '' };
      c.columns.push(cc);
    } else if (!cc && !names) {
      cc = { id: uid('c'), physical: name, logical: pc.logical || name, type: pc.type, domainId: pc.domainId || '', pk: false, nn: true, uq: false, ai: false, def: '', comment: '' };
      if (identifying) c.columns.splice(c.columns.filter((x) => x.pk).length, 0, cc); else c.columns.push(cc);
    }
    cc.type = pc.type; cc.domainId = pc.domainId || ''; cc.ai = false;
    if (identifying && p !== c) { cc.pk = true; cc.nn = true; }
    return { parent: pc.id, child: cc.id };
  });
}

// one relation: by relation (its id or constraint name), else parent + child, narrowed by the
// child's foreign key columns when the two tables are linked more than once
function findRelation(d, o) {
  if (o.relation != null) {
    const N = constraintNames(d, d.settings?.dialect || 'mysql');
    const k = String(o.relation).toLowerCase();
    return d.relations.find((r) => r.id === o.relation || (N.fk.get(r.id) || '').toLowerCase() === k) || fail(`관계 "${o.relation}"이(가) 없어요. get_erd relations의 id나 name을 쓰세요.`);
  }
  const p = needTable(d, o.parent), c = needTable(d, o.child);
  let list = d.relations.filter((x) => x.from === p.id && x.to === c.id);
  if (!list.length) fail(`${p.physical} → ${c.physical} 관계가 없어요.`);
  if (Array.isArray(o.columns) && o.columns.length) {
    const want = o.columns.map((n) => String(n).toLowerCase()).sort().join(',');
    list = list.filter((r) => r.cols.map((x) => c.columns.find((k) => k.id === x.child)?.physical.toLowerCase()).sort().join(',') === want);
    if (!list.length) fail(`${p.physical} → ${c.physical} 관계 중 외래키 컬럼이 ${o.columns.join(', ')}인 것이 없어요.`);
  }
  if (list.length > 1) {
    const names = list.map((r) => r.cols.map((x) => c.columns.find((k) => k.id === x.child)?.physical).join('+')).join(', ');
    fail(`${p.physical} → ${c.physical} 관계가 ${list.length}개예요 (${names}). columns(자식 외래키 컬럼)나 relation(get_erd의 관계 id·이름)으로 골라 주세요.`);
  }
  return list[0];
}
const findIn = (list, o, key, label, t, N, nameMap) => {
  const v = o[key];
  if (v == null && !o.columns && o.expr == null) fail(`${key}(이름)나 columns를 주세요.`);
  const cn = (id) => t.columns.find((c) => c.id === id)?.physical.toLowerCase();
  const hit = list.find((x) => (v != null && ((nameMap.get(x.id) || '').toLowerCase() === String(v).toLowerCase() || x.id === v))
    || (v == null && o.expr != null && String(x.expr || '').replace(/\s+/g, ' ').trim().toLowerCase() === String(o.expr).replace(/\s+/g, ' ').trim().toLowerCase())
    || (v == null && Array.isArray(o.columns) && (x.cols || []).map((c) => cn(typeof c === 'string' ? c : c.id)).join(',') === o.columns.map((n) => String(n).replace(/\s+(ASC|DESC)$/i, '').toLowerCase()).join(',')));
  return hit || fail(`${t.physical}에 그 ${label}이(가) 없어요.${list.length ? ` 있는 것: ${list.map((x) => nameMap.get(x.id)).join(', ')}` : ''}`);
};
const colIds = (t, names, what) => {
  if (!Array.isArray(names) || !names.length) fail(`${what}에는 columns 배열이 필요해요.`);
  return names.map((n) => needCol(t, String(n).replace(/\s+(ASC|DESC)$/i, '')).id);
};

export function applyOps(d, ops) {
  if (!Array.isArray(ops) || !ops.length) fail('operations가 비어 있어요.');
  const done = [];
  curD = d;
  for (const o of ops) {
    switch (o.op) {
      case 'rename_erd': d.name = String(o.name || d.name); break;
      case 'update_table': {
        const t = needTable(d, o.table);
        if (o.name != null) t.physical = String(o.name);
        if (o.logical != null) t.logical = String(o.logical);
        if (o.comment != null) t.comment = String(o.comment);
        if (o.owner != null) { const n = String(o.owner).trim().slice(0, 40); if (n) t.owner = n; else delete t.owner; }
        if (o.locked != null) { if (o.locked) t.locked = true; else delete t.locked; }
        break;
      }
      case 'remove_table': {
        const t = needTable(d, o.table);
        d.tables = d.tables.filter((x) => x !== t);
        d.relations = d.relations.filter((r) => r.from !== t.id && r.to !== t.id);
        break;
      }
      case 'add_column': {
        const t = needTable(d, o.table);
        if (!o.name) fail('add_column에는 name이 필요해요.');
        if (colByName(t, o.name)) fail(`${t.physical}에 이미 ${o.name} 컬럼이 있어요.`);
        const c = { id: uid('c'), physical: String(o.name), logical: String(o.logical || o.name), type: String(o.type || 'VARCHAR(50)'), domainId: '', pk: false, nn: false, uq: false, ai: false, def: '', comment: '' };
        colFields(c, { ...o, name: undefined });
        const after = o.after ? t.columns.indexOf(needCol(t, o.after)) + 1 : c.pk ? t.columns.filter((x) => x.pk).length : t.columns.length;
        t.columns.splice(after, 0, c);
        break;
      }
      case 'update_column': {
        const t = needTable(d, o.table), c = needCol(t, o.column);
        const old = c.logical;
        colFields(c, o);
        if (c.pk && o.logical != null) followKeyName(d, t, c, old);
        break;
      }
      case 'remove_column': {
        const t = needTable(d, o.table), c = needCol(t, o.column);
        if (d.relations.some((r) => r.cols.some((p) => p.parent === c.id || p.child === c.id))) fail(`${t.physical}.${c.physical}은(는) 관계에 쓰이고 있어요. 먼저 remove_relation을 하세요.`);
        t.columns = t.columns.filter((x) => x !== c);
        break;
      }
      case 'set_relation': case 'remove_relation': {
        const r = findRelation(d, o);
        if (o.op === 'remove_relation') { d.relations = d.relations.filter((x) => x !== r); break; }
        if (o.keep_names != null) { if (o.keep_names) r.keepNames = true; else delete r.keepNames; }
        if (o.name !== undefined) { const n = String(o.name || '').trim(); if (n && !/^[A-Za-z_][\w$#]*$/.test(n)) fail('제약조건 이름은 영문자로 시작하고 영문자·숫자·_만 쓸 수 있어요.'); if (n) r.name = n; else delete r.name; }
        if (o.identifying != null) r.identifying = !!o.identifying;
        if (o.cardinality != null) { if (!CARDS.includes(o.cardinality)) fail(`cardinality는 ${CARDS.join(', ')} 중 하나예요.`); r.card = o.cardinality; }
        break;
      }
      case 'add_table': {
        if (!o.name) fail('add_table에는 name이 필요해요.');
        if (tableByName(d, o.name)) fail(`테이블 ${o.name}이(가) 이미 있어요.`);
        const t = { id: uid('t'), physical: String(o.name), logical: String(o.logical || o.name), comment: String(o.comment || ''), color: o.color != null ? colorKey(o.color) : 'default', x: 40, y: 40, columns: [] };
        for (const c0 of Array.isArray(o.columns) ? o.columns : []) {
          if (!c0?.name) fail('add_table의 columns 항목에는 name이 필요해요.');
          if (colByName(t, c0.name)) fail(`${t.physical}에 ${c0.name} 컬럼이 두 번 있어요.`);
          const c = { id: uid('c'), physical: String(c0.name), logical: String(c0.logical || c0.name), type: String(c0.type || 'VARCHAR(50)'), domainId: '', pk: false, nn: false, uq: false, ai: false, def: '', comment: '' };
          colFields(c, { ...c0, name: undefined });
          t.columns.push(c);
        }
        t.columns = [...t.columns.filter((c) => c.pk), ...t.columns.filter((c) => !c.pk)];
        d.tables.push(t);
        if (o.near != null || o.x != null || o.y != null) {
          if (o.near != null) { const n = needTable(d, o.near); t.x = n.x + tableW(n) + 80; t.y = n.y; if (o.side === 'below') { t.x = n.x; t.y = n.y + tableH(n) + 80; } }
          if (o.x != null) t.x = num(o.x, 'x');
          if (o.y != null) t.y = num(o.y, 'y');
        } else place(d, [t]);
        break;
      }
      case 'add_relation': {
        const p = needTable(d, o.parent), c = needTable(d, o.child);
        const names = Array.isArray(o.columns) && o.columns.length ? o.columns : null;
        if (!names && d.relations.some((x) => x.from === p.id && x.to === c.id)) fail(`${p.physical} → ${c.physical} 관계가 이미 있어요. 같은 테이블을 한 번 더 참조하려면 columns에 새 외래키 컬럼 이름을 주세요 (예: START_NODE_ID, END_NODE_ID). 바꾸려면 set_relation을 쓰세요.`);
        if (o.cardinality != null && !CARDS.includes(o.cardinality)) fail(`cardinality는 ${CARDS.join(', ')} 중 하나예요.`);
        const identifying = !!o.identifying && p !== c;
        const cols = fkColumns(p, c, identifying, names);
        if (d.relations.some((x) => x.to === c.id && x.cols.some((k) => cols.some((y) => y.child === k.child)))) fail(`${names ? names.join(', ') : '그 컬럼'}은(는) 이미 다른 관계의 외래키예요.`);
        const nm = String(o.name || '').trim();
        if (nm && !/^[A-Za-z_][\w$#]*$/.test(nm)) fail('제약조건 이름은 영문자로 시작하고 영문자·숫자·_만 쓸 수 있어요.');
        d.relations.push({ id: uid('r'), from: p.id, to: c.id, card: o.cardinality || 'z-n', identifying, ...(nm ? { name: nm } : {}), cols });
        break;
      }
      case 'move_column': {
        const t = needTable(d, o.table), c = needCol(t, o.column);
        const rest = t.columns.filter((x) => x !== c);
        let at;
        if (o.first) at = 0;
        else if (o.last) at = rest.length;
        else if (o.after != null) at = rest.indexOf(needCol({ ...t, columns: rest }, o.after)) + 1;
        else if (o.before != null) at = rest.indexOf(needCol({ ...t, columns: rest }, o.before));
        else if (o.position != null) at = Math.max(0, Math.min(rest.length, num(o.position, 'position') - 1));
        else fail('move_column에는 first, last, after, before, position 중 하나가 필요해요.');
        rest.splice(at, 0, c);
        t.columns = rest;
        break;
      }
      case 'add_domain': {
        if (!o.name) fail('add_domain에는 name이 필요해요.');
        if (domainByName(d, o.name)) fail(`도메인 ${o.name}이(가) 이미 있어요.`);
        d.domains.push({ id: uid('d'), name: String(o.name), type: String(o.type || 'VARCHAR(50)'), def: String(o.default || ''), comment: String(o.comment || '') });
        break;
      }
      case 'update_domain': {
        const dm = needDomain(d, o.domain);
        if (o.name != null) { if (domainByName(d, o.name) && domainByName(d, o.name) !== dm) fail(`도메인 ${o.name}이(가) 이미 있어요.`); dm.name = String(o.name); }
        if (o.type != null) { dm.type = String(o.type); for (const t of d.tables) for (const c of t.columns) if (c.domainId === dm.id) c.type = dm.type; }
        if (o.default != null) dm.def = String(o.default);
        if (o.comment != null) dm.comment = String(o.comment);
        break;
      }
      case 'remove_domain': {
        const dm = needDomain(d, o.domain);
        for (const t of d.tables) for (const c of t.columns) if (c.domainId === dm.id) c.domainId = '';
        d.domains = d.domains.filter((x) => x !== dm);
        break;
      }
      case 'set_domain': {
        const list = Array.isArray(o.columns) ? o.columns : [{ table: o.table, column: o.column }];
        for (const x of list) colFields(needCol(needTable(d, x.table), x.column), { domain: o.domain ?? null });
        break;
      }
      case 'set_description': d.description = String(o.text ?? o.description ?? '').slice(0, 2000); break;
      case 'set_tags': {
        const tags = (Array.isArray(o.tags) ? o.tags : String(o.tags || '').split(',')).map((x) => String(x).trim()).filter(Boolean);
        d.tags = [...new Set(tags)].slice(0, 12);
        break;
      }
      case 'set_color': {
        if (o.color == null && o.text_color == null) fail('color나 text_color를 주세요.');
        const color = o.color != null ? colorKey(o.color) : null;
        const list = o.all ? d.tables : Array.isArray(o.tables) ? o.tables.map((n) => needTable(d, n)) : [needTable(d, o.table)];
        for (const t of list) { if (color) t.color = color; if (o.text_color != null) setInk(t, o.text_color); }
        break;
      }
      case 'move_table': {
        const t = needTable(d, o.table);
        if (pinned(d, t)) fail(`테이블 "${t.physical}"은(는) 위치가 잠겨 있어요${t.locked ? '' : ' (잠긴 그룹 안)'}. 먼저 잠금을 풀어야 옮길 수 있어요.`);
        if (o.near != null) {
          // beside another table: right (default), left, below or above, 80px apart
          const n = needTable(d, o.near), gap = 80;
          const side = o.side || 'right';
          if (side === 'right') { t.x = n.x + tableW(n) + gap; t.y = n.y; }
          else if (side === 'left') { t.x = n.x - tableW(t) - gap; t.y = n.y; }
          else if (side === 'below') { t.x = n.x; t.y = n.y + tableH(n) + gap; }
          else if (side === 'above') { t.x = n.x; t.y = n.y - tableH(t) - gap; }
          else fail('side는 right, left, below, above 중 하나예요.');
        }
        if (o.x != null) t.x = num(o.x, 'x');
        if (o.y != null) t.y = num(o.y, 'y');
        if (o.dx != null) t.x = (t.x || 0) + num(o.dx, 'dx');
        if (o.dy != null) t.y = (t.y || 0) + num(o.dy, 'dy');
        if (o.near == null && o.x == null && o.y == null && o.dx == null && o.dy == null) fail('move_table에는 x·y, dx·dy, near 중 하나가 필요해요.');
        break;
      }
      case 'arrange': {
        // lay the tables out again on a grid, in the order given (or the current order)
        const list = (Array.isArray(o.tables) && o.tables.length ? o.tables.map((n) => needTable(d, n)) : [...d.tables]).filter((t) => !pinned(d, t));
        if (!list.length) fail('정렬할 수 있는 테이블이 없어요. 모두 위치가 잠겨 있어요.');
        place(d, list);
        break;
      }
      case 'untangle': {
        // tables trade places where they fit, while that lowers crossing lines
        let ids = Array.isArray(o.tables) && o.tables.length ? new Set(o.tables.map((n) => needTable(d, n).id)) : null;
        if (d.tables.some((t) => pinned(d, t))) ids = new Set(d.tables.filter((t) => (!ids || ids.has(t.id)) && !pinned(d, t)).map((t) => t.id));
        const res = untangle(d, layout(d), { ids, budget: 2500 });
        for (const [id, p] of Object.entries(res.moves)) { const t = d.tables.find((x) => x.id === id); t.x = p.x; t.y = p.y; }
        o._label = `untangle: 관계선 교차 ${res.before.crossings} → ${res.after.crossings}, 테이블 위를 지나는 선 ${res.before.through} → ${res.after.through}, 옮긴 테이블 ${Object.keys(res.moves).length}개`;
        break;
      }
      case 'create_group': {
        // a group box around the named tables
        const list = (Array.isArray(o.tables) ? o.tables : []).map((n) => needTable(d, n));
        if (!list.length) fail('create_group에는 tables(묶을 테이블 이름 목록)가 필요해요.');
        const name = String(o.name || '').trim() || `그룹 ${groupBoxesOf(d).length + 1}`;
        if (groupBoxesOf(d).some((g) => g.text.toLowerCase() === name.toLowerCase())) fail(`그룹 "${name}"이(가) 이미 있어요.`);
        d.shapes ||= [];
        d.shapes.unshift({ id: uid('s'), kind: 'group', ...boxAround(list, layout(d)), text: name, fill: 'none', stroke: o.color != null ? groupColor(o.color) : 'default', ...(o.locked ? { locked: true } : {}) });
        break;
      }
      case 'update_group': {
        const g = needGroup(d, o.group);
        if (o.name != null) { const n = String(o.name).trim(); if (!n) fail('그룹 이름이 비어 있어요.'); g.text = n; }
        if (o.color != null) g.stroke = groupColor(o.color);
        if (o.locked != null) { if (o.locked) g.locked = true; else delete g.locked; }
        if (Array.isArray(o.tables)) {
          // the box is drawn again around exactly these tables
          const list = o.tables.map((n) => needTable(d, n));
          if (!list.length) fail('tables가 비어 있어요.');
          Object.assign(g, boxAround(list, layout(d)));
        }
        if (o.dx != null || o.dy != null) {
          if (g.locked) fail(`그룹 "${g.text}"은(는) 위치가 잠겨 있어요.`);
          const dx = o.dx != null ? num(o.dx, 'dx') : 0, dy = o.dy != null ? num(o.dy, 'dy') : 0;
          for (const t of membersOf(d, g)) { t.x += dx; t.y += dy; }
          g.x += dx; g.y += dy;
        }
        break;
      }
      case 'remove_group': {
        // only the box goes; its tables stay where they are
        const g = needGroup(d, o.group);
        d.shapes = d.shapes.filter((x) => x !== g);
        break;
      }
      case 'arrange_groups': {
        const boxes = Array.isArray(o.groups) && o.groups.length ? o.groups.map((n) => needGroup(d, n)) : groupBoxesOf(d);
        if (!boxes.length) fail('묶인 그룹이 없어요. 먼저 create_group으로 묶으세요.');
        const done = packGroups(d, layout(d), { boxes });
        o._label = `arrange_groups: 그룹 ${done.length}개 정리${boxes.length > done.length ? ` (잠긴 그룹 ${boxes.length - done.length}개는 그대로)` : ''}`;
        break;
      }
      case 'add_memo': d.memos.push({ id: uid('m'), x: o.x != null ? num(o.x, 'x') : 40, y: o.y != null ? num(o.y, 'y') : bottomOf(d, new Set()) + 60,
        w: 260, h: 140, color: o.color != null ? memoColor(o.color) : 'yellow', text: String(o.text || '') }); if (o.text_color != null) setInk(d.memos.at(-1), o.text_color); break;
      case 'update_memo': {
        const m = needMemo(d, o.memo);
        if (o.text != null) m.text = String(o.text);
        if (o.append != null) m.text = (m.text ? m.text + '\n' : '') + String(o.append);
        if (o.color != null) m.color = memoColor(o.color);
        if (o.text_color != null) setInk(m, o.text_color);
        if (o.x != null) m.x = num(o.x, 'x');
        if (o.y != null) m.y = num(o.y, 'y');
        if (o.dx != null) m.x = (m.x || 0) + num(o.dx, 'dx');
        if (o.dy != null) m.y = (m.y || 0) + num(o.dy, 'dy');
        if (o.width != null) m.w = Math.max(120, num(o.width, 'width'));
        if (o.height != null) m.h = Math.max(60, num(o.height, 'height'));
        break;
      }
      case 'remove_memo': {
        const list = o.all ? [...d.memos] : (Array.isArray(o.memos) ? o.memos : [o.memo]).map((r) => needMemo(d, r));
        d.memos = d.memos.filter((m) => !list.includes(m));
        break;
      }
      case 'comments_to_logical': {
        const list = o.table ? [needTable(d, o.table)] : d.tables;
        for (const t of list) for (const c of t.columns) { const m = String(c.comment || '').split(/\r?\n/)[0].trim(); if (m) c.logical = m; }
        break;
      }
      case 'add_check': {
        const t = needTable(d, o.table);
        const expr = String(o.expr ?? o.condition ?? '').trim();
        if (!expr) fail('add_check에는 expr(조건)이 필요해요. 예: is_active IN (\'Y\', \'N\')');
        t.checks = [...(t.checks || []), newCheck(expr, String(o.name || '').trim())];
        break;
      }
      case 'update_check': case 'remove_check': {
        const t = needTable(d, o.table);
        const N = constraintNames(d, d.settings?.dialect || 'mysql');
        const k = findIn(t.checks || [], { ...o, expr: o.op === 'remove_check' ? o.expr : undefined }, 'check', 'CHECK', t, N, N.check);
        if (o.op === 'remove_check') { t.checks = t.checks.filter((x) => x !== k); break; }
        if (o.expr != null) k.expr = String(o.expr);
        if (o.name !== undefined) k.name = String(o.name || '').trim();
        break;
      }
      case 'add_unique': {
        const t = needTable(d, o.table);
        const ids = colIds(t, o.columns, 'add_unique');
        if (ids.length === 1) { t.columns.find((c) => c.id === ids[0]).uq = true; break; }
        t.uniques = [...(t.uniques || []), newUnique(ids, String(o.name || '').trim())];
        break;
      }
      case 'remove_unique': {
        const t = needTable(d, o.table);
        if (Array.isArray(o.columns) && o.columns.length === 1 && o.unique == null) { needCol(t, o.columns[0]).uq = false; break; }
        const N = constraintNames(d, d.settings?.dialect || 'mysql');
        const u = findIn(t.uniques || [], o, 'unique', 'UNIQUE', t, N, N.unique);
        t.uniques = t.uniques.filter((x) => x !== u);
        break;
      }
      case 'add_index': {
        const t = needTable(d, o.table);
        const expr = String(o.expr || '').trim();
        const cols = expr ? [] : colIds(t, o.columns, 'add_index').map((id, i) => ({ id, ...(/\sDESC$/i.test(String(o.columns[i])) ? { desc: true } : {}) }));
        t.indexes = [...(t.indexes || []), newIndex(cols, { unique: !!o.unique, name: String(o.name || '').trim(), expr })];
        break;
      }
      case 'remove_index': {
        const t = needTable(d, o.table);
        const N = constraintNames(d, d.settings?.dialect || 'mysql');
        const x = findIn(t.indexes || [], o, 'index', '인덱스', t, N, N.index);
        t.indexes = t.indexes.filter((y) => y !== x);
        break;
      }
      case 'set_dialect': if (!DIALECTS.includes(o.dialect)) fail(`dialect는 ${DIALECTS.join(', ')} 중 하나예요.`); d.settings.dialect = o.dialect; break;
      default: fail(`모르는 op: ${o.op}`);
    }
    done.push(o._label || o.op);
  }
  for (const t of d.tables) if (t.checks || t.uniques || t.indexes) cleanConstraints(t);
  // as in the editor: a foreign key holds the parent key's values, so it takes the key's type
  for (const r of d.relations) {
    const p = d.tables.find((t) => t.id === r.from), c = d.tables.find((t) => t.id === r.to);
    for (const pair of r.cols) {
      const pc = p?.columns.find((x) => x.id === pair.parent), cc = c?.columns.find((x) => x.id === pair.child);
      if (pc && cc && cc !== pc) { cc.type = pc.type; cc.domainId = pc.domainId || ''; }
    }
  }
  return done;
}

export function sqlOf(e, dialect) {
  const dl = DIALECTS.includes(dialect) ? dialect : e.d.settings?.dialect || 'mysql';
  return exportSql(e.d, dl);
}
export { parseKey };
