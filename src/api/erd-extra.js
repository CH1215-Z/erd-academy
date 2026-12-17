// What the AI connection does around an ERD rather than inside it: snapshots (and undoing the AI's
// own changes), the change log the editor's history panel shows, comments, a design review,
// copying, deleting, and exports other than SQL. Same server functions and paths as the editor:
// teams/<team>/diagrams/<id>/{snaps,log,comments}/<id>, records as src/collab.js writes them.
import { itemsOf, parseKey } from '../model.js';
import { changesOf } from '../collab.js';
import { mongoShell, mongoose, mongoExamples } from '../mongo.js';
import { typescript } from '../exporters.js';
import { fail, blank, needTable, loadErd, saveErd, createErd, READ_ONLY } from './erd-api.js';
import { checkSchema, checkSummary } from '../schemaCheck.js';
import { exportSql } from '../sql.js';
import { constraintNames, cleanConstraints } from '../constraints.js';
import { fkSyncPlan, applyFkSync } from '../fkSync.js';
const DIALECTS_ALL = ['mysql', 'postgresql', 'oracle', 'mssql', 'sqlite'];

const rid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
// times only go up, so two records made in the same millisecond keep their order
let lastAt = 0;
const stamp = () => (lastAt = Math.max(Date.now(), lastAt + 1));
import { diffErd, diffJson, alterSql, restorePart } from '../diff.js';
import { designReview, CATEGORY as REVIEW_CAT } from '../designReview.js';
import { matchRequirements, REQ_STATUS } from '../requirements.js';
import { generateDummy } from '../dummy.js';
import { joinSql, crudSql, explainRelation, explainError } from '../learn.js';
import { DOC_PARTS, docsMarkdown, docsCsv } from '../docs.js';
const SNAP_MAX = 240000; // what the editor allows for a team snapshot
const SNAP_KEEP = 40;    // the editor keeps this many
const when = (t) => (t ? new Date(t).toISOString() : null);
const by = (s) => `${s.nick} · AI`;
const list = (server, s, parent, limit = 100) => server.rpc('doc_list', { p_token: s.token, p_parent: parent, p_order: 'at', p_desc: true, p_limit: limit })
  .then((rows) => (rows || []).map((r) => ({ ...r.data, id: r.path.slice(r.path.lastIndexOf('/') + 1), path: r.path })).sort((a, b) => (b.at || 0) - (a.at || 0)));
const put = (server, s, path, data) => server.rpc('doc_set', { p_token: s.token, p_path: path, p_data: data });

// ---------------------------------------------------------------- saving with a snapshot and a log entry
const KIND = { tb: '테이블', rl: '관계', mm: '메모', dm: '도메인', sh: '도형', ln: '연결선', ms: '메시지', meta: 'ERD 정보' };
function itemName(key, json) {
  const { prefix } = parseKey(key);
  let o = null;
  try { o = json ? JSON.parse(json) : null; } catch { /* unreadable */ }
  const n = !o ? '' : prefix === 'tb' ? (o.logical || o.physical) : prefix === 'mm' ? String(o.text || '').split('\n')[0] : prefix === 'dm' ? o.name : prefix === 'meta' ? o.name : '';
  return `${KIND[prefix] || prefix}${n ? ` ${String(n).slice(0, 24)}` : ''}`;
}

async function trimSnaps(server, s, base) {
  const all = await list(server, s, `${base}/snaps`, 100);
  for (const x of all.slice(SNAP_KEEP)) await server.rpc('doc_delete', { p_token: s.token, p_path: x.path }).catch(() => {});
}

