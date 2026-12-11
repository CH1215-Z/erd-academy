// MongoDB export: every table is a collection, every column a field. A relation is a reference
// (the FK stays a field pointing at the parent's _id) unless it is marked `mongo: 'embed'`,
// in which case the child table lives inside the parent document: an array for "many"
// cardinalities, a sub-document for "one". Output: a mongosh script with $jsonSchema
// validators and indexes, Mongoose schemas, or one example document per collection.
import { colType, CARDS } from './render.js';

const SINGLE = new Set(['zeroOne', 'exactlyOne', 'one']);
const REQUIRED_CHILD = new Set(['oneMany', 'exactlyOne', 'one']);

const pascal = (s) => String(s).replace(/(^|[^A-Za-z0-9]+)([A-Za-z0-9])/g, (_, a, b) => b.toUpperCase()).replace(/^[0-9]/, '_$&') || 'Doc';
export function singular(s) {
  const w = String(s);
  if (/ies$/i.test(w)) return w.slice(0, -3) + 'y';
  if (/(ss|x|ch|sh|us)es$/i.test(w)) return w.slice(0, -2);
  if (/[^s]s$/i.test(w)) return w.slice(0, -1);
  return w;
}
const modelName = (t) => pascal(singular(t.physical));
const camel = (s) => { const p = pascal(s); return p.charAt(0).toLowerCase() + p.slice(1); };
const key = (s) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s) ? s : JSON.stringify(s));
const str = (s) => JSON.stringify(String(s));

// SQL type → { bson, mongoose, maxLength }
export function mongoType(type) {
  const t = String(type || '').toUpperCase().trim();
  const len = (t.match(/^(?:VAR)?CHAR\s*\((\d+)\)/) || t.match(/^(?:N?VARCHAR2?|NCHAR|CHARACTER VARYING)\s*\((\d+)\)/) || [])[1];
  if (/BOOL|^BIT(\(1\))?$/.test(t) || t === 'TINYINT(1)') return { bson: 'bool', mongoose: 'Boolean' };
  if (/BIGINT|INT8|BIGSERIAL/.test(t)) return { bson: 'long', mongoose: 'Number' };
  if (/INT|SERIAL/.test(t)) return { bson: 'int', mongoose: 'Number' };
  if (/DECIMAL|NUMERIC|MONEY|^NUMBER/.test(t)) return { bson: 'decimal', mongoose: 'Schema.Types.Decimal128' };
  if (/DOUBLE|FLOAT|REAL/.test(t)) return { bson: 'double', mongoose: 'Number' };
  if (/^TIME\b(?!STAMP)/.test(t)) return { bson: 'string', mongoose: 'String' };
  if (/DATE|TIME/.test(t)) return { bson: 'date', mongoose: 'Date' };
  if (/JSON/.test(t)) return { bson: 'object', mongoose: 'Schema.Types.Mixed' };
  if (/BLOB|BINARY|BYTEA|IMAGE/.test(t)) return { bson: 'binData', mongoose: 'Buffer' };
  if (/UUID|UNIQUEIDENTIFIER/.test(t)) return { bson: 'string', mongoose: 'String' };
  return { bson: 'string', mongoose: 'String', maxLength: len ? Number(len) : undefined };
}

