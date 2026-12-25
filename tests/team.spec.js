import { test, expect } from '@playwright/test';

// Simulate the classroom RPC store and Supabase Realtime for isolated browser contexts.
// No test traffic reaches a real class.
function classroom({ drop = () => false, omitPresence = false, onTrack = () => {}, delay = () => 0, seen = () => {}, stored = new Map() } = {}) {
  const docs = stored;
  // one entry per joined channel: a socket joins the class channel and one per team
  const peers = new Map(); // socket -> Map(topic -> { key, send, meta })
  let revision = 0;
  const joins = () => [...peers].flatMap(([socket, chans]) => [...chans].map(([topic, c]) => ({ socket, topic, ...c })));
  function sync() {
    for (const topic of new Set(joins().map(j => j.topic))) {
      const here = joins().filter(j => j.topic === topic);
      const state = {};
      for (const { key, meta } of here) if (meta && key) state[key] = { metas: [meta] };
      for (const { send } of here) send('presence_state', omitPresence ? {} : state);
    }
  }
  return async (page, nick, path = '/?id=schoolSample00001') => {
    await page.route('**/*.supabase.co/**', async route => {
      // a message sent before its channel has joined goes over HTTP: hand it to the channel's sockets
      if (route.request().url().endsWith('/api/broadcast')) {
        for (const m of route.request().postDataJSON().messages || []) {
          seen('realtime:' + m.topic, m.event, m.payload);
          if (drop(m.payload)) continue;
          for (const peer of joins().filter(j => j.topic === 'realtime:' + m.topic)) peer.send('broadcast', { type: 'broadcast', event: m.event, payload: m.payload });
        }
        return route.fulfill({ status: 202, contentType: 'application/json', body: '{}' });
      }
      const { p_path: key, p_parent: parent, p_data: data, p_team: team, p_prev: prev } = route.request().postDataJSON();
      const wait = route.request().url().endsWith('/doc_set') ? delay(key) : 0;
      if (wait) await new Promise(r => setTimeout(r, wait));
      let result = null;
      switch (route.request().url().split('/').pop()) {
        case 'class_info':
        case 'login': result = { nick, class: '데이터 수업', token: 'mock', room: 'test' }; break;
        case 'doc_get': result = docs.get(key) ?? null; break;
        // like the server: a write that started from an older version comes back with the current one
        case 'doc_set':
          if (prev != null && docs.has(key) && docs.get(key).rev !== prev) result = docs.get(key);
          else docs.set(key, data);
          break;
        case 'doc_delete': docs.delete(key); break;
        case 'team_room': result = 'room-' + team; break;
        case 'doc_list':
          result = [...docs].filter(([k]) => k.slice(0, k.lastIndexOf('/')) === parent)
            .map(([path, data]) => ({ path, data }));
          break;
      }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(result) });
    });
    await page.routeWebSocket('**/*.supabase.co/**', socket => {
      socket.onClose(() => { peers.delete(socket); sync(); });
      socket.onMessage(raw => {
        // Supabase encodes outgoing user broadcasts with a seven-byte header.
        if (Buffer.isBuffer(raw)) {
          const at = 7 + raw[1] + raw[2], topic = raw.toString('utf8', at, at + raw[3]);
          const start = at + raw[3];
          const event = raw.toString('utf8', start, start + raw[4]);
          const payload = JSON.parse(raw.subarray(start + raw[4] + raw[5]).toString());
          seen(topic, event, payload);
          if (drop(payload)) return;
          for (const peer of joins().filter(j => j.topic === topic)) {
            if (peer.socket === socket) continue;
            const deliver = () => {
              if (peers.get(peer.socket)?.has(topic)) peer.send('broadcast', { type: 'broadcast', event, payload });
            };
            // Force both saves to complete before either editor sees the other's change.
            if (payload.path?.endsWith('~student')) setTimeout(deliver, 250);
            else deliver();
          }
          return;
        }
        const [join, ref, topic, event, data] = JSON.parse(raw);
        const send = (name, payload, id = null) => socket.send(JSON.stringify([join, id, topic, name, payload]));
        if (event === 'phx_join') {
          if (!peers.has(socket)) peers.set(socket, new Map());
          peers.get(socket).set(topic, { key: data.config?.presence?.key, send });
        }
        send('phx_reply', { status: 'ok', response: {} }, ref);
        if (event === 'presence') {
          onTrack();
          const c = peers.get(socket)?.get(topic);
          if (c) c.meta = { ...data.payload, phx_ref: String(++revision) };
          sync();
        }
      });
    });
    await page.goto(path);
    await page.fill('#jName', nick);
    await page.fill('#jPin', '1234');
    await page.click('#joinForm button');
    await expect(page.locator('.team-entry')).toBeVisible();
  };
}