// Every AI change: first a snapshot of how the ERD was (so it can be undone), then the change,
// then one line in the history panel. pre is JSON.stringify(e.d) taken before the change.
export async function commit(server, s, e, pre, label, { kind = 'ai' } = {}) {
  const ch = changesOf(e.before, itemsOf(e.d));
  const keys = Object.keys(ch);
  if (!keys.length) return { changed: 0, removed: 0, note: '바뀐 내용이 없어요.' };
  if (s.locked) fail('수업이 잠겨 있어 지금은 바꿀 수 없어요.');
  if (s.read_only) fail(READ_ONLY);
  let snapshot = null;
  if (pre && pre.length <= SNAP_MAX) {
    snapshot = rid('s');
    const name = `${label} 전`;
    await put(server, s, `${e.base}/snaps/${snapshot}`, { name, by: by(s), data: pre, at: stamp(), ai: kind });
  }
  let saved;
  try { saved = await saveErd(server, s, e); } catch (err) {
    // nothing (or everything put back) changed: the "before" snapshot would only confuse
    if (snapshot) await server.rpc('doc_delete', { p_token: s.token, p_path: `${e.base}/snaps/${snapshot}` }).catch(() => {});
    throw err;
  }
  const entry = { label, by: by(s), sum: keys.slice(0, 3).map((k) => itemName(k, ch[k][1] ?? ch[k][0])), n: keys.length, at: stamp() };
  if (JSON.stringify(ch).length < 150000) entry.ch = ch;
  const logPath = `${e.base}/log/${rid('l')}`;
  await put(server, s, logPath, entry).catch(() => {});
  const paths = [logPath];
  if (snapshot) { paths.push(`${e.base}/snaps/${snapshot}`); await trimSnaps(server, s, e.base).catch(() => {}); }
  await server.announce(s, paths);
  return { ...saved, ...(snapshot ? { snapshot_id: snapshot } : { note: 'ERD가 커서 되돌리기용 스냅샷은 만들지 못했어요.' }) };
}

// ---------------------------------------------------------------- snapshots
export async function listSnapshots(server, s, id) {
  const e = await loadErd(server, s, id);
  const all = await list(server, s, `${e.base}/snaps`);
  return { erd_id: id, snapshots: all.map((x) => ({ snapshot_id: x.id, name: x.name || '', by: x.by || '', at: when(x.at), ...(x.ai ? { made_by_ai: true } : {}), ...(x.undone ? { undone: true } : {}) })) };
}

export async function saveSnapshot(server, s, id, name) {
  if (s.locked) fail('수업이 잠겨 있어 지금은 바꿀 수 없어요.');
  if (s.read_only) fail(READ_ONLY);
  const e = await loadErd(server, s, id);
  const data = JSON.stringify(e.d);
  if (data.length > SNAP_MAX) fail('ERD가 커서 스냅샷(최대 약 240KB)에 담을 수 없어요.');
  const all = await list(server, s, `${e.base}/snaps`);
  const sid = rid('s');
  await put(server, s, `${e.base}/snaps/${sid}`, { name: String(name || '').trim().slice(0, 80) || `스냅샷 ${all.length + 1}`, by: by(s), data, at: stamp() });
  await trimSnaps(server, s, e.base).catch(() => {});
  await server.announce(s, [`${e.base}/snaps/${sid}`]);
  return { snapshot_id: sid };
}

// snapshot_id 'last_ai' undoes the AI's latest change that is not undone yet
export async function restoreSnapshot(server, s, id, snapshotId, { tables = null, columns = null, dry_run = false } = {}) {
  const e = await loadErd(server, s, id);
  const all = await list(server, s, `${e.base}/snaps`);
  const undo = !snapshotId || snapshotId === 'last_ai';
  const x = undo ? all.find((y) => y.ai === 'ai' && !y.undone) : all.find((y) => y.id === snapshotId);
  if (!x) fail(undo ? '되돌릴 AI 수정이 없어요.' : '그 스냅샷이 없어요. list_snapshots로 확인하세요.');
  let d;
  try { d = Object.assign(blank(), JSON.parse(x.data)); } catch { fail('스냅샷을 읽지 못했어요.'); }
  if ((Array.isArray(tables) && tables.length) || (Array.isArray(columns) && columns.length)) return restoreParts(server, s, e, x, d, { tables, columns, dry_run });
  const pre = JSON.stringify(e.d);
  d.settings = { ...e.d.settings, ...(d.settings || {}) };
  e.d = d;
  const saved = await commit(server, s, e, pre, `AI 되돌리기: ${x.name || '스냅샷'}`, { kind: 'restore' });
  if (undo) { const { id: _i, path, ...data } = x; await put(server, s, path, { ...data, undone: true }); }
  return { restored: x.name || x.id, from: when(x.at), ...saved };
}

