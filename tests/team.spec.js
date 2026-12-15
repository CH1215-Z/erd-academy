import { test, expect } from '@playwright/test';

// Simulate the classroom RPC store and Supabase Realtime for isolated browser contexts.
// No test traffic reaches a real class.
function classroom() {
  const docs = new Map();
  const peers = new Map();
  let revision = 0;
  function sync() {
    const state = {};
    for (const { key, meta } of peers.values()) if (meta) state[key] = { metas: [meta] };
    for (const { send } of peers.values()) send('presence_state', state);
  }
  return async (page, nick, path = '/?id=schoolSample00001') => {
    await page.route('**/*.supabase.co/**', route => {
      const { p_path: key, p_parent: parent, p_data: data } = route.request().postDataJSON();
      let result = null;
      switch (route.request().url().split('/').pop()) {
        case 'class_info':
        case 'join_class': result = { nick, class: '데이터 수업', token: 'mock', room: 'test' }; break;
        case 'doc_get': result = docs.get(key) ?? null; break;
        case 'doc_set': docs.set(key, data); break;
        case 'doc_delete': docs.delete(key); break;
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
          const start = 7 + raw[1] + raw[2] + raw[3];
          const event = raw.toString('utf8', start, start + raw[4]);
          const payload = JSON.parse(raw.subarray(start + raw[4] + raw[5]).toString());
          for (const [other, peer] of peers) {
            if (other === socket) continue;
            const deliver = () => {
              if (peers.has(other)) peer.send('broadcast', { type: 'broadcast', event, payload });
            };
            // Force both saves to complete before either editor sees the other's change.
            if (payload.path?.endsWith('~student')) setTimeout(deliver, 250);
            else deliver();
          }
          return;
        }
        const [join, ref, topic, event, data] = JSON.parse(raw);
        const send = (name, payload, id = null) => socket.send(JSON.stringify([join, id, topic, name, payload]));
        if (event === 'phx_join') peers.set(socket, { key: data.config.presence.key, send });
        send('phx_reply', { status: 'ok', response: {} }, ref);
        if (event === 'presence') {
          peers.get(socket).meta = { ...data.payload, phx_ref: String(++revision) };
          sync();
        }
      });
    });
    await page.goto(path);
    await page.fill('#jCode', 'TEST');
    await page.fill('#jNick', nick);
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
  await expect(other.locator('.tm-caption')).toContainText('접속 중 2명');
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
  expect(await other.evaluate(() => !!localStorage.getItem('erd:d:schoolSample00001'))).toBe(true);
  expect(errors).toEqual([]);
  await guest.close();
  await other.close();
});
