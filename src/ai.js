// Drawing with AI. Each person uses their own API key (kept in their browser) for
// Google Gemini, OpenAI or Anthropic, or copies the request into whatever AI chat they
// already pay for and pastes the answer back. The model answers with a JSON change set
// that the editor applies as one undoable step.
import { KINDS, LINK_PRESETS, MSG_KINDS } from './shapes.js';

export const PROVIDERS = {
  gemini: { label: 'Google Gemini', keyHelp: 'aistudio.google.com 에서 API 키 발급 (무료 사용량 있음)', keyUrl: 'https://aistudio.google.com/apikey', prefer: [/flash/i, /pro/i] },
  openai: { label: 'OpenAI (ChatGPT API)', keyHelp: 'platform.openai.com 에서 API 키 발급 (ChatGPT Plus 구독과 별도, 사용량만큼 요금)', keyUrl: 'https://platform.openai.com/api-keys', prefer: [/^gpt-.*mini/i, /^gpt-/i] },
  anthropic: { label: 'Anthropic (Claude API)', keyHelp: 'console.anthropic.com 에서 API 키 발급 (Claude 구독과 별도, 사용량만큼 요금)', keyUrl: 'https://console.anthropic.com/settings/keys', prefer: [/sonnet/i, /haiku/i] },
};

const CARDS_TXT = 'z-n (0..N), oz-n (0..1 : 0..N), z-1 (0..1), o-n (1..N), o-1 (1..1), n (N), 1 (1)';

export function systemPrompt() {
  const kinds = Object.entries(KINDS).map(([k, v]) => `${k}(${v.label})`).join(', ');
  return `You edit diagrams in a Korean diagram editor (ERD, flowchart, UML, sequence, architecture).
Reply with ONE JSON object and nothing else:
{"summary":"한국어 한두 문장으로 한 일","upsert":{"tables":[],"relations":[],"shapes":[],"links":[],"msgs":[],"memos":[]},"remove":{"tables":[],"relations":[],"shapes":[],"links":[],"msgs":[],"memos":[]}}
Rules:
- upsert holds whole objects to add or replace; reuse an existing id to change that object, a new short unique id (e.g. "ai_t1") to add one. remove holds ids to delete.
- When you change a table, send the WHOLE table with ALL its columns (existing column ids kept).
- table: {"id","logical":"한글 논리명","physical":"snake_case","comment","x","y","columns":[{"id","logical","physical","type":"BIGINT|VARCHAR(100)|INT|DECIMAL(10,2)|DATETIME|DATE|TEXT|BOOLEAN|...","pk":bool,"nn":bool,"uq":bool,"ai":bool,"def":"","comment":""}]}
- relation (foreign key) from parent to child: {"id","from":parentTableId,"to":childTableId,"card":one of ${CARDS_TXT},"identifying":bool,"cols":[{"parent":parentPkColumnId,"child":childFkColumnId}]}. The child FK column must exist in the child table (add it). identifying=true only if the FK column is also part of the child's PK.
- shape: {"id","kind","text","x","y","w","h"} kind is one of: ${kinds}. class/interface/enum also have "attrs" and "methods" (one per line, e.g. "- id: Long"). swimlane has "lanes":["고객","직원"]. icon has "icon" (Material icon name).
- link between shapes: {"id","from":shapeId,"to":shapeId,"label":"","preset":one of ${Object.keys(LINK_PRESETS).join(', ')}}.
- sequence message between lifelines: {"id","from":lifelineId,"to":lifelineId,"label","kind":one of ${Object.keys(MSG_KINDS).join(', ')},"y":pixels below the lifeline top (60, 100, 140 …)}.
- memo: {"id","text","x","y"}.
- Positions are canvas pixels; leave x,y out to let the editor place new things. Keep ~80px gaps; tables are about 300px wide.
- Write names and labels in Korean unless the user writes in another language; physical names in English snake_case.
- Only include what changes. If the request is unclear, do the most reasonable small thing and say so in summary.`;
}