// ---------------------------------------------------------------- comparing versions, putting parts back
async function versionOf(server, s, e, all, v) {
  if (!v || v === 'current') return { d: e.d, label: '지금 상태' };
  const x = v === 'latest' ? all[0] : all.find((y) => y.id === v);
  if (!x) fail(`스냅샷 ${v}이(가) 없어요. list_snapshots로 확인하세요.`);
  try { return { d: Object.assign(blank(), JSON.parse(x.data)), label: `${x.name || '스냅샷'} (${when(x.at)})` }; } catch { fail('스냅샷을 읽지 못했어요.'); }
}
export async function compareVersions(server, s, id, { from = 'latest', to = 'current', dialect = null, sql = true } = {}) {
  const e = await loadErd(server, s, id);
  const all = await list(server, s, `${e.base}/snaps`);
  if (!all.length && from === 'latest') fail('비교할 스냅샷이 없어요. save_snapshot으로 먼저 저장하세요.');
  const A = await versionOf(server, s, e, all, from), B = await versionOf(server, s, e, all, to);
  const x = diffErd(A.d, B.d);
  const dl = dialect || e.d.settings?.dialect || 'mysql';
  return { erd_id: id, from: A.label, to: B.label, total_changes: x.total, ...diffJson(x),
    ...(sql && x.total ? { dialect: dl, alter_sql: alterSql(A.d, B.d, dl, x) } : {}),
    ...(to === 'current' || !to ? { note: '테이블이나 컬럼 하나만 되돌리려면 restore_snapshot에 tables 또는 columns를 주세요. dry_run: true로 영향을 먼저 볼 수 있어요.' } : {}) };
}

async function restoreParts(server, s, e, x, old, { tables, columns, dry_run }) {
  const find = (d, name) => d.tables.find((t) => t.physical.toLowerCase() === String(name).toLowerCase() || (t.logical && t.logical === name));
  const whats = [];
  for (const name of tables || []) {
    const t = find(e.d, name) || find(old, name);
    if (!t) fail(`테이블 ${name}을(를) 지금 상태에서도 스냅샷에서도 찾지 못했어요.`);
    whats.push({ table: t.id });
  }
  for (const c of columns || []) {
    const tn = c?.table, cn = c?.column;
    const t = find(e.d, tn);
    if (!t) fail(`테이블 ${tn}이(가) 지금 없어요. 테이블부터 되돌리세요.`);
    const ot = old.tables.find((y) => y.id === t.id) || find(old, tn);
    const hit = (y) => y.physical.toLowerCase() === String(cn).toLowerCase() || (y.logical && y.logical === cn);
    const col = t.columns.find(hit) || ot?.columns.find(hit);
    if (!col) fail(`컬럼 ${tn}.${cn}을(를) 찾지 못했어요.`);
    whats.push({ table: t.id, column: col.id });
  }
  const pre = JSON.stringify(e.d);
  const done = [], impact = [];
  for (const w of whats) { const r = restorePart(e.d, old, w); done.push(...r.done); impact.push(...r.impact); }
  if (!done.length) return { restored: 0, note: impact[0] || '고른 부분은 스냅샷과 지금이 같아요.' };
  if (dry_run) return { dry_run: true, would_do: done, also_changes: impact, note: '괜찮으면 dry_run 없이 다시 부르세요.' };
  for (const t of e.d.tables) cleanConstraints(t);
  const saved = await commit(server, s, e, pre, `AI 부분 복구: ${x.name || '스냅샷'}`, { kind: 'restore' });
  return { done, also_changed: impact, from: x.name || x.id, ...saved };
}

