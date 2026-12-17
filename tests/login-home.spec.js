import { test, expect } from '@playwright/test';

// A pretend class server in memory: fake names and fake 4-digit passwords only.
function server(page) {
  const docs = new Map();
  const accounts = new Map(); // name -> { pin, id, group }
  const personal = (id) => 't' + Buffer.from('@' + id).toString('hex');
  let me = null;
  return page.route('**/*.supabase.co/**', async (route) => {
    const fn = route.request().url().split('/').pop();
    const a = route.request().postDataJSON() || {};
    const own = (p) => !p.startsWith('teams/t40') || (me && p.startsWith('teams/' + personal(me.id)));
    let result = null;
    switch (fn) {
      case 'class_public': result = { class: '테스트 수업', groups: 4, locked: false }; break;
      case 'login': {
        let acc = accounts.get(a.p_name);
        if (acc && acc.pin !== a.p_pin) { result = { error: 'bad_pin' }; break; }
        if (!acc) { acc = { pin: a.p_pin, id: 'acc' + (accounts.size + 1) }; accounts.set(a.p_name, acc); }
        acc.group = a.p_group; me = acc;
        result = { token: 'tok-' + acc.id, room: 'room', class: '테스트 수업', nick: a.p_name, locked: false, group: acc.group, groups: 4, account: acc.id };
        break;
      }
      case 'class_info': result = { class: '테스트 수업', locked: false, room: 'room', nick: [...accounts].find(([, v]) => v === me)?.[0], account: me?.id, group: me?.group, groups: 4 }; break;
      case 'doc_get': result = own(a.p_path) ? docs.get(a.p_path) ?? null : null; break;
      case 'doc_set': {
        // like the server: an ERD's own document keeps the account that first wrote it
        const data = { ...a.p_data }, old = docs.get(a.p_path);
        delete data.createdById;
        if (/^teams\/[^/]+\/diagrams\/[^/]+$/.test(a.p_path)) { if (!old) data.createdById = me.id; else if (old.createdById) data.createdById = old.createdById; }
        docs.set(a.p_path, data);
        break;
      }
      case 'erd_delete': {
        const p = a.p_path, d = docs.get(p);
        if (!own(p)) { result = { message: 'not_owner' }; return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify(result) }); }
        if (d && !p.startsWith('teams/t40') && d.createdById !== me.id) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'not_creator', code: 'P0001' }) });
        for (const k of [...docs.keys()]) if (k === p || k.startsWith(p + '/')) docs.delete(k);
        break;
      }
      case 'doc_delete': docs.delete(a.p_path); break;
      case 'doc_list':
        result = own(a.p_parent) ? [...docs].filter(([k]) => k.slice(0, k.lastIndexOf('/')) === a.p_parent).map(([path, data]) => ({ path, data }))
          .sort((x, y) => (y.data.updatedAt || 0) - (x.data.updatedAt || 0)) : [];
        break;
      case 'ai_key_info': result = { exists: !!me?.key, created: me?.key ? '2026-12-16T00:00:00Z' : null, used: null }; break;
      case 'ai_key_new': me.key = 'erd_' + 'ab'.repeat(24); result = { key: me.key }; break;
      case 'ai_key_revoke': delete me.key; break;
      case 'my_erd_delete': {
        const p = `teams/${personal(me.id)}/diagrams/${a.p_id}`;
        for (const k of [...docs.keys()]) if (k === p || k.startsWith(p + '/')) docs.delete(k);
        break;
      }
    }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(result) });
  });
}

test.beforeEach(async ({ page }) => {
  await page.routeWebSocket('**/*.supabase.co/**', () => {});
  await server(page);
  await page.goto('/');
});

async function login(page, name, pin, group) {
  await page.fill('#jName', name);
  await page.fill('#jPin', pin);
  await page.selectOption('#jGroup', String(group));
  await page.click('#joinForm button');
}

