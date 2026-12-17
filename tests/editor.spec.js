import { test, expect } from '@playwright/test';

// No credentials, classroom writes or realtime connections in these tests.
test.beforeEach(async ({ page }) => {
  await page.routeWebSocket('**/*.supabase.co/**', () => {});
  await page.route('**/*.supabase.co/**', route => route.fulfill({
    json: route.request().url().endsWith('/login')
      ? { token: 'test', room: 'test', nick: '학생', class: '테스트', locked: false } : [],
  }));
  await page.goto('/?id=test');
});

test('mobile preview, lesson navigation and teacher login', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const topic of ['수강 신청', '도서 대출', '병원 예약']) {
    await expect(page.locator('.lesson')).toContainText(topic);
    await page.locator('.entity').last().click();
    await expect(page.getByRole('dialog')).toContainText('외래 키');
    await page.keyboard.press('Escape');
    await page.getByLabel('다음 예제').click();
  }
  // admin sign-in with an ID; a wrong password comes back as { error }, not as a failed call
  // shared ERDs: team keys are 't' + hex of the name ('2조'); one has no known maker
  const hex = (n) => 't' + Buffer.from(n).toString('hex');
  let erds = [
    { path: `teams/${hex('2조')}/diagrams/dold1`, team: hex('2조'), name: '옛 과제', createdBy: '탈퇴생', known: false, tables: 3 },
    { path: `teams/${hex('3조')}/diagrams/dnew1`, team: hex('3조'), name: '조 설계', createdBy: '한학생', known: true, tables: 5 },
  ];
  const deleted = [];
  await page.route('**/rpc/admin_*', route => {
    const fn = route.request().url().split('/').pop();
    const { p_code, p_password, p_path } = route.request().postDataJSON();
    const ok = p_code === 'test-admin' && p_password === 'test-pass';
    if (!ok) return route.fulfill({ json: { error: 'bad_admin' } });
    if (fn === 'admin_erds') return route.fulfill({ json: { erds } });
    if (fn === 'admin_erd_delete') { deleted.push(p_path); erds = erds.filter((d) => d.path !== p_path); return route.fulfill({ json: { deleted: 4 } }); }
    route.fulfill({ json: { class: '테스트 수업', code: 'TEST-CLASS', admin: 'test-admin', locked: false, groups: 6, members: 0, active: 0, docs: 0, accounts: [] } });
  });
  await page.getByText('관리자 관리').click();
  await expect(page.locator('#admForm')).toBeVisible();
  await page.getByLabel('아이디').fill('test-admin');
  await page.getByLabel('관리자 비밀번호').fill('wrong');
  await page.click('#admForm button');
  await expect(page.locator('#admOut')).toContainText('아이디나 비밀번호가 맞지 않습니다');
  await page.getByLabel('관리자 비밀번호').fill('test-pass');
  await page.click('#admForm button');
  await expect(page.locator('.adm-box')).toContainText('테스트 수업');
  await expect(page.locator('.adm-box')).toContainText('TEST-CLASS');
  // the teacher can delete a group ERD, e.g. one whose maker is unknown
  await page.locator('#aErds > summary').click();
  await expect(page.locator('#aErds > summary')).toHaveText('조 ERD 관리 2개');
  // one folding section per group
  await expect(page.locator('#aErds .adm-grp > summary')).toHaveText(['2조 ERD 1개', '3조 ERD 1개']);
  await page.locator('#aErds [data-grp="e2조"] > summary').click();
  await page.locator('#aErds [data-grp="e3조"] > summary').click();
  const rows = page.locator('#aErds tbody tr');
  await expect(rows.first()).toContainText('옛 과제');
  await expect(rows.first()).toContainText('알 수 없음(탈퇴생)');
  await expect(rows.nth(1)).toContainText('한학생');
  await rows.first().locator('[data-a=erddel]').click();
  await page.fill('.ask input', '아니');
  await page.click('.ask .primary');
  expect(deleted).toEqual([]);
  await rows.first().locator('[data-a=erddel]').click();
  await page.fill('.ask input', '삭제');
  await page.click('.ask .primary');
  await expect(page.locator('#aErds')).toContainText('"옛 과제"을(를) 지웠습니다');
  await expect(rows).toHaveCount(1);
  expect(deleted).toEqual([`teams/${hex('2조')}/diagrams/dold1`]);
});

async function enter(page) {
  await page.fill('#jName', '학생');
  await page.fill('#jPin', '1234');
  await page.click('#joinForm button');
  await expect(page.locator('#leftbar')).toBeVisible();
}

async function table(page, x, y, logical, physical) {
  await page.keyboard.press('n');
  await page.mouse.click(x, y);
  await page.fill('.inline-edit', logical);
  await page.keyboard.press('Tab');
  await page.fill('.inline-edit', physical);
  await page.keyboard.press('Enter');
  return page.locator('.erd-table').filter({ hasText: physical }).first();
}