// ---------------------------------------------------------------- history (the editor's change log)
export async function history(server, s, id, limit = 30) {
  const e = await loadErd(server, s, id);
  const all = await list(server, s, `${e.base}/log`, Math.max(1, Math.min(200, Number(limit) || 30)));
  return { erd_id: id, changes: all.map((x) => ({ what: x.label || '', by: x.by || '', at: when(x.at), items: x.sum || [], count: x.n || 0 })) };
}

// ---------------------------------------------------------------- comments
const targetName = (d, t) => {
  if (!t) return null;
  if (t.type === 'table') return d.tables.find((x) => x.id === t.id)?.physical || '(지운 테이블)';
  if (t.type === 'memo') return '메모';
  if (t.type === 'rel') return '관계';
  return t.type;
};
export async function listComments(server, s, id, includeResolved) {
  const e = await loadErd(server, s, id);
  const all = await list(server, s, `${e.base}/comments`, 300);
  const shown = all.filter((c) => includeResolved || !c.resolved || all.some((y) => y.re === c.id && !y.resolved));
  return { erd_id: id, comments: shown.reverse().map((c) => ({ comment_id: c.id, text: c.text || '', by: c.by || '', at: when(c.at),
    ...(c.target ? { on: targetName(e.d, c.target) } : {}), ...(c.re ? { reply_to: c.re } : {}), ...(c.resolved ? { resolved: true } : {}) })) };
}
export async function addComment(server, s, id, { text, table, reply_to: re }) {
  if (s.locked) fail('수업이 잠겨 있어 지금은 바꿀 수 없어요.');
  if (s.read_only) fail(READ_ONLY);
  if (!String(text || '').trim()) fail('댓글 내용(text)이 필요해요.');
  const e = await loadErd(server, s, id);
  let target = null;
  if (re) {
    const all = await list(server, s, `${e.base}/comments`, 300);
    const parent = all.find((c) => c.id === re) || fail('답할 댓글이 없어요. list_comments로 확인하세요.');
    target = parent.target || null;
  } else if (table) target = { type: 'table', id: needTable(e.d, table).id };
  const cid = rid('c');
  await put(server, s, `${e.base}/comments/${cid}`, { text: String(text).slice(0, 2000), by: by(s), target, re: re || null, resolved: false, at: stamp() });
  await server.announce(s, [`${e.base}/comments/${cid}`]);
  return { comment_id: cid };
}
export async function resolveComment(server, s, id, cid, resolved = true) {
  if (s.locked) fail('수업이 잠겨 있어 지금은 바꿀 수 없어요.');
  if (s.read_only) fail(READ_ONLY);
  const e = await loadErd(server, s, id);
  const all = await list(server, s, `${e.base}/comments`, 300);
  const c = all.find((x) => x.id === cid) || fail('그 댓글이 없어요. list_comments로 확인하세요.');
  const { id: _i, path, ...data } = c;
  await put(server, s, path, { ...data, resolved: !!resolved, resolvedBy: by(s) });
  await server.announce(s, [path]);
  return { comment_id: cid, resolved: !!resolved };
}

