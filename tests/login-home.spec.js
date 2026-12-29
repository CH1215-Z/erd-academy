import { test, expect } from '@playwright/test';

// A pretend class server in memory: fake names and fake 4-digit passwords only.
function server(page) {
  const docs = new Map();
  const accounts = new Map(); // name -> { pin, id, group, role }
  const personal = (id) => 't' + Buffer.from('@' + id).toString('hex');
  const groupKey = (g) => 't' + Buffer.from(g + '조').toString('hex');
  let me = null;
  // like the server: leaders and members write My ERD and their own group; reviewers only comment
  const denied = (p) => {
    if (!me || me.role === 'visitor' || me.role === 'guest') return true;
    if (me.role === 'reviewer') return p.startsWith('teams/t40') || !(/^teams\/[^/]+\/diagrams\/[^/]+\/comments\/[^/]+$/.test(p) || /^teams\/[^/]+\/notifs\//.test(p));
    if (p.startsWith('teams/t40')) return false;
    if (me.joined !== 'ok') return true;
    if (/^teams\/[^/]+\/diagrams\/[^/]+\/comments\/[^/]+$/.test(p) || /^teams\/[^/]+\/notifs\//.test(p)) return false;
    return !p.startsWith('teams/' + groupKey(me.group) + '/');
  };
  // everyone reads every group (another student's My ERD is kept apart by own())
  const hidden = () => false;
  const refuse = (message) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message, code: 'P0001' }) });
  const crew = () => ({ group: me.group, role: me.role, joined: me.joined,
    asking: me.role === 'leader' ? [...accounts].filter(([, v]) => v.group === me.group && v.joined !== 'ok').map(([name, v]) => ({ name, no: v.joined === 'no' })) : [],
    members: [...accounts].filter(([, v]) => v.group === me.group && v.joined === 'ok').map(([name, v]) => ({ name, role: v.role, me: v === me })) });
  const fillLeader = (g, except) => {
    if ([...accounts.values()].some((v) => v.group === g && v.role === 'leader')) return;
    const next = [...accounts.values()].find((v) => v.group === g && v.role === 'member' && v !== except);
    if (next) { next.role = 'leader'; next.joined = 'ok'; }
  };
  let route;
  return page.route('**/*.supabase.co/**', async (r) => {
    route = r;
    const fn = route.request().url().split('/').pop();
    const a = route.request().postDataJSON() || {};
    const own = (p) => !p.startsWith('teams/t40') || (me?.id && p.startsWith('teams/' + personal(me.id)));
    let result = null;
    switch (fn) {
      case 'class_public': result = { class: '테스트 수업', groups: 4, locked: false }; break;
      case 'login': {
        let acc = accounts.get(a.p_name);
        if (acc && acc.pin !== a.p_pin) { result = { error: 'bad_pin' }; break; }
        if (!acc) { acc = { pin: a.p_pin, id: 'acc' + (accounts.size + 1), group: a.p_group, role: 'member', joined: 'wait' }; accounts.set(a.p_name, acc); }
        if (acc.joined !== 'ok' && a.p_group !== acc.group) { acc.group = a.p_group; acc.joined = 'wait'; }
        fillLeader(acc.group);
        // most tests are about students who are in already
        if (!server.asks) acc.joined = 'ok';
        me = acc;
        result = { token: 'tok-' + acc.id, room: 'room', class: '테스트 수업', nick: a.p_name, locked: false, group: acc.group, groups: 4, account: acc.id, role: acc.role, joined: acc.joined, moved: acc.group !== a.p_group };
        break;
      }
      case 'guest_login': me = { role: 'guest' };
        result = { token: 'tok-guest', room: 'room', class: '테스트 수업', nick: '게스트', locked: false, group: null, groups: 4, account: null, role: 'guest' }; break;
      case 'class_info': if (me?.role === 'guest') { result = { class: '테스트 수업', locked: false, room: 'room', nick: '게스트', account: null, group: null, groups: 4, role: 'guest' }; break; }
        result = { class: '테스트 수업', locked: false, room: 'room', nick: [...accounts].find(([, v]) => v === me)?.[0], account: me?.id, group: me?.group, groups: 4, role: me?.role, joined: me?.joined, asking: me?.role === 'leader' ? crew().asking.filter((x) => !x.no).length : 0 }; break;
      case 'group_accept': {
        const t = accounts.get(a.p_name);
        if (me.role !== 'leader') return refuse('not_leader');
        if (!t || t.group !== me.group || t.joined === 'ok') return refuse('not_asking');
        t.joined = a.p_ok ? 'ok' : 'no'; result = crew(); break;
      }
      case 'group_info': result = crew(); break;
      case 'group_set_role': {
        const t = accounts.get(a.p_name);
        if (me.role !== 'leader') return refuse('not_leader');
        if (!t || t.group !== me.group) return refuse('not_in_group');
        if (a.p_role === 'leader') { me.role = 'member'; t.role = 'leader'; } else t.role = a.p_role;
        result = crew();
        break;
      }
      case 'admin_status': case 'admin_set_account': case 'admin_account_delete': {
        if (a.p_code !== 'adm' || a.p_password !== 'pw') { result = { error: 'bad_admin' }; break; }
        if (fn === 'admin_set_account') {
          const t = accounts.get(a.p_name), from = t.group;
          if (a.p_role === 'leader') for (const v of accounts.values()) if (v.group === a.p_group && v.role === 'leader' && v !== t) v.role = 'member';
          t.group = a.p_group; t.role = a.p_role; t.joined = 'ok';
          fillLeader(from, t); if (a.p_role !== 'leader') fillLeader(a.p_group, t);
        }
        if (fn === 'admin_account_delete') {
          const t = accounts.get(a.p_name);
          if (!t) { result = { error: 'no_account' }; break; }
          accounts.delete(a.p_name);
          for (const k of [...docs.keys()]) if (k.startsWith(`teams/${personal(t.id)}/`)) docs.delete(k);
          fillLeader(t.group);
        }
        const mine = (v) => [...docs.keys()].filter((k) => k.startsWith(`teams/${personal(v.id)}/diagrams/`) && k.split('/').length === 4).length;
        result = { class: '테스트 수업', code: 'TEST', locked: false, groups: 4, members: accounts.size, active: 1, docs: docs.size,
          accounts: [...accounts].map(([name, v]) => ({ name, group: v.group, role: v.role, joined: v.joined, last: null, reset: false, mine: mine(v) })) };
        break;
      }
      case 'admin_erds': result = { erds: [] }; break;
      case 'doc_get': result = own(a.p_path) && !hidden(a.p_path) ? docs.get(a.p_path) ?? null : null; break;
      case 'doc_set': {
        if (denied(a.p_path)) return refuse('role_denied');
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
        if (denied(p)) return refuse('role_denied');
        for (const k of [...docs.keys()]) if (k === p || k.startsWith(p + '/')) docs.delete(k);
        break;
      }
      case 'doc_delete': docs.delete(a.p_path); break;
      case 'doc_list':
        result = own(a.p_parent) && !hidden(a.p_parent) ? [...docs].filter(([k]) => k.slice(0, k.lastIndexOf('/')) === a.p_parent).map(([path, data]) => ({ path, data }))
          .sort((x, y) => (y.data.updatedAt || 0) - (x.data.updatedAt || 0)) : [];
        break;
      case 'ai_key_info': result = { exists: !!me?.key, created: me?.key ? '2026-12-16T00:00:00Z' : null, used: null, hint: me?.key ? me.key.slice(-4) : null,
        read_only: !!me?.keyRo, expires: null, expired: false, log: me?.key ? [{ tool: 'edit_erd', at: '2026-12-17T03:00:00Z' }, { tool: 'get_erd', at: '2026-12-17T02:59:00Z' }] : [] }; break;
      case 'ai_key_new':
        if (a.p_days !== undefined) return refuse('the site sends no period: addresses do not expire');
        me.key = 'erd_' + 'ab'.repeat(22) + 'c0d1'; me.keyRo = !!a.p_read_only;
        result = { key: me.key, read_only: me.keyRo, expires: null }; break;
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
  // the group stays the one chosen first
  await login(page, '홍길동', '1234', 3);
  await expect(page.locator('.home-sec h2').nth(1)).toContainText('2조 ERD');
  await expect(page.locator('.gate-msg')).toContainText('2조로 들어왔어요');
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
  // the maker can delete it, and so can another member of the group; other groups do not see it
  await expect(page.locator('#hGroup .home-del')).toHaveCount(1);
  await page.click('#hOut');
  await login(page, '박학생', '2222', 2);
  await expect(page.locator('#hGroup .home-card')).toContainText('조 과제');
  await expect(page.locator('#hGroup .home-del')).toHaveCount(1);
  await page.click('#hOut');
  await login(page, '다른조학생', '3333', 3);
  await expect(page.locator('#hGroup .home-card')).toHaveCount(0);
  // another group's ERD: seen and commented on, never changed, deleted, copied or exported
  await page.click('.home-team[data-team="2조"]');
  await expect(page.locator('#hGroup .home-card')).toContainText('조 과제');
  await expect(page.locator('#hGroup .home-del')).toHaveCount(0);
  await expect(page.locator('#hGroupAdd .home-ro')).toContainText('다른 조 ERD는 보기와 댓글만');
  await page.click('#hGroup .home-card');
  await expect(page.locator('#savedState')).toContainText('읽기 전용 · 다른 조 ERD는 보기와 댓글만');
  await page.click('[data-cmd=export]');
  await expect(page.locator('.toast').last()).toContainText('복사하거나 내보낼 수 없어요');
  await expect(page.locator('.modal')).toHaveCount(0);
  // no INSERT script to take away, no text copied with the mouse, no printing
  await page.click('[data-cmd=study]');
  await page.click('[data-st=dummy]');
  await expect(page.locator('#stBody')).toContainText('복사하거나 내보낼 수 없어요');
  await expect(page.locator('#dmGo')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('body')).toHaveClass(/no-copy/);
  const blocked = await page.evaluate(() => { const e = new Event('copy', { bubbles: true, cancelable: true }); document.querySelector('#canvas').dispatchEvent(e); return e.defaultPrevented; });
  expect(blocked).toBe(true);
  await page.click('[data-cmd=gallery]');
  await expect(page.locator('.gl-card').filter({ hasText: '조 과제' })).toBeVisible();
  await expect(page.locator('[data-gl=copy]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.click('[data-cmd=home]');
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
  await expect(page.locator('.ai-guide').nth(2)).toContainText('Gemini CLI의 개인 구글 로그인은 2026년 6월에 끝났어요');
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
  // only the last 4 characters are shown, with what it may do and what the AI did; no end date
  await expect(page.locator('#hAi .ai-state code')).toHaveText('erd_…c0d1');
  await expect(page.locator('#hAi .ai-state')).toContainText('고치기 가능');
  await expect(page.locator('#hAi .ai-state')).not.toContainText('기간');
  await expect(page.locator('#aiDays')).toHaveCount(0);
  await page.locator('.ai-log summary').click();
  await expect(page.locator('.ai-log li').first()).toContainText('ERD 고치기');
  // a read-only address
  await page.check('input[name=aiMode][value=ro]');
  await page.click('[data-ai=new]');
  await expect(page.locator('#hAi .ai-state').first()).toContainText('읽기 전용');
  await page.reload();
  await expect(page.locator('#hAi .ai-state')).toContainText('읽기 전용');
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

test('roles: the first student of a group leads it, members delete group ERDs, a reviewer only looks and comments', async ({ page }) => {
  await login(page, '조장학생', '1111', 1);
  await expect(page.locator('.home-hero .role-badge')).toHaveText('조장');
  await page.locator('[data-h=new][data-team="1조"]').click();
  await page.fill('.ask input', '조장 ERD');
  await page.click('.ask .primary');
  await expect(page.locator('#teamChipText')).toContainText('1조');
  await page.click('[data-cmd=home]');
  await page.click('#hOut');
  // the second student is a member: may delete every ERD of the group, but sets no roles
  await login(page, '조원학생', '2222', 1);
  await expect(page.locator('.home-hero .role-badge')).toHaveText('조원');
  await expect(page.locator('#hCrew li')).toHaveCount(2);
  await expect(page.locator('#hCrew select')).toHaveCount(0);
  await page.locator('[data-h=new][data-team="1조"]').click();
  await page.fill('.ask input', '조원 ERD');
  await page.click('.ask .primary');
  await expect(page.locator('#teamChipText')).toContainText('1조');
  await page.click('[data-cmd=home]');
  await expect(page.locator('#hGroup .home-del')).toHaveCount(2);
  await page.locator('[data-h=new]').last().click();
  await page.fill('.ask input', '조원 개인');
  await page.click('.ask .primary');
  await expect(page.locator('#teamChipText')).toContainText('내 ERD');
  await page.click('[data-cmd=home]');
  await page.click('#hOut');
  // the leader makes the member a reviewer
  await login(page, '조장학생', '1111', 1);
  await page.selectOption('#hCrew select[data-crew="조원학생"]', 'reviewer');
  await expect(page.locator('#hCrew select[data-crew="조원학생"]')).toHaveValue('reviewer');
  await page.click('#hOut');
  // a reviewer sees every group, makes and deletes nothing, My ERD included; opening is read-only
  await login(page, '조원학생', '2222', 1);
  await expect(page.locator('.home-hero .role-badge')).toHaveText('검토자');
  await expect(page.locator('.home-team')).toHaveCount(4);
  await expect(page.locator('[data-h=new]')).toHaveCount(0);
  await expect(page.locator('.home-del')).toHaveCount(0);
  await expect(page.locator('#hMine .home-card')).toContainText('조원 개인');
  await expect(page.locator('.home-ro').first()).toContainText('검토자는 보기와 댓글만');
  await page.locator('#hGroup .home-card').first().click();
  await expect(page.locator('#savedState')).toContainText('읽기 전용 · 검토자');
});

test('roles: a reviewer looks at other groups, and the leader hands over', async ({ page }) => {
  await login(page, '갑', '1111', 2);
  await page.locator('[data-h=new][data-team="2조"]').click();
  await page.fill('.ask input', '2조 설계');
  await page.click('.ask .primary');
  await expect(page.locator('#teamChipText')).toContainText('2조');
  await page.click('[data-cmd=home]');
  await page.click('#hOut');
  // 병 joins 2조; 갑 (leader) makes 병 a visitor, then hands the leadership to 을
  await login(page, '을', '2222', 2);
  await page.click('#hOut');
  await login(page, '병', '3333', 2);
  await page.click('#hOut');
  await login(page, '갑', '1111', 2);
  await page.selectOption('#hCrew select[data-crew="병"]', 'visitor');
  await expect(page.locator('#hCrew select[data-crew="병"]')).toHaveValue('visitor');
  const hand = page.locator('#hCrew [data-h=lead][data-name="을"]');
  await hand.click();
  await expect(hand).toHaveText('정말 넘기기');
  await hand.click();
  await expect(page.locator('.gate-msg')).toContainText('을에게 조장을 넘겼어요');
  await expect(page.locator('.home-hero .role-badge')).toHaveText('조원');
  await page.click('#hOut');
  // the visitor looks at every group and can only look
  await login(page, '병', '3333', 2);
  await expect(page.locator('.home-hero .role-badge')).toHaveText('방문자');
  await page.click('.home-team[data-team="2조"]');
  await expect(page.locator('#hGroup .home-card')).toContainText('2조 설계');
  await expect(page.locator('[data-h=new]')).toHaveCount(0);
  await expect(page.locator('.home-ro').last()).toContainText('방문자는 내 ERD를 만들거나 고칠 수 없어요');
});

test('a guest enters without a name or password and can only look', async ({ page }) => {
  await login(page, '갑', '1111', 2);
  await page.locator('[data-h=new][data-team="2조"]').click();
  await page.fill('.ask input', '2조 설계');
  await page.click('.ask .primary');
  await expect(page.locator('#teamChipText')).toContainText('2조');
  await page.click('[data-cmd=home]');
  await page.click('#hOut');
  const calls = [];
  page.on('request', (q) => { if (q.url().includes('/rpc/')) calls.push(q.url().split('/').pop()); });
  await page.click('#guestIn');
  await expect(page.locator('.home-hero h1')).toHaveText('게스트');
  await expect(page.locator('.home-team')).toHaveCount(4);
  await expect(page.locator('.home-team.mine')).toHaveCount(0);
  await expect(page.locator('#hMine, #hCrew, #hAi, [data-h=new]')).toHaveCount(0);
  await page.click('.home-team[data-team="2조"]');
  await expect(page.locator('#hGroup .home-card')).toContainText('2조 설계');
  await expect(page.locator('.home-del')).toHaveCount(0);
  // a reload keeps the guest in
  await page.reload();
  await expect(page.locator('.home-hero .role-badge')).toHaveText('게스트');
  await page.click('.home-team[data-team="2조"]');
  await page.locator('#hGroup .home-card').click();
  await expect(page.locator('#savedState')).toContainText('읽기 전용 · 게스트');
  await expect(page.locator('body')).toHaveClass(/no-copy/);
  await page.keyboard.press('n');
  await page.mouse.click(500, 400);
  await expect(page.locator('.erd-table')).toHaveCount(0);
  await page.locator('[data-cmd=ai]').first().click();
  await expect(page.locator('#aiMcp')).toContainText('게스트는 AI를 연결할 수 없어요');
  await page.keyboard.press('Escape');
  await page.locator('[data-cmd=home]').first().click();
  await page.click('#hOut');
  await expect(page.locator('#guestIn')).toBeVisible();
  expect(calls.filter((c) => /doc_set|doc_delete|erd_delete|ai_key|group_/.test(c))).toEqual([]);
});

test('joining a group: a new student waits for the leader, who accepts or turns down', async ({ page }) => {
  server.asks = true;
  try {
    // the first student of the group is in at once and leads it
    await login(page, '갑', '1111', 2);
    await expect(page.locator('.home-hero .role-badge')).toHaveText('조장');
    await expect(page.locator('#hJoin')).toBeEmpty();
    await page.locator('[data-h=new][data-team="2조"]').click();
    await page.fill('.ask input', '2조 설계');
    await page.click('.ask .primary');
    await expect(page.locator('#teamChipText')).toContainText('2조');
    await page.click('[data-cmd=home]');
    await page.click('#hOut');
    // the next one waits: My ERD only, the group's ERDs to look at
    await login(page, '을', '2222', 2);
    await expect(page.locator('#hJoin')).toContainText('2조 조장(갑)의 수락을 기다리고 있어요');
    await expect(page.locator('[data-h=new]')).toHaveCount(1);
    await expect(page.locator('.home-del')).toHaveCount(0);
    await expect(page.locator('#hCrew')).not.toContainText('을');
    await page.locator('#hGroup .home-card').click();
    await expect(page.locator('#savedState')).toContainText('읽기 전용 · 조장이 수락하기 전에는');
    await page.locator('[data-cmd=home]').first().click();
    await page.click('#hOut');
    await login(page, '병', '3333', 2);
    await page.click('#hOut');
    // the leader accepts one and turns the other down
    await login(page, '갑', '1111', 2);
    await expect(page.locator('.join-ask .join-n')).toHaveText('2');
    await page.locator('[data-h=accept][data-name="을"]').click();
    await expect(page.locator('#hCrew')).toContainText('을');
    await page.locator('[data-h=refuse][data-name="병"]').click();
    await expect(page.locator('.join-no summary')).toHaveText('거절한 요청 1명');
    await page.click('#hOut');
    await login(page, '을', '2222', 2);
    await expect(page.locator('#hJoin')).toBeEmpty();
    await expect(page.locator('[data-h=new]')).toHaveCount(2);
    await page.click('#hOut');
    // turned down: may ask another group, and leads it when nobody does yet
    await login(page, '병', '3333', 2);
    await expect(page.locator('#hJoin')).toContainText('거절했어요');
    await page.click('#hOut');
    await login(page, '병', '3333', 3);
    await expect(page.locator('.home-hero p')).toContainText('3조');
    await expect(page.locator('.home-hero .role-badge')).toHaveText('조장');
    await page.click('#hOut');
    // the page of a waiting student turns by itself; here the admin accepts
    await login(page, '정', '4444', 2);
    await expect(page.locator('#hJoin')).toContainText('수락을 기다리고');
    await page.click('#hOut');
    await page.goto('./#admin');
    await page.fill('#aCode', 'adm'); await page.fill('#aPw', 'pw'); await page.click('#admForm button');
    await page.locator('#aAcc > summary').click();
    await expect(page.locator('#aAcc [data-grp=a2] > summary')).toContainText('수락 대기 1');
    await page.locator('#aAcc [data-grp=a2] > summary').click();
    await expect(page.locator('#aAcc option[value=guest]')).toHaveCount(0);
    await page.locator('#aAcc button', { hasText: '수락·저장' }).click();
    await expect(page.locator('#aAcc [data-grp=a2] > summary')).not.toContainText('수락 대기');
  } finally { server.asks = false; }
});

test('a waiting home page opens up when the leader accepts', async ({ page }) => {
  let joined = 'wait';
  await page.route('**/rpc/group_info', (r) => r.fulfill({ json: { group: 2, role: 'member', joined, members: [{ name: '갑', role: 'leader' }], asking: [] } }));
  await page.clock.install();
  await login(page, '을', '2222', 2);
  await expect(page.locator('#hJoin')).toContainText('수락을 기다리고');
  joined = 'ok';
  await page.clock.runFor(16000);
  await expect(page.locator('.gate-msg')).toContainText('조장이 수락했어요');
  await expect(page.locator('[data-h=new]')).toHaveCount(2);
});

test('the admin moves a student to another group and changes the role', async ({ page }) => {
  await login(page, '이동학생', '1111', 1);
  await page.click('#hOut');
  await login(page, '삼조학생', '2222', 3);
  await page.click('#hOut');
  await page.goto('./#admin');
  await page.fill('#aCode', 'adm');
  await page.fill('#aPw', 'pw');
  await page.click('#admForm button');
  await page.locator('#aAcc > summary').click();
  // accounts come in one folding section per group
  await expect(page.locator('#aAcc .adm-grp > summary')).toHaveText(['1조 1명 · 조장 이동학생', '3조 1명 · 조장 삼조학생']);
  await page.locator('#aAcc [data-grp=a1] > summary').click();
  await page.selectOption('[data-acc-group="0"]', '3');
  await page.selectOption('[data-acc-role="0"]', 'leader');
  await page.locator('[data-a=acc][data-i="0"]').click();
  await expect(page.locator('#admOut .gate-msg.ok')).toContainText('이동학생을(를) 3조 조장(으)로 저장했습니다');
  await expect(page.locator('#aAcc')).toHaveAttribute('open', '');
  await expect(page.locator('#aAcc .adm-grp')).toHaveCount(1);
  await page.locator('#aAcc [data-grp=a3] > summary').click();
  // one leader per group: the former leader of 3조 is a member now
  await expect(page.locator('[data-acc-role="1"]')).toHaveValue('member');
  await page.goto('./');
  await login(page, '이동학생', '1111', 1);
  await expect(page.locator('.home-hero p')).toContainText('3조');
  await expect(page.locator('.home-hero .role-badge')).toHaveText('조장');
});

test('the admin deletes a student account after typing the word', async ({ page }) => {
  await login(page, '남을학생', '1111', 1);
  await page.click('#hOut');
  await login(page, '지울학생', '2222', 1);
  await page.locator('[data-h=new]:not([data-team="1조"])').click();
  await page.fill('.ask input', '혼자 만든 ERD');
  await page.locator('.ask .primary').click();
  await expect(page.locator('#teamChipText')).toBeVisible();
  await page.goto('./#admin');
  await page.fill('#aCode', 'adm');
  await page.fill('#aPw', 'pw');
  await page.click('#admForm button');
  await page.locator('#aAcc > summary').click();
  await page.locator('#aAcc [data-grp=a1] > summary').click();
  const del = page.getByRole('button', { name: '지울학생 계정 삭제' });
  // the button stays inside the card
  expect(await page.locator('.gate-card').evaluate((c) => [...c.querySelectorAll('[data-a=accdel]')].every((b) => b.getBoundingClientRect().right < c.getBoundingClientRect().right - 10))).toBe(true);
  // cancelled, or another word: nothing happens
  await del.click();
  await expect(page.locator('.ask')).toContainText('"지울학생"(1조) 계정과 내 ERD 1개');
  await page.locator('.ask [data-x]').click();
  await del.click();
  await page.fill('.ask input', '아니오');
  await page.locator('.ask .primary').click();
  await expect(del).toBeVisible();
  await del.click();
  await page.fill('.ask input', '삭제');
  await page.locator('.ask .primary').click();
  await expect(page.locator('#admOut .gate-msg.ok')).toContainText('지울학생의 계정과 내 ERD 1개');
  await expect(del).toHaveCount(0);
  await expect(page.getByRole('button', { name: '남을학생 계정 삭제' })).toBeVisible();
});

// ---------------------------------------------------------------- phones
const fingers = async (page, steps) => {
  const cdp = await page.context().newCDPSession(page);
  for (const [type, ...pts] of steps) await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
};
const zoomOf = (page) => page.locator('#world').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform)).then((m) => ({ x: m.e, y: m.f, zoom: m.a }));
async function groupErd(page, name) {
  await login(page, name, '1111', 2);
  await page.locator('[data-h=new][data-team="2조"]').tap();
  await page.fill('.ask input', '조 과제');
  await page.locator('.ask .primary').tap();
  await expect(page.locator('#teamChipText')).toContainText('2조');
}

test.describe('phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  test('the menu holds home, AI and notifications, and a first table is readable', async ({ page }) => {
    await groupErd(page, '이학생');
    expect((await zoomOf(page)).zoom).toBeGreaterThanOrEqual(0.8);
    await page.locator('[data-cmd=menu]').tap();
    await page.locator('#edMenu [data-cmd=notifs]').tap();
    const box = await page.locator('#notifMenu').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    await page.locator('[data-cmd=menu]').tap();
    await page.locator('#edMenu [data-cmd=ai]').tap();
    const radio = await page.locator('.modal [name=aiMode]').first().boundingBox();
    const text = await page.locator('.modal .ai-opts label').first().boundingBox();
    expect(text.height).toBeLessThan(40); // the choice and its words share one line
    expect(radio.width).toBeLessThan(24);
    // 16px or more, or iPhones zoom the page when the box gets the focus
    await page.keyboard.press('Escape');
    await page.locator('[data-panel=comments]').tap();
    expect(await page.locator('#cmtText').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
    await page.locator('.panel-close').tap();
    await page.locator('[data-cmd=menu]').tap();
    await page.locator('#edMenu [data-cmd=home]').tap();
    await expect(page.locator('#hGroup .home-card')).toContainText('조 과제');
  });

  test('a pinch that starts on a table zooms without moving it; one finger moves a read-only view', async ({ page }) => {
    await groupErd(page, '이학생');
    await page.locator('#leftbar [title*="엔티티"]').first().tap();
    await page.touchscreen.tap(130, 300);
    await expect(page.locator('.erd-table')).toHaveCount(1);
    await page.keyboard.press('Escape');
    const at = () => page.locator('.erd-table').evaluate((el) => [el.style.left, el.style.top]);
    const before = await at(), z0 = (await zoomOf(page)).zoom;
    const b = await page.locator('.erd-table .t-head').boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await fingers(page, [['touchStart', [x, y]], ['touchMove', [x + 12, y + 12]], ['touchStart', [x + 12, y + 12], [x + 60, y + 160]],
      ['touchMove', [x, y - 40], [x + 80, y + 240]], ['touchEnd']]);
    expect((await zoomOf(page)).zoom).toBeGreaterThan(z0 * 1.2);
    expect(await at()).toEqual(before);
    // the first student's ERD, seen from another group
    await page.locator('[data-cmd=menu]').tap();
    await page.locator('#edMenu [data-cmd=home]').tap();
    await page.locator('#hOut').tap();
    await login(page, '다른조학생', '3333', 3);
    await page.locator('.home-team[data-team="2조"]').tap();
    await page.locator('#hGroup .home-card').tap();
    await expect(page.locator('#savedState')).toContainText('읽기 전용');
    const v = await zoomOf(page);
    await fingers(page, [['touchStart', [200, 600]], ['touchMove', [170, 540]], ['touchMove', [150, 500]], ['touchEnd']]);
    const w = await zoomOf(page);
    expect(Math.round(w.x - v.x)).toBe(-50);
    expect(Math.round(w.y - v.y)).toBe(-100);
  });
});