// a column default as a JS value, or undefined when it has no Mongo meaning
function defaultOf(def, bson) {
  const v = String(def ?? '').trim();
  if (!v || /^null$/i.test(v)) return undefined;
  if (/^(CURRENT_TIMESTAMP|NOW\(\)|SYSDATE|SYSTIMESTAMP|GETDATE\(\)|CURRENT_DATE)/i.test(v)) return { now: true };
  if (bson === 'bool') return /^(1|true|'1'|b'1')$/i.test(v);
  if (['int', 'long', 'double', 'decimal'].includes(bson) && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  const q = v.match(/^'(.*)'$/s);
  return q ? q[1].replace(/''/g, "'") : v;
}

const docOf = (o) => [o.logical && o.logical !== o.physical ? o.logical : '', o.comment || ''].filter(Boolean).join(' — ');

// ---------------------------------------------------------------- model
// { collections: [doc], notes: [] }; doc = { table, name, model, fields: [field], indexes: [{keys, unique}] }
// field = { name, col?, type, required, unique, maxLength, def, ref, doc, auto, embed?: { doc, array } }
export function mongoModel(d, { idFromPk = true, only = null, refIndexes = true } = {}) {
  const T = new Map(d.tables.map((t) => [t.id, t]));
  const embedRels = d.relations.filter((r) => r.mongo === 'embed' && r.from !== r.to && T.has(r.from) && T.has(r.to));
  const embedded = new Set(embedRels.map((r) => r.to));
  const notes = [];
  // which column of a table became its _id (single PK only)
  const idCol = new Map();
  for (const t of d.tables) {
    const pks = t.columns.filter((c) => c.pk);
    if (idFromPk && pks.length === 1) idCol.set(t.id, pks[0].id);
  }
  const fkPair = new Map(); // child column id → { rel, parentTable, parentCol }
  for (const r of d.relations) {
    if (r.mongo === 'embed' || !T.has(r.from)) continue;
    const p = T.get(r.from);
    if (r.cols.length === 1) {
      const pc = p.columns.find((c) => c.id === r.cols[0].parent);
      if (pc) fkPair.set(r.cols[0].child, { rel: r, parent: p, parentCol: pc });
    }
  }

  function fieldsOf(t, { asEmbedded, dropCols, path, prefix = '' }) {
    const fields = [];
    const indexes = [];
    const used = new Set();
    const pks = t.columns.filter((c) => c.pk);
    const idc = !asEmbedded ? idCol.get(t.id) : null;
    if (!asEmbedded && !idc) {
      fields.push({ name: '_id', type: { bson: 'objectId', mongoose: 'Schema.Types.ObjectId' }, required: true, auto: true, doc: '' });
      if (pks.length > 1) indexes.push({ keys: pks.filter((c) => !dropCols.has(c.id)).map((c) => c.physical), unique: true, why: 'PK' });
    }
    used.add('_id');
    for (const c of t.columns) {
      if (dropCols.has(c.id)) continue;
      const type = mongoType(colType(d, c));
      const isId = c.id === idc;
      const name = isId ? '_id' : c.physical;
      if (!isId && used.has(name)) continue;
      used.add(name);
      const f = { name, col: c, type, required: !!(c.nn || c.pk), unique: !!c.uq && !isId, maxLength: type.maxLength, def: defaultOf(c.def, type.bson), doc: docOf(c), ai: !!c.ai };
      const fk = fkPair.get(c.id);
      if (fk) {
        f.ref = { model: modelName(fk.parent), collection: fk.parent.physical, toId: idCol.get(fk.parent.id) === fk.parentCol.id, embeddedParent: embedded.has(fk.parent.id) };
        if (refIndexes && !f.unique) indexes.push({ keys: [prefix + name], unique: false, why: `→ ${fk.parent.physical}` });
      }
      if (isId && f.doc) f.doc = `${c.physical} · ${f.doc}`; else if (isId) f.doc = c.physical;
      fields.push(f);
      if (f.unique && !asEmbedded) indexes.push({ keys: [name], unique: true, why: 'UQ' });
    }
    for (const r of embedRels.filter((x) => x.from === t.id)) {
      const child = T.get(r.to);
      if (path.includes(child.id)) { notes.push(`${t.physical} ↔ ${child.physical}: 내장이 순환해서 한쪽은 건너뛰었습니다.`); continue; }
      const card = CARDS[r.card] || CARDS['z-n'];
      const array = !SINGLE.has(card.child);
      let name = array ? child.physical : singular(child.physical);
      while (used.has(name)) name += '_';
      used.add(name);
      const sub = fieldsOf(child, { asEmbedded: true, dropCols: new Set(r.cols.map((p) => p.child)), path: [...path, child.id], prefix: `${prefix}${name}.` });
      indexes.push(...sub.indexes);
      fields.push({ name, embed: { table: child, model: modelName(child), fields: sub.fields, array }, required: REQUIRED_CHILD.has(card.child), doc: docOf(child) });
    }
    return { fields, indexes };
  }

  const collections = [];
  for (const t of d.tables) {
    if (only && !only.has(t.id)) continue;
    if (embedded.has(t.id)) continue;
    const { fields, indexes } = fieldsOf(t, { asEmbedded: false, dropCols: new Set(), path: [t.id] });
    collections.push({ table: t, name: t.physical, model: modelName(t), doc: docOf(t), fields, indexes });
  }
  if (d.tables.some((t) => t.columns.some((c) => c.ai))) notes.push('AUTO_INCREMENT는 MongoDB에 없습니다. 번호가 필요하면 카운터 컬렉션을 쓰거나 ObjectId를 쓰세요.');
  return { collections, notes, embedded };
}

// ---------------------------------------------------------------- $jsonSchema (mongosh)
// mongosh stores a plain 1 as a double, so integer columns accept any number type
const NUMERIC = new Set(['int', 'long', 'double', 'decimal']);
const schemaType = (b) => (NUMERIC.has(b) ? 'number' : b);

// short objects and arrays stay on one line; js: unquoted keys (mongosh), else strict JSON
function flat(v, js) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  const k = (x) => (js ? key(x) : JSON.stringify(x));
  if (Array.isArray(v)) return `[${v.map((x) => flat(x, js)).join(', ')}]`;
  const e = Object.entries(v);
  return e.length ? `{ ${e.map(([a, x]) => `${k(a)}: ${flat(x, js)}`).join(', ')} }` : '{}';
}
export function pretty(v, { js = true } = {}, ind = '') {
  const one = flat(v, js);
  if (one.length + ind.length <= 96 || v === null || typeof v !== 'object') return one;
  const next = ind + '  ';
  const k = (x) => (js ? key(x) : JSON.stringify(x));
  if (Array.isArray(v)) return `[\n${v.map((x) => next + pretty(x, { js }, next)).join(',\n')}\n${ind}]`;
  return `{\n${Object.entries(v).map(([a, x]) => `${next}${k(a)}: ${pretty(x, { js }, next)}`).join(',\n')}\n${ind}}`;
}