// ---------------------------------------------------------------- review: things a teacher would point out
const baseType = (t) => String(t || '').toUpperCase().replace(/\s+/g, '').replace(/\(.*$/, '');
const style = (n) => (/^[a-z0-9]+(_[a-z0-9]+)*$/.test(n) ? 'snake' : /^[a-z]+([A-Z][a-z0-9]*)+$/.test(n) ? 'camel' : /^[A-Z0-9]+(_[A-Z0-9]+)*$/.test(n) ? 'upper' : /^[A-Z][a-zA-Z0-9]*$/.test(n) ? 'pascal' : 'other');
export function review(e, id) {
  const { d } = e;
  const out = [];
  const add = (level, message, table, column) => out.push({ level, ...(table ? { table } : {}), ...(column ? { column } : {}), message });
  const typeOf = (c) => (c.domainId && d.domains.find((x) => x.id === c.domainId)?.type) || c.type || '';
  if (!d.tables.length) add('info', '아직 테이블이 없어요.');
  const seen = new Map();
  for (const t of d.tables) {
    const k = t.physical.toLowerCase();
    if (seen.has(k)) add('error', `테이블 이름 ${t.physical}이(가) 두 번 쓰였어요.`, t.physical);
    seen.set(k, t);
    if (!t.columns.length) { add('error', '컬럼이 하나도 없어요.', t.physical); continue; }
    if (!t.columns.some((c) => c.pk)) add('error', '기본키(PK)가 없어요. 행을 구별할 컬럼을 PK로 정하세요.', t.physical);
    const cols = new Map();
    for (const c of t.columns) {
      const ck = c.physical.toLowerCase();
      if (cols.has(ck)) add('error', `컬럼 이름 ${c.physical}이(가) 두 번 쓰였어요.`, t.physical, c.physical);
      cols.set(ck, c);
      if (!typeOf(c)) add('error', '데이터 타입이 비어 있어요.', t.physical, c.physical);
      if (!c.logical || c.logical === c.physical) add('info', '논리명(한글 이름)이 없어요.', t.physical, c.physical);
      if (/^VARCHAR$/i.test(String(typeOf(c)).trim())) add('warn', 'VARCHAR에 길이가 없어요. 예: VARCHAR(50)', t.physical, c.physical);
    }
    if (!t.logical || t.logical === t.physical) add('info', '테이블 논리명(한글 이름)이 없어요.', t.physical);
    if (d.tables.length > 1 && !d.relations.some((r) => r.from === t.id || r.to === t.id)) add('warn', '다른 테이블과 연결된 관계가 없어요. 빠진 외래키가 없는지 보세요.', t.physical);
    // a column named like another table's key but not linked
    for (const c of t.columns) {
      const m = /^(.+)_id$/i.exec(c.physical);
      if (!m || c.pk && t.columns.filter((x) => x.pk).length === 1) continue;
      const p = d.tables.find((x) => x !== t && x.physical.toLowerCase() === m[1].toLowerCase());
      if (p && !d.relations.some((r) => r.from === p.id && r.to === t.id)) add('warn', `${c.physical}은(는) ${p.physical}를 가리키는 것 같은데 관계가 없어요. add_relation으로 이어 보세요.`, t.physical, c.physical);
    }
  }
  for (const r of d.relations) {
    const p = d.tables.find((x) => x.id === r.from), c = d.tables.find((x) => x.id === r.to);
    if (!p || !c) continue;
    for (const pair of r.cols) {
      const pc = p.columns.find((x) => x.id === pair.parent), cc = c.columns.find((x) => x.id === pair.child);
      if (!pc || !cc) { add('error', `${p.physical} → ${c.physical} 관계의 키 컬럼이 비어 있어요.`, c.physical); continue; }
      if (baseType(typeOf(pc)) !== baseType(typeOf(cc))) add('error', `외래키 ${cc.physical}(${typeOf(cc)})와 ${p.physical}.${pc.physical}(${typeOf(pc)})의 타입이 달라요.`, c.physical, cc.physical);
      if (r.identifying && !cc.pk) add('warn', `식별 관계인데 ${cc.physical}이(가) PK가 아니에요.`, c.physical, cc.physical);
      if (/^(o-|1)/.test(r.card || '') && !cc.nn) add('warn', `필수 관계(${r.card})인데 ${cc.physical}이(가) NOT NULL이 아니에요.`, c.physical, cc.physical);
    }
  }
  const styles = new Map();
  for (const t of d.tables) for (const n of [t.physical, ...t.columns.map((c) => c.physical)]) { const k = style(n); if (k !== 'other') styles.set(k, (styles.get(k) || 0) + 1); }
  if (styles.size > 1) add('info', `이름 짓는 방식이 섞여 있어요 (${[...styles].map(([k, n]) => `${{ snake: 'snake_case', camel: 'camelCase', upper: 'UPPER_CASE', pascal: 'PascalCase' }[k]} ${n}개`).join(', ')}). 하나로 맞추면 읽기 쉬워요.`);
  // what the SQL checks add (constraint names, keys, CHECK, indexes, defaults, cycles …)
  const SAME = new Set(['table_duplicate', 'column_duplicate', 'no_pk', 'no_columns', 'type_missing', 'type_length', 'fk_type', 'fk_nullable']);
  for (const x of checkSchema(d)) if (!SAME.has(x.code)) out.push({ level: x.level, ...(x.table ? { table: x.table } : {}), ...(x.column ? { column: x.column } : {}), message: x.message });
  const order = { error: 0, warn: 1, info: 2 };
  out.sort((a, b) => order[a.level] - order[b.level]);
  const count = (l) => out.filter((x) => x.level === l).length;
  // the design review: normal forms, repeated data, missing relations, cardinality, personal data …
  const design = designReview(d).map((x) => ({ category: REVIEW_CAT[x.category], level: x.level, ...(x.table ? { table: x.table } : {}), ...(x.column ? { column: x.column } : {}), message: x.message, why: x.why, confirm: x.confirm, ...(x.fix ? { fix: x.fix } : {}) }));
  return { erd_id: id, name: d.name, summary: { errors: count('error'), warnings: count('warn'), notes: count('info'), design_points: design.length, tables: d.tables.length, relations: d.relations.length }, issues: out, design,
    ...(design.length ? { design_note: '설계 검토(design)는 이름과 키 구성으로 추정한 것이에요. 각 항목의 confirm을 학생에게 물어 업무 규칙에 맞는지 확인한 뒤 고치세요.' } : {}) };
}

// ---------------------------------------------------------------- study tools
export async function checkRequirements(server, s, id, text) {
  const e = await loadErd(server, s, id);
  let req = typeof text === 'string' && text.trim() ? text : e.d.settings?.requirements || '';
  if (!req.trim()) fail('요구사항이 없어요. text에 요구사항을 한 줄에 하나씩 넣어 주세요.');
  const r = matchRequirements(e.d, req);
  let saved = null;
  if (typeof text === 'string' && text.trim() && text !== (e.d.settings?.requirements || '')) {
    const pre = JSON.stringify(e.d);
    e.d.settings = { ...e.d.settings, requirements: text.slice(0, 20000) };
    saved = await commit(server, s, e, pre, 'AI 요구사항 저장');
  }
  return { erd_id: id, total: r.total, done: r.done, partial: r.partial, missing: r.missing, ...(r.unknown ? { unknown: r.unknown } : {}),
    items: r.items.map((x) => ({ no: x.no, requirement: x.text, result: REQ_STATUS[x.status], tables: x.tables, columns: x.columns, why: x.why, ...(x.missing.length ? { not_found: x.missing } : {}) })),
    note: `${r.note} 미반영·부분 반영 항목은 학생과 함께 테이블·컬럼을 더할지 정하세요.`, ...(saved ? { requirements_saved: true } : {}) };
}

export function dummyData(e, { rows = 10, tables = null, dialect = null, date_from, date_to, seed } = {}) {
  const d = e.d;
  const counts = {};
  let only = null;
  if (tables && typeof tables === 'object') {
    only = new Set();
    for (const [name, n] of Object.entries(tables)) { const t = needTable(d, name); counts[t.id] = Number(n) || 0; only.add(t.id); }
    // the parents of the chosen tables come along so the keys point at rows
    for (let grew = true; grew;) { grew = false; for (const r of d.relations) if (only.has(r.to) && !only.has(r.from)) { only.add(r.from); grew = true; } }
  }
  const dl = dialect || d.settings?.dialect || 'mysql';
  const r = generateDummy(d, { dialect: dl, rows: Math.max(0, Math.min(200, Number(rows) || 10)), counts, tables: only, from: date_from || '2024-01-01', to: date_to || '2024-12-31', seed: Number(seed) || 1 });
  return { dialect: dl, order: r.order, rows: r.rows, notes: r.notes, sql: r.sql };
}

export function learnSql(e, { kind = 'join', tables = [], join = 'inner', dialect = null, relation = null, error = '' } = {}) {
  const d = e.d;
  const dl = dialect || d.settings?.dialect || 'mysql';
  if (kind === 'join') {
    const ids = (tables || []).map((n) => needTable(d, n).id);
    if (ids.length < 2) fail('tables에 조인할 테이블을 두 개 이상 주세요.');
    const r = joinSql(d, ids, { kind: join === 'left' ? 'left' : 'inner', dialect: dl });
    return { kind, join, dialect: dl, sql: r.sql, explain: r.explain };
  }
  if (kind === 'crud') {
    const t = needTable(d, (tables || [])[0]);
    const r = crudSql(d, t.id, { dialect: dl });
    return { kind, table: t.physical, dialect: dl, sql: r.sql, explain: r.explain };
  }
  if (kind === 'relation') {
    let rels = d.relations;
    if (relation) rels = rels.filter((r) => r.id === relation || r.name === relation);
    else if (tables?.length) { const ids = new Set(tables.map((n) => needTable(d, n).id)); rels = rels.filter((r) => ids.has(r.from) && ids.has(r.to)); }
    if (!rels.length) fail('그 관계를 찾지 못했어요. tables에 부모와 자식 테이블을 주거나 relation에 관계 id·이름을 주세요.');
    return { kind, relations: rels.slice(0, 10).map((r) => ({ relation: `${d.tables.find((t) => t.id === r.from)?.physical} → ${d.tables.find((t) => t.id === r.to)?.physical}`, explain: explainRelation(d, r) })) };
  }
  if (kind === 'error') {
    const r = explainError(d, error);
    if (!r) fail('error에 오류 메시지를 넣어 주세요.');
    return { kind, ...r };
  }
  fail('kind는 join, crud, relation, error 중 하나예요.');
}

export function dictionary(e, { format = 'markdown', parts = null, dialect = null } = {}) {
  const keys = DOC_PARTS.map(([k]) => k);
  const pick = Array.isArray(parts) && parts.length ? parts.filter((k) => keys.includes(k)) : keys;
  const dl = dialect || e.d.settings?.dialect || 'mysql';
  if (format === 'csv') return { format, files: docsCsv(e.d, pick, dl).map((f) => ({ name: f.name, csv: f.data.replace(/^\ufeff/, '') })) };
  return { format: 'markdown', document: docsMarkdown(e.d, pick, dl) };
}

// ---------------------------------------------------------------- copy, delete, export
// would the DDL run? the checks for one DBMS, the constraint names it would use, and what it leaves out
export function validateSql(e, id, dialect) {
  const { d } = e;
  const dl = DIALECTS_ALL.includes(dialect) ? dialect : d.settings?.dialect || 'mysql';
  const issues = checkSchema(d, dl);
  const sum = checkSummary(issues);
  const sql = exportSql(d, dl);
  const left = sql.split('\n').filter((l) => l.startsWith('--   ')).map((l) => l.slice(5));
  const N = constraintNames(d, dl);
  return {
    erd_id: id, name: d.name, dialect: dl, runnable: sum.errors === 0,
    summary: { ...sum, tables: d.tables.length, relations: d.relations.length,
      checks: d.tables.reduce((n, t) => n + (t.checks?.length || 0), 0), uniques: d.tables.reduce((n, t) => n + (t.uniques?.length || 0), 0), indexes: d.tables.reduce((n, t) => n + (t.indexes?.length || 0), 0) },
    issues, ...(left.length ? { left_out: left } : {}),
    foreign_keys: d.relations.map((r) => N.fk.get(r.id)).filter(Boolean),
    note: '정적 검사예요. 실제 데이터베이스에서 실행해 본 결과는 아니에요.',
  };
}

// foreign keys that no longer match the key they copy; with apply, fix the chosen ones
export async function syncForeignKeys(server, s, id, { apply = false, include_roles = false, columns = null } = {}) {
  const e = await loadErd(server, s, id);
  const plan = fkSyncPlan(e.d, { roles: true });
  const want = Array.isArray(columns) && columns.length ? new Set(columns.map((x) => String(x).toLowerCase())) : null;
  const pick = plan.filter((it) => !it.kept && (want ? want.has(`${it.table}.${it.column}`.toLowerCase()) || want.has(it.column.toLowerCase()) : it.on || (include_roles && it.role)));
  const view = (it) => ({ column: `${it.table}.${it.column}`, field: it.field, from: it.from, to: it.to, parent: it.parent, ...(it.role ? { role_name: true } : {}), ...(it.kept ? { excluded_relation: true } : {}) });
  if (!apply) return { erd_id: id, apply: false, would_change: pick.map(view), not_chosen: plan.filter((it) => !pick.includes(it)).map(view),
    note: '역할 이름(부모 PK와 컬럼 이름이 다른 외래키)은 기본으로 빼요. 바꾸려면 columns에 "테이블.컬럼"을 주세요. apply: true로 실행합니다.' };
  if (!pick.length) return { erd_id: id, changed: 0 };
  const pre = JSON.stringify(e.d);
  const n = applyFkSync(e.d, pick);
  return { erd_id: id, changed: n, items: pick.map(view), saved: await commit(server, s, e, pre, 'AI 참조키 맞추기') };
}

export async function copyErd(server, s, id, to, name) {
  const e = await loadErd(server, s, id);
  const e2 = await createErd(server, s, String(name || `${e.d.name || '이름 없는 ERD'} 복사`), to === 'group' ? 'group' : 'mine');
  const d = JSON.parse(JSON.stringify(e.d));
  d.name = e2.d.name;
  e2.d = Object.assign(blank(), d);
  await saveErd(server, s, e2);
  return { erd_id: e2.id, name: e2.d.name, where: e2.where, tables: d.tables.length };
}

export async function deleteErd(server, s, id, confirmName) {
  if (s.locked) fail('수업이 잠겨 있어 지금은 지울 수 없어요.');
  const e = await loadErd(server, s, id);
  if (String(confirmName ?? '').trim() !== String(e.d.name || '').trim()) fail(`지우려면 confirm_name에 ERD 이름 "${e.d.name}"을(를) 정확히 넣어야 해요. 학생에게 정말 지울지 먼저 물어보세요.`);
  // My ERD: its owner; a group ERD: only the student who made it (the server checks this)
  await server.rpc('erd_delete', { p_token: s.token, p_path: e.base });
  await server.announce(s, [e.base]);
  return { deleted: e.d.name, erd_id: id, where: e.where };
}

export const FORMATS = ['mongo_schema', 'mongoose', 'mongo_examples', 'typescript'];
export function exportCode(e, format) {
  switch (format) {
    case 'mongo_schema': return mongoShell(e.d);
    case 'mongoose': return mongoose(e.d);
    case 'mongo_examples': return mongoExamples(e.d);
    case 'typescript': return typescript(e.d);
    default: return fail(`format은 ${FORMATS.join(', ')} 중 하나예요. SQL은 export_sql을 쓰세요.`);
  }
}