test('the login form asks for a name, a 4-digit password and a group', async ({ page }) => {
  await expect(page.locator('#jCode')).toHaveCount(0);
  await expect(page.locator('#jGroup option')).toHaveText(['1조', '2조', '3조', '4조']);
  // letters never get into the password box
  await page.fill('#jPin', '');
  await page.locator('#jPin').pressSequentially('1a2b');
  await expect(page.locator('#jPin')).toHaveValue('12');
  await login(page, '홍길동', '1234', 2);
  await expect(page.locator('.home-hero h1')).toHaveText('홍길동');
  await expect(page.locator('.home-sec h2').nth(1)).toContainText('2조 ERD');
  // a wrong password for an existing name is refused
  await page.click('#hOut');
  await login(page, '홍길동', '9999', 2);
  await expect(page.locator('.gate-msg')).toContainText('비밀번호가 맞지 않아요');
  await login(page, '홍길동', '1234', 3);
  await expect(page.locator('.home-sec h2').nth(1)).toContainText('3조 ERD');
});

test('a new ERD from the home page opens in my own space and comes back on the list', async ({ page }) => {
  await login(page, '김학생', '4321', 1);
  await expect(page.locator('#hMine')).toContainText('아직 내 ERD가 없어요');
  await page.locator('[data-h=new]').last().click();
  await page.fill('.ask input', '내 첫 ERD');
  await page.click('.ask .primary');
  await expect(page.locator('#leftbar')).toBeVisible();
  await expect(page.locator('#teamChipText')).toContainText('내 ERD');
  // back home: the ERD is listed, and it can be deleted with a second click
  await page.click('[data-cmd=home]');
  await expect(page.locator('#hMine .home-card')).toHaveCount(1);
  await expect(page.locator('#hMine .home-card')).toContainText('내 첫 ERD');
  const del = page.locator('#hMine .home-del');
  await del.click();
  await expect(del).toHaveText('정말 삭제');
  await del.click();
  await expect(page.locator('#hMine .home-card')).toHaveCount(0);
});

test('a group ERD is made in the group and opens from the group list', async ({ page }) => {
  await login(page, '이학생', '1111', 2);
  await page.locator('[data-h=new][data-team="2조"]').click();
  await page.fill('.ask input', '조 과제');
  await page.click('.ask .primary');
  await expect(page.locator('#teamChipText')).toContainText('2조');
  await page.click('[data-cmd=home]');
  await expect(page.locator('#hGroup .home-card')).toContainText('조 과제');
  await expect(page.locator('#hGroup .home-card')).toContainText('만든 사람 이학생');
  // the maker can delete it; another student of the group cannot
  await expect(page.locator('#hGroup .home-del')).toHaveCount(1);
  await page.click('#hOut');
  await login(page, '박학생', '2222', 2);
  await expect(page.locator('#hGroup .home-card')).toContainText('조 과제');
  await expect(page.locator('#hGroup .home-del')).toHaveCount(0);
  await page.click('#hOut');
  await login(page, '이학생', '1111', 2);
  await page.click('#hGroup .home-card');
  await expect(page.locator('#leftbar')).toBeVisible();
  await page.click('[data-cmd=home]');
  const del = page.locator('#hGroup .home-del');
  await del.click();
  await expect(del).toHaveText('정말 삭제');
  await del.click();
  await expect(page.locator('#hGroup .home-card')).toHaveCount(0);
});

test('the home button goes back to the home page even from a diagram in this browser (?id=)', async ({ page }) => {
  await login(page, '정학생', '3333', 1);
  await expect(page.locator('.home-hero h1')).toHaveText('정학생');
  await page.goto('./?id=local-test');
  await expect(page.locator('#leftbar')).toBeVisible();
  await page.click('[data-cmd=home]');
  await expect(page.locator('.home-hero h1')).toHaveText('정학생');
  expect(new URL(page.url()).search).toBe('');
});