test('toolbar, views, selection and container movement', async ({ page }) => {
  await enter(page);
  for (const name of ['shapes', 'seq', 'flow', 'uml']) await page.click(`[data-sub="${name}"]`);
  await expect(page.locator('.tool-column')).toHaveCount(4);
  for (const name of ['shapes', 'seq', 'flow', 'uml']) await page.click(`[data-sub="${name}"]`);
  for (const [key, mode] of Object.entries({ s: 'select', g: 'range', h: 'hand', n: 'table', m: 'memo' })) {
    await page.keyboard.press(key);
    await expect(page.locator('#canvas')).toHaveAttribute('data-mode', mode);
  }
  const entity = await table(page, 180, 220, '회원', 'members');
  for (const [key, view] of Object.entries({ e: 'physical', w: 'logical', q: 'both' })) {
    await page.keyboard.press(key);
    await expect(page.locator('[data-view].on')).toHaveAttribute('data-view', view);
  }
  const drag = async (x, y, endX, endY) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 8 });
    await page.mouse.up();
  };
  await page.click('[data-tool=container]');
  await drag(100, 120, 680, 480);
  const before = await entity.boundingBox();
  await drag(160, 121, 200, 161);
  expect((await entity.boundingBox()).x).toBe(before.x + 40);
  await page.keyboard.press('Control+z');
  expect((await entity.boundingBox()).x).toBe(before.x);
});

test('seven relation tools, inherited keys, undo and cycle prevention', async ({ page }) => {
  await enter(page);
  const parent = await table(page, 180, 220, '회원', 'members');
  const addKey = async () => {
    await page.click('[data-tt=addpk]');
    await page.fill('.inline-edit', '번호');
    await page.keyboard.press('Enter');
    await page.fill('.inline-edit', 'id');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.press('Escape');
  };
  await addKey();
  const child = await table(page, 730, 325, '주문', 'orders');
  await addKey();
  const connect = async (key, from, to) => {
    await page.keyboard.press(key);
    await from.locator('.t-head').click();
    await to.locator('.t-head').click();
  };
  for (let i = 1; i <= 7; i++) {
    await connect(String(i), parent, child);
    await page.click('.rel-pop [data-ident="0"]');
    await expect(child).toContainText('members_id');
    await expect(child.locator('.pk')).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(child.locator('tr')).toHaveCount(1);
  }
  await connect('1', parent, child);
  await page.click('.rel-pop [data-ident="1"]');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+z');
  await expect(child.locator('.pk')).toHaveCount(2);
  await connect('2', child, parent);
  await expect(page.locator('.rel-pop [data-ident="1"]')).toBeDisabled();
  await page.keyboard.press('Escape');
  await parent.locator('tr [data-f=logical]').first().click();
  await page.click('[data-rt=key]');
  await expect(parent.locator('.pk')).toHaveCount(1);
  await page.click('[data-tt=addcol]');
  await page.fill('.inline-edit', '이메일');
  await page.keyboard.press('Shift+Enter');
  await page.click('[data-rt=key]');
  await expect(child.locator('.pk')).toHaveCount(3);
  await page.click('[data-rt=key]');
  await expect(child.locator('.pk')).toHaveCount(2);
  await page.keyboard.press('Insert');
  await page.fill('.inline-edit', '이름');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Alt+ArrowUp');
  await expect(parent.locator('tr').nth(1)).toContainText('이름');
});

test('empty entities, horizontal Enter, details save and cancel', async ({page}) => {
  await enter(page);
  const t = await table(page, 270, 220, '회원', 'members');
  await expect(t.locator('tr[data-col]')).toHaveCount(0);
  await page.click('[data-tt=addcol]');
  await expect(page.locator('.inline-edit')).toHaveValue('Field');
  await page.fill('.inline-edit', '회원명');
  await page.keyboard.press('Enter');
  await page.fill('.inline-edit', 'username');
  await page.keyboard.press('Enter');
  await expect(page.locator('select.inline-edit')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.fill('.inline-edit', 'varchar(30)');
  await page.keyboard.press('Enter');
  await expect(t.locator('tr[data-col]')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(t.locator('tr[data-col]')).toHaveCount(1);
  await t.locator('td[data-f=logical]').click();
  await page.click('[data-rt=info]');
  const form = page.locator('.erd-details');
  await form.locator('[name=logical]').fill('실명');
  await form.locator('[name=nullable]').check();
  await form.locator('[name=comment]').fill('가입자');
  await form.locator('[type=submit]').click();
  await expect(t).toContainText('실명');
  await expect(t).toContainText('VARCHAR(30)');
  await page.click('[data-rt=info]');
  await expect(form.locator('[name=nullable]')).toBeChecked();
  await expect(form.locator('[name=comment]')).toHaveValue('가입자');
  await form.locator('[data-close]').click();
  await page.click('[data-tt=info]');
  await form.locator('[name=physical]').fill('changed');
  await form.locator('[data-close]').click();
  await expect(t).toContainText('members');
});

test('extended tools create editable shapes and sequence separators', async ({page}) => {
  await enter(page);
  for (const [group, kinds] of Object.entries({shapes:['brace','bracket','ellipse'], flow:['manual'], uml:['initial','final'], seq:['angular','divider']})) {
    await page.click('[data-sub='+group+']');
    for (const k of kinds) {
      await page.click('[data-tool="shape:'+k+'"]');
      await page.mouse.click(450,280);
      await expect(page.locator('.erd-shape')).toHaveCount(1);
      if (await page.locator('.shape-edit').count()) await page.keyboard.press('Escape');
      await page.keyboard.press('Control+z');
      await expect(page.locator('.erd-shape')).toHaveCount(0);
    }
  }
  await page.click('[data-tool="frame:opt"]');
  await page.mouse.click(550,240);
  await page.click('[data-tool=separator]');
  await page.mouse.click(610,310);
  await expect(page.locator('.fr-op')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.fr-op')).toHaveCount(0);
});