// the current diagram, small enough to send
export function compactDiagram(D) {
  const pick = (o, keys) => { const r = {}; for (const k of keys) if (o[k] !== undefined && o[k] !== '' && o[k] !== false) r[k] = o[k]; return r; };
  const out = {
    name: D.name,
    tables: D.tables.map((t) => ({ ...pick(t, ['id', 'logical', 'physical', 'comment', 'x', 'y']), columns: t.columns.map((c) => pick(c, ['id', 'logical', 'physical', 'type', 'pk', 'nn', 'uq', 'ai', 'def', 'comment'])) })),
    relations: D.relations.map((r) => pick(r, ['id', 'from', 'to', 'card', 'identifying', 'cols'])),
    shapes: (D.shapes || []).map((s) => pick(s, ['id', 'kind', 'text', 'x', 'y', 'w', 'h', 'attrs', 'methods', 'lanes', 'icon'])),
    links: (D.links || []).map((l) => pick(l, ['id', 'from', 'to', 'label'])),
    msgs: (D.msgs || []).map((m) => pick(m, ['id', 'from', 'to', 'label', 'kind', 'y'])),
    memos: D.memos.map((m) => pick(m, ['id', 'text', 'x', 'y'])),
  };
  let s = JSON.stringify(out);
  if (s.length > 90000) {
    // very large diagrams: names and keys only
    out.tables = D.tables.map((t) => ({ id: t.id, physical: t.physical, logical: t.logical, columns: t.columns.filter((c) => c.pk).map((c) => ({ id: c.id, physical: c.physical, pk: true })) }));
    out.note = 'Large diagram: only table names and key columns are listed.';
    s = JSON.stringify(out);
  }
  return s;
}

export function userPrompt(D, request) {
  return `현재 다이어그램(JSON):\n${compactDiagram(D)}\n\n요청:\n${request}`;
}

export function parseAnswer(text) {
  const t = String(text || '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('AI 응답에서 JSON을 찾지 못했습니다.');
  const j = JSON.parse(t.slice(a, b + 1));
  if (!j || typeof j !== 'object') throw new Error('AI 응답 형식이 맞지 않습니다.');
  j.upsert ||= {}; j.remove ||= {};
  return j;
}

async function check(res) {
  if (res.ok) return res.json();
  let msg = `${res.status}`;
  try { const j = await res.json(); msg = j.error?.message || j.error?.type || j.message || msg; } catch { /* not JSON */ }
  const badKey = /api key|api_key|invalid.*key|unauthori/i.test(msg);
  const why = res.status === 401 || res.status === 403 || badKey ? 'API 키가 맞지 않거나 권한이 없습니다.' : res.status === 429 ? '사용량 한도에 걸렸습니다 (요금제나 무료 한도 확인).' : res.status === 404 ? '모델 이름을 찾을 수 없습니다.' : '요청이 거절되었습니다.';
  throw new Error(`${why} (${msg})`);
}

export async function listModels(provider, key) {
  if (provider === 'gemini') {
    const j = await check(await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(key)}`));
    return (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, '')).filter((n) => /gemini/i.test(n) && !/embed|vision|tts|image|audio|live/i.test(n));
  }
  if (provider === 'openai') {
    const j = await check(await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } }));
    return (j.data || []).map((m) => m.id).filter((n) => /^(gpt|o\d|chatgpt)/i.test(n) && !/audio|realtime|transcribe|tts|image|search|instruct/i.test(n)).sort().reverse();
  }
  const j = await check(await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } }));
  return (j.data || []).map((m) => m.id);
}

export function pickModel(provider, models) {
  for (const re of PROVIDERS[provider].prefer) { const m = models.find((x) => re.test(x)); if (m) return m; }
  return models[0] || '';
}

export async function ask(provider, key, model, sys, user, signal) {
  if (provider === 'gemini') {
    const j = await check(await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.3 } }),
    }));
    return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  }
  if (provider === 'openai') {
    const j = await check(await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], response_format: { type: 'json_object' } }),
    }));
    return j.choices?.[0]?.message?.content || '';
  }
  const j = await check(await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model, max_tokens: 16000, system: sys, messages: [{ role: 'user', content: user }] }),
  }));
  return (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
}