test('the gallery sorts ERDs into My ERD, my group and this browser', async ({ page }) => {
  await login(page, '한학생', '4444', 3);
  await page.locator('[data-h=new][data-team="3조"]').click();
  await page.fill('.ask input', '조 설계');
  await page.click('.ask .primary');
  await expect(page.locator('#teamChipText')).toContainText('3조');
  await page.click('[data-cmd=home]');
  await page.locator('[data-h=new]').last().click();
  await page.fill('.ask input', '나만의 설계');
  await page.click('.ask .primary');
  await expect(page.locator('#teamChipText')).toContainText('내 ERD');
  await page.locator('.tb[data-cmd=gallery]').click();
  const chips = page.locator('#glSrc .chip');
  await expect(chips).toHaveText([/전체/, /My ERD 1/, /3조 1/, /내 브라우저/]);
  await expect(page.locator('#glSrc')).not.toContainText('수업');
  await chips.nth(2).click();
  await expect(page.locator('.gl-badge')).toHaveText(['3조']);
  await expect(page.locator('[data-gl=del]')).toHaveCount(1); // I made it
  await page.locator('.btn[data-gl=open]').click();
  await expect(page.locator('#teamChipText')).toContainText('3조');
  // My ERD cards can be deleted from the gallery too
  await page.locator('.tb[data-cmd=gallery]').click();
  await page.locator('#glSrc .chip').nth(1).click();
  await expect(page.locator('.gl-card')).toContainText('나만의 설계');
  const del = page.locator('.gl-card [data-gl=del]');
  await del.click();
  await expect(del).toHaveText('정말 삭제');
  await del.click();
  await expect(page.locator('.gl-card')).toHaveCount(0);
  await expect(page.locator('#glSrc .chip').nth(1)).toHaveText(/My ERD 0/);
});

test('the home page makes an AI connection address and shows how to add it', async ({ page }) => {
  await login(page, '최학생', '2222', 1);
  await expect(page.locator('#hAi')).toContainText('아직 연결 주소가 없어요');
  await page.click('[data-ai=new]');
  await expect(page.locator('#aiUrl')).toHaveValue(/\/functions\/v1\/erd-mcp\/erd_[0-9a-f]{48}$/);
  await expect(page.locator('.ai-guide summary')).toHaveText(['Claude에 연결하기', 'ChatGPT에 연결하기', 'Gemini에 연결하기', 'Antigravity에 연결하기']);
  await expect(page.locator('.ai-guide pre').last()).toContainText('"serverUrl": "https://');
  // what to ask, grouped, including the newer tools
  await page.locator('.ai-examples summary').click();
  await expect(page.locator('.ai-examples h4')).toHaveText(['읽고 만들기', '점검과 되돌리기', '제약조건과 SQL 검사', '색·위치·메모', '함께 쓰기', '도메인과 내보내기']);
  await expect(page.locator('.ai-examples')).toContainText('방금 AI가 바꾼 거 되돌려 줘');
  await expect(page.locator('.ai-guide pre').first()).toContainText('erd-mcp/erd_');
  // after leaving and coming back the address is no longer shown, only that it exists
  await page.reload();
  await expect(page.locator('#hAi')).toContainText('연결 주소 있음');
  await expect(page.locator('#aiUrl')).toHaveCount(0);
  await page.click('[data-ai=off]');
  await expect(page.locator('#hAi')).toContainText('아직 연결 주소가 없어요');
});

test('the editor AI button opens the AI connection (MCP) instead of asking for an API key', async ({ page }) => {
  await login(page, '정학생', '3333', 2);
  await page.locator('[data-h=new]').last().click();
  await page.fill('.ask input', '쇼핑몰');
  await page.click('.ask .primary');
  await expect(page.locator('#teamChipText')).toContainText('내 ERD');
  await page.click('.tb[data-cmd=ai]');
  await expect(page.locator('.modal')).toContainText('AI 연결 (MCP)');
  await expect(page.locator('#aiKey')).toHaveCount(0);
  await expect(page.locator('.ai-ex-row').first()).toContainText('"쇼핑몰" ERD');
  await expect(page.locator('.ai-ex-g')).toHaveCount(6);
  await expect(page.locator('.ai-ex-row')).toHaveCount(18);
  await expect(page.locator('#aiMcp .ai-examples')).toHaveCount(0);
  await expect(page.locator('.modal')).not.toContainText('이 브라우저에만 있어서');
  await expect(page.locator('#aiMcp')).toContainText('아직 연결 주소가 없어요');
  await page.click('#aiMcp [data-ai=new]');
  await expect(page.locator('#aiUrl')).toHaveValue(/\/functions\/v1\/erd-mcp\/erd_[0-9a-f]{48}$/);
  await expect(page.locator('#aiMcp .ai-guide summary')).toHaveText(['Claude에 연결하기', 'ChatGPT에 연결하기', 'Gemini에 연결하기', 'Antigravity에 연결하기']);
  await page.locator('.modal').screenshot({ path: test.info().outputPath('ai-mcp.png') });
});