test('student projects, presence, concurrent edits, invite and private copy', async ({ browser, page }) => {
  const enter = classroom();
  const other = await browser.newPage();
  const errors = [];
  for (const p of [page, other]) p.on('pageerror', e => errors.push(e.message));
  await enter(page, '지민');
  await enter(other, '민수');
  await page.click('.team-entry');
  await page.click('[data-tm=share]');
  await page.keyboard.press('Escape');
  await other.click('.team-entry');
  await other.click('[data-name="지민"]');
  await expect(other.locator('.tm-row')).toContainText('School');
  await expect(other.locator('.tm-caption').last()).toContainText('접속 중 2명');
  await other.fill('#tmSearch', '없는 프로젝트');
  await expect(other.locator('.tm-row')).toHaveCount(0);
  await other.fill('#tmSearch', 'School');
  await other.click('[data-tm=open]');
  await expect(page.locator('#teamCount')).toHaveText('2');
  const cell = (p, row) => p.locator('[data-id=student] tr').nth(row).locator('[data-f=physical]');
  await cell(page, 1).dblclick();
  await expect(other.locator('#peers')).toContainText('지민 · 학생');
  await cell(other, 1).dblclick();
  await expect(other.locator('.cell-conflict')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('같은 셀');
  await other.keyboard.press('Escape');
  await expect(page.locator('.cell-conflict')).toHaveCount(0);
  await cell(other, 2).dblclick();
  await page.fill('.inline-edit', 'full_name');
  await other.fill('.inline-edit', 'year');
  await Promise.all([page.keyboard.press('Shift+Enter'), other.keyboard.press('Shift+Enter')]);
  for (const p of [page, other]) {
    await expect(cell(p, 1)).toHaveText('full_name');
    await expect(cell(p, 2)).toHaveText('year');
  }
  // Edit a stale cell, then decline to overwrite the already received change.
  await cell(other, 1).dblclick();
  await other.fill('.inline-edit', 'local_draft');
  await cell(page, 1).dblclick();
  await page.fill('.inline-edit', 'display_name');
  await page.keyboard.press('Shift+Enter');
  await expect(cell(other, 1)).toHaveText('display_name');
  let warning = '';
  other.once('dialog', async dialog => { warning = dialog.message(); await dialog.dismiss(); });
  await other.keyboard.press('Enter');
  expect(warning).toContain('display_name');
  await expect(cell(other, 1)).toHaveText('display_name');
  await expect(other.locator('[data-id=student] tr')).toHaveCount(3);
  await other.click('.team-entry');
  await expect(other.locator('.tm-row')).toContainText('공유 · 지민');
  await other.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await other.click('[data-tm=link]');
  await expect(other.locator('#toast')).toContainText('링크를 복사');
  const link = await other.evaluate(() => navigator.clipboard.readText());
  expect(new URL(link).hash).toMatch(/^#diagram=d[a-z0-9]+$/);
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await enter(guest, '서연', link);
  await expect(guest.locator("#title")).toHaveText("School");
  await expect(cell(guest, 1)).toHaveText('display_name');
  await expect(cell(guest, 2)).toHaveText('year');
  await guest.click('.team-entry');
  await expect(guest.locator('.tm-cur')).toBeVisible();
  expect(await guest.locator('.tm-directory').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await other.click('[data-tm=copy]');
  await expect(other.locator('#title')).toContainText('(사본)');
  await expect(other.locator('#teamChip')).toContainText('내 브라우저');
  await expect(page.locator('#title')).toHaveText('School');
  await cell(other, 1).dblclick();
  await other.fill('.inline-edit', 'private_name');
  await other.keyboard.press('Shift+Enter');
  await expect(cell(other, 1)).toHaveText('private_name');
  await expect(cell(page, 1)).toHaveText('display_name');
  // the copy is kept in this browser; the example the student only looked at is not
  const copyId = new URL(other.url()).searchParams.get('id');
  await expect.poll(() => other.evaluate((k) => !!localStorage.getItem(k), `erd:d:${copyId}`)).toBe(true);
  expect(await other.evaluate(() => !!localStorage.getItem('erd:d:schoolSample00001'))).toBe(false);
  expect(errors).toEqual([]);
  await guest.close();
  await other.close();
});

test('live classroom directory follows other teams and opens the original', async ({ page, browser }) => {
  const enter = classroom();
  const visitor = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await enter(page, '지민');
  await enter(visitor, '민수');
  await visitor.click('.team-entry');
  await page.click('.team-entry');
  await page.click('.tm-directory summary');
  await page.fill('#tmTeam', '2조');
  await page.click('[data-tm=join]');
  await expect(visitor.locator('[data-tm=enter]')).toHaveCount(0);
  await page.click('[data-tm=share]');
  await expect(visitor.locator('.tm-rooms')).toContainText('School');
  await expect(visitor.locator('.tm-rooms')).toContainText('지민');
  await expect(visitor.locator('.tm-badge')).toHaveText('2조');
  await visitor.fill('#tmSearch', '3조');
  await expect(visitor.locator('[data-tm=enter]')).toHaveCount(0);
  await visitor.fill('#tmSearch', '2조');
  expect(await visitor.locator('.tm-directory').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.click('[data-tm=leave]');
  await expect(visitor.locator('[data-tm=enter]')).toHaveCount(0);
  await page.click('[data-tm=open]');
  await visitor.click('[data-tm=enter]');
  await expect(visitor.locator('#teamChip')).toContainText('2조');
  await expect(page.locator('#teamCount')).toHaveText('2');
  const cell = p => p.locator('[data-id=student] tr').nth(1).locator('[data-f=physical]');
  await cell(visitor).dblclick();
  await visitor.fill('.inline-edit', 'changed_by_visitor');
  await visitor.keyboard.press('Shift+Enter');
  await expect(cell(page)).toHaveText('changed_by_visitor');
  await visitor.click('.team-entry');
  await visitor.click('[data-tm=resume]');
  await expect(visitor.locator('.tm-directory')).toHaveCount(0);
  await visitor.close();
});


test('missed broadcasts recover on return and through automatic refresh', async ({ browser, page }) => {
  let missing = false;
  const enter = classroom({ drop: payload => missing && payload.path?.endsWith('~student') });
  const other = await browser.newPage();
  await enter(page, '진');
  await enter(other, '수');
  await page.click('.team-entry');
  await page.click('[data-tm=share]');
  await page.click('[data-tm=resume]');
  await other.click('.team-entry');
  await other.click('[data-tm=open]');
  const cell = p => p.locator('[data-id=student] tr').nth(1).locator('[data-f=physical]');
  await expect(cell(other)).toBeVisible();
  missing = true;
  for (const value of ['reconnected', 'automatic']) {
    await cell(page).dblclick();
    await page.fill('.inline-edit', value);
    const saved = page.waitForResponse(r => r.url().endsWith('/doc_set') && r.request().postDataJSON().p_path.endsWith('~student') && r.request().postData().includes(value));
    await page.keyboard.press('Shift+Enter');
    await saved;
    if (value === 'reconnected') await other.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(cell(other)).toHaveText(value, { timeout: value === 'reconnected' ? 2000 : 7500 });
  }
  await other.close();
});

test('drag previews, immediate handoff and lost final update', async ({browser,page})=>{
  let dropFinal = false;
  const enter = classroom({ drop: payload => dropFinal &&
    (payload.topic === 'mv' || payload.path?.endsWith('~student')) });
  const other=await browser.newPage();
  await enter(page,'A'); await enter(other,'B');
  await page.click('.team-entry'); await page.click('[data-tm=share]'); await page.click('[data-tm=resume]');
  await other.click('.team-entry'); await other.click('[data-tm=open]');
  await expect(page.locator('#teamCount')).toHaveText('2');
  const selector='.erd-table[data-id=student]';
  // both sides must have loaded the table before a preview of moving it can show
  await expect(page.locator(selector)).toBeVisible();
  await expect(other.locator(selector)).toBeVisible();
  const position=p=>p.locator(selector).evaluate(el=>el.style.left);
  for(const [a,b] of [[page,other],[other,page]]){
    const {x,y}=await a.locator(selector+' .t-head').boundingBox();
    const old=await position(a);
    await a.mouse.move(x+20,y+10); await a.mouse.down();
    await a.mouse.move(x+60,y+10);
    const preview=await position(a);
    expect(preview).not.toBe(old);
    const waitFor=left=>b.waitForFunction(([s,l])=>document.querySelector(s)?.style.left===l,[selector,left],{timeout:1500});
    await waitFor(preview);
    const saved=a.waitForRequest(r=>r.url().endsWith('/doc_set') && r.postDataJSON().p_path.endsWith('~student'),{timeout:1100});
    dropFinal = a === other;
    await a.mouse.move(x+100,y+10);
    await a.mouse.up();
    await waitFor(await position(a));
    await saved;
  }
  await other.close();
});

test('drag a column by its grip, sync its order and reopen the shared original', async ({page,browser}) => {
  const enter = classroom();
  const peer = await browser.newPage();
  await enter(page,'학생A');
  await enter(peer,'학생B');
  await page.click('.team-entry');
  await page.click('[data-tm=share]');
  await page.click('[data-tm=resume]');
  await peer.click('.team-entry');
  await peer.click('[data-tm=open]');
  const names = p => p.locator('.erd-table[data-id=student] td[data-f=physical]');
  await expect(names(peer)).toHaveText(['id','name','grade']);
  await names(page).last().click();
  const handle = await page.locator('.row-grip').boundingBox();
  const dest = await names(page).nth(1).boundingBox();
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);
  await page.mouse.down();
  await page.mouse.move(handle.x-50,handle.y);
  await page.mouse.move(dest.x+10,dest.y+dest.height/2,{steps:10});
  await expect(page.locator('tr.drop-before')).toContainText('name');
  await page.mouse.up();
  const result = ['id','grade','name'];
  await expect(names(page)).toHaveText(result);
  await expect(names(peer)).toHaveText(result);
  await peer.reload();
  await expect(names(peer)).toHaveText(result);
  await peer.close();
});

test('missing presence state keeps peers, cursors and moving tables visible',async ({page,browser})=>{
  let tracks = 0;
  const enter = classroom({omitPresence:true,onTrack:()=>tracks++});
  const other=await browser.newPage();
  await enter(page,'학생A'); await enter(other,'학생B');
  await page.click('.team-entry'); await page.click('[data-tm=share]'); await page.click('[data-tm=resume]');
  await other.click('.team-entry'); await other.click('[data-tm=open]');
  await expect(page.locator('#teamCount')).toHaveText('2');
  await expect(other.locator('#teamCount')).toHaveText('2');
  await other.click('.team-entry');
  await expect(other.locator('.tm-active')).toContainText('학생A');
  await other.click('[data-tm=resume]');
  const before = tracks;
  const cursor = other.locator('.rcur');
  await page.mouse.move(260,310);
  await expect(cursor).toHaveText('학생A');
  const first = await cursor.boundingBox();
  await page.mouse.move(500,310,{steps:15});
  await expect.poll(async()=> (await cursor.boundingBox()).x).toBeGreaterThan(first.x+100);
  await page.mouse.move(1,1);
  await page.mouse.move(515,315);
  await expect(cursor).toHaveCount(1);
  const table='.erd-table[data-id=student]';
  const {x,y}=await page.locator(table+' .t-head').boundingBox();
  const left=p=>p.locator(table).evaluate(el=>el.style.left);
  await page.mouse.move(x+10,y+10); await page.mouse.down();
  for(const dx of [50,100,150]){
    await page.mouse.move(x+dx,y+10);
    const expected = await left(page);
    await expect.poll(()=>left(other),{timeout:1000,intervals:[15,30,60]}).toBe(expected);
    await expect(cursor).toHaveCount(1);
  }
  await page.mouse.up();
  expect(tracks).toBe(before);
  await other.close();
});

test('a diagram opened before its title is saved keeps the sharer\'s title', async ({ browser, page }) => {
  // the sharer's title item lands well after its tables
  const enter = classroom({ delay: key => (String(key).endsWith('/items/meta') ? 1500 : 0) });
  const other = await browser.newPage();
  await enter(page, '지민');
  await enter(other, '민수');
  await page.click('.team-entry');
  await page.click('[data-tm=share]');
  await page.keyboard.press('Escape');
  await other.click('.team-entry');
  await other.click('[data-name="지민"]');
  await other.click('[data-tm=open]');
  await expect(other.locator('[data-id=student]')).toBeVisible();
  await expect(other.locator('#title')).toHaveText('School', { timeout: 8000 });
  await page.waitForTimeout(2000);
  await expect(page.locator('#title')).toHaveText('School');
  await expect(other.locator('#title')).toHaveText('School');
  await other.close();
});

// Every student changes a different column of the same table at the same moment. The store sees
// all the saves before anyone hears of the others, so each one but the first starts from an
// old version: none of the edits may be lost, on any screen or in the store.
test('four students saving one table at the same moment lose nothing', async ({ browser, page }) => {
  const stored = new Map();
  let slow = false;
  const enter = classroom({ stored, delay: (key) => (slow && key.endsWith('~student') ? 150 : 0) });
  const all = [page];
  for (let i = 0; i < 3; i++) all.push(await browser.newPage());
  await Promise.all(all.map((p, i) => enter(p, '학생' + i)));
  await page.click('.team-entry'); await page.click('[data-tm=share]'); await page.click('[data-tm=resume]');
  await Promise.all(all.slice(1).map(async (p) => { await p.click('.team-entry'); await p.click('[data-tm=open]'); }));
  await Promise.all(all.map((p) => expect(p.locator('#teamCount')).toHaveText('4')));
  const cell = (p, i) => p.locator('[data-id=student] tr[data-col]').nth(i % 3).locator(i < 3 ? '[data-f=physical]' : '[data-f=type]');
  const values = (round) => [`${round}0`, `${round}1`, `${round}2`, `VARCHAR(${round.charCodeAt(0)})`];
  slow = true;
  for (const round of ['a', 'b', 'c']) {
    await Promise.all(all.map(async (p, i) => { await cell(p, i).dblclick(); await p.fill('.inline-edit', values(round)[i]); }));
    await Promise.all(all.map((p) => p.keyboard.press('Shift+Enter')));
    for (const p of all) for (let i = 0; i < 4; i++) await expect(cell(p, i)).toHaveText(values(round)[i]);
    await expect.poll(() => {
      const t = JSON.parse([...stored].find(([k]) => k.endsWith('~student'))[1].s);
      return [...t.columns.map((c) => c.physical), t.columns[0].type];
    }).toEqual(values(round));
  }
  await Promise.all(all.slice(1).map((p) => p.close()));
});

test('a teammate\'s edit to a table being dragged and the drag both stay', async ({ browser, page }) => {
  const enter = classroom();
  const other = await browser.newPage();
  await enter(page, 'A'); await enter(other, 'B');
  await page.click('.team-entry'); await page.click('[data-tm=share]'); await page.click('[data-tm=resume]');
  await other.click('.team-entry'); await other.click('[data-tm=open]');
  await expect(page.locator('#teamCount')).toHaveText('2');
  const table = '.erd-table[data-id=student]';
  const cell = (p) => p.locator(table + ' tr[data-col]').nth(1).locator('[data-f=physical]');
  const left = (p) => p.locator(table).evaluate((el) => el.style.left);
  await expect(cell(other)).toBeVisible();
  const from = await left(page);
  const { x, y } = await page.locator(table + ' .t-head').boundingBox();
  await page.mouse.move(x + 20, y + 10); await page.mouse.down();
  await page.mouse.move(x + 60, y + 10);
  await cell(other).dblclick();
  await other.fill('.inline-edit', 'while_dragging');
  await other.keyboard.press('Shift+Enter');
  await other.waitForTimeout(500);
  await page.mouse.move(x + 100, y + 10);
  await page.mouse.up();
  for (const p of [page, other]) await expect(cell(p)).toHaveText('while_dragging');
  const to = await left(page);
  expect(to).not.toBe(from);
  await expect.poll(() => left(other)).toBe(to);
  await page.waitForTimeout(600);
  expect(await left(page)).toBe(to);
  await other.close();
});

test('ERD changes and live editing go on the team channel; the class channel only says who is where', async ({ browser, page }) => {
  const sent = [];
  const enter = classroom({ seen: (topic, event, payload) => sent.push({ topic, event, payload }) });
  const other = await browser.newPage();
  await enter(page, '지민');
  await enter(other, '민수');
  await page.click('.team-entry');
  await page.click('[data-tm=share]');
  await page.keyboard.press('Escape');
  await other.click('.team-entry');
  await other.click('[data-name="지민"]');
  await other.click('[data-tm=open]');
  await expect(page.locator('#teamCount')).toHaveText('2');
  const cell = (p) => p.locator('[data-id=student] tr').nth(1).locator('[data-f=physical]');
  await cell(page).dblclick();
  await page.fill('.inline-edit', 'team_only');
  await page.keyboard.press('Enter');
  await expect(cell(other)).toHaveText('team_only');
  const cls = sent.filter((m) => m.topic === 'realtime:erd-test');
  const team = sent.filter((m) => m.topic.startsWith('realtime:erd-room-t'));
  // the class channel: presence announcements only, never an ERD's content or anyone's edits
  expect(cls.length).toBeGreaterThan(0);
  expect(cls.every((m) => m.event === 'ev' && m.payload.topic === 'peer')).toBe(true);
  expect(JSON.stringify(cls)).not.toContain('team_only');
  expect(team.some((m) => m.event === 'doc' && JSON.stringify(m.payload).includes('team_only'))).toBe(true);
  await other.close();
});