function jsonSchemaOf(fields, { comments }) {
  const props = {};
  const required = [];
  for (const f of fields) {
    let s;
    if (f.embed) {
      const inner = jsonSchemaOf(f.embed.fields, { comments });
      s = f.embed.array ? { bsonType: 'array', items: inner } : inner;
      if (!f.required) s = { ...s, bsonType: [s.bsonType, 'null'] };
    } else {
      const bt = schemaType(f.type.bson);
      s = { bsonType: f.required ? bt : [bt, 'null'] };
      if (f.maxLength) s.maxLength = f.maxLength;
    }
    if (comments && f.doc) s.description = f.doc;
    props[f.name] = s;
    if (f.required) required.push(f.name);
  }
  const o = { bsonType: 'object' };
  if (required.length) o.required = required;
  o.properties = props;
  return o;
}

export function mongoShell(d, opts = {}) {
  const { comments = true } = opts;
  const m = mongoModel(d, opts);
  const out = [`// ${d.name || 'diagram'} — MongoDB 컬렉션 ${m.collections.length}개 ($jsonSchema 검증, mongosh에서 실행)`,
    '// 숫자 컬럼은 bsonType "number"(int·long·double·decimal 모두 허용)로 검사합니다.'];
  for (const n of m.notes) out.push(`// 참고: ${n}`);
  out.push('');
  for (const c of m.collections) {
    if (comments && c.doc) out.push(`// ${c.doc}`);
    const schema = { ...(comments && c.doc ? { title: c.doc } : {}), ...jsonSchemaOf(c.fields, { comments }) };
    const body = pretty({ validator: { $jsonSchema: schema }, validationLevel: 'strict', validationAction: 'error' });
    out.push(`db.createCollection(${str(c.name)}, ${body});`);
    for (const ix of c.indexes) {
      const keys = `{ ${ix.keys.map((k) => `${key(k)}: 1`).join(', ')} }`;
      out.push(`db.getCollection(${str(c.name)}).createIndex(${keys}${ix.unique ? ', { unique: true }' : ''});${ix.why && !ix.unique ? `  // ${ix.why}` : ''}`);
    }
    out.push('');
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- Mongoose
function mongooseField(f, ind, schemaVar) {
  const note = [f.doc ? f.doc.replace(/\n/g, ' ') : '', f.ai ? 'AUTO_INCREMENT 없음: 번호는 직접 매겨야 합니다' : ''].filter(Boolean).join(' · ');
  const comment = note ? `  // ${note}` : '';
  if (f.embed) {
    const v = schemaVar(f.embed);
    const t = f.embed.array ? `[${v}]` : v;
    return `${ind}${key(f.name)}: ${f.required ? `{ type: ${t}, required: true }` : t},${comment}`;
  }
  const parts = [`type: ${f.type.mongoose}`];
  if (f.ref && f.ref.toId && !f.ref.embeddedParent) parts.push(`ref: ${str(f.ref.model)}`);
  if (f.required && !f.auto) parts.push('required: true');
  if (f.unique) parts.push('unique: true');
  if (f.maxLength) parts.push(`maxlength: ${f.maxLength}`);
  if (f.def !== undefined) parts.push(`default: ${f.def && f.def.now ? 'Date.now' : JSON.stringify(f.def)}`);
  return `${ind}${key(f.name)}: { ${parts.join(', ')} },${comment}`;
}

export function mongoose(d, opts = {}) {
  const m = mongoModel(d, opts);
  const out = [`// ${d.name || 'diagram'} — Mongoose 스키마 (컬렉션 ${m.collections.length}개)`];
  for (const n of m.notes) out.push(`// 참고: ${n}`);
  out.push("const mongoose = require('mongoose');", 'const { Schema } = mongoose;', '');
  const defined = new Map();
  const taken = new Set();
  // embedded schemas are written first, children before parents
  const schemaVar = (e) => {
    const sig = `${e.table.id}:${e.fields.map((f) => f.name).join(',')}`;
    if (defined.has(sig)) return defined.get(sig);
    let v = `${camel(e.model)}Schema`;
    while (taken.has(v)) v = v.replace(/Schema$/, '_Schema');
    taken.add(v);
    defined.set(sig, v);
    const lines = e.fields.map((f) => mongooseField(f, '  ', schemaVar));
    out.push(`// 내장 문서: ${e.table.physical}${e.table.logical && e.table.logical !== e.table.physical ? ` (${e.table.logical})` : ''}`);
    out.push(`const ${v} = new Schema({`, ...lines, '});', '');
    return v;
  };
  const models = [];
  for (const c of m.collections) {
    const fields = c.fields.filter((f) => !(f.name === '_id' && f.auto));
    const lines = fields.map((f) => mongooseField(f, '  ', schemaVar));
    let v = `${camel(c.model)}Schema`;
    while (taken.has(v)) v = v.replace(/Schema$/, '_Schema');
    taken.add(v);
    if (c.doc) out.push(`// ${c.doc}`);
    out.push(`const ${v} = new Schema({`, ...lines, `}, { collection: ${str(c.name)} });`);
    for (const ix of c.indexes.filter((x) => x.keys.length > 1)) out.push(`${v}.index({ ${ix.keys.map((k) => `${key(k)}: 1`).join(', ')} }${ix.unique ? ', { unique: true }' : ''});`);
    for (const ix of c.indexes.filter((x) => x.keys.length === 1 && !x.unique)) out.push(`${v}.index({ ${key(ix.keys[0])}: 1 });${ix.why ? `  // ${ix.why}` : ''}`);
    let mn = c.model;
    while (models.includes(mn)) mn += '_';
    models.push(mn);
    out.push(`const ${mn} = mongoose.model(${str(mn)}, ${v});`, '');
  }
  out.push(`module.exports = { ${models.join(', ')} };`, '');
  return out.join('\n');
}

// ---------------------------------------------------------------- example documents
function sample(f) {
  const b = f.type.bson;
  const n = f.name.toLowerCase();
  if (b === 'objectId') return { $oid: '665f1c2e9b1e8a3d4c5b6a70' };
  if (f.def !== undefined) return f.def && f.def.now ? { $date: '2026-01-01T09:00:00Z' } : f.def;
  if (b === 'int' || b === 'long') return 1;
  if (b === 'double') return 1.5;
  if (b === 'decimal') return { $numberDecimal: '1000.00' };
  if (b === 'bool') return true;
  if (b === 'date') return { $date: '2026-01-01T09:00:00Z' };
  if (b === 'binData') return { $binary: { base64: '', subType: '00' } };
  if (b === 'object') return {};
  if (/mail/.test(n)) return 'user@example.com';
  if (/phone|tel/.test(n)) return '010-0000-0000';
  return f.col?.logical && f.col.logical !== f.col.physical ? f.col.logical : f.name;
}
function docSample(fields) {
  const o = {};
  for (const f of fields) {
    if (f.embed) { const one = docSample(f.embed.fields); o[f.name] = f.embed.array ? [one] : one; }
    else o[f.name] = sample(f);
  }
  return o;
}
export function mongoExamples(d, opts = {}) {
  const m = mongoModel(d, opts);
  const out = [`// ${d.name || 'diagram'} — 컬렉션마다 문서 모양 예시 (Extended JSON, 값은 자리표시)`, ''];
  for (const c of m.collections) {
    out.push(`// ${c.name}${c.doc ? ` — ${c.doc}` : ''}`, pretty(docSample(c.fields), { js: false }), '');
  }
  return out.join('\n');
}
