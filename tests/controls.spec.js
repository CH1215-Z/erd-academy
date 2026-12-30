import { test, expect } from '@playwright/test';

// Exercise the same mouse paths on development and Pages without touching a class.
test.beforeEach(async ({ page }) => {
  await page.routeWebSocket('**/*.supabase.co/**', () => {});
  await page.route('**/*.supabase.co/**', route => route.fulfill({
    json: { token: 'mock', room: 'test', nick: '학생', class: '테스트', locked: false },
  }));
  await page.goto('./?id=mouseTest');
  await page.fill('#jName', '학생');
  await page.fill('#jPin', '1234');
  await page.click('#joinForm button');
  await expect(page.locator('#leftbar')).toBeVisible();
  page.setDefaultTimeout(4000);
});

async function entity(page, name, x = 220, y = 200) {
  await page.click('#leftbar [data-tool=table]');
  await page.mouse.click(x,y);
  await page.fill('.inline-edit',name);
  await page.keyboard.press('Enter');
  await page.fill('.inline-edit',name);
  await page.keyboard.press('Enter');
  return page.locator('.erd-table').filter({has:page.locator('.t-phy',{hasText:new RegExp('^'+name+'$')})});
}
async function field(page,name,key = false) {
  await page.click(key ? '[data-tt=addpk]' : '[data-tt=addcol]');
  await page.fill('.inline-edit',name);
  await page.keyboard.press('Enter');
  await page.fill('.inline-edit',name);
  await page.keyboard.press('Shift+Enter');
}
async function drag(page,x,y,a,b) {
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(a,b,{steps:12});
  await page.mouse.up();
}
async function dragTo(page, handle, row, offset = 0) {
  const start = await handle.boundingBox(), end = await row.boundingBox();
  await drag(page,start.x+start.width/2,start.y+start.height/2,end.x+end.width/2,end.y+end.height/2+offset);
}

test('click left tools, pan, range, frame, memo and view switches', async ({page}) => {
  const left = page.locator('#leftbar');
  await expect(left.locator('button')).toHaveCount(23);
  for (const key of ['shapes','seq','flow','uml']) {
    const b = left.locator('[data-sub='+key+']');
    await b.click();
    await expect(page.locator('.tool-column')).toHaveCount(1);
    await b.click();
    await expect(page.locator('.tool-column')).toHaveCount(0);
  }
  await entity(page,'members');
  await entity(page,'orders',630,300);
  await left.locator('[data-tool=range]').click();
  await drag(page,120,120,920,430);
  await expect(page.locator('.erd-table.sel')).toHaveCount(2);
  await left.locator('[data-tool=hand]').click();
  const t = page.locator('.erd-table').first();
  const before = await t.boundingBox();
  await drag(page,120,480,180,510);
  expect((await t.boundingBox()).x).toBe(before.x+60);
  await left.locator('[data-tool=select]').click();
  await page.mouse.click(120,520);
  await t.locator('.t-head').click();
  await expect(page.locator('.erd-table.sel')).toHaveCount(1);
  for(const view of ['logical','physical','both']){
    await left.locator('[data-view='+view+']').click();
    await expect(t.locator('.t-head [data-f]')).toHaveCount(view==='both'?2:1);
    await expect(t.locator('[data-f="t.'+(view==='physical'?'physical':'logical')+'"]')).toBeVisible();
  }
  await left.locator('[data-tool=container]').click();
  await drag(page,190,170,980,480);
  await expect(page.locator('.k-group')).toHaveCount(1);
  await left.locator('[data-tool=memo]').click();
  await page.mouse.click(280,560);
  await expect(page.locator('.erd-memo')).toBeVisible();
  await expect(page.locator('.memo-edit')).toBeFocused();
});

test('click all seven relation tools and switch both identification buttons', async ({page}) => {
  const p = await entity(page,'parent');
  await field(page,'id',true);
  const c = await entity(page,'child',740,320);
  const tools = page.locator('#leftbar [data-tool^="rel:"]');
  await expect(tools).toHaveCount(7);
  for(let i=0;i<7;i++) {
    await tools.nth(i).click();
    await p.locator('.t-head').click();
    await c.locator('.t-head').click();
    await page.click('.rel-pop [data-ident="0"]');
    await expect(c).toContainText('parent_id');
    await expect(page.locator('.rel')).toHaveCount(1);
    await page.click('#leftbar [data-ident="1"]');
    await expect(c.locator('tr.pk')).toHaveCount(1);
    await page.click('#leftbar [data-ident="0"]');
    await expect(c.locator('tr.pk')).toHaveCount(0);
    await page.keyboard.press('Delete');
    await expect(page.locator('.rel')).toHaveCount(0);
  }
  await p.locator('.t-head').click();
  await dragTo(page,page.locator('[data-tlink]'),c.locator('.t-head'));
  await page.click('.rel-pop [data-ident="1"]');
  await expect(c.locator('tr.pk')).toHaveCount(1);
});

test('all table and row buttons with real data changes', async ({page}) => {
  const t = await entity(page,'users');
  await field(page,'id',true);
  await field(page,'name');
  await field(page,'email');
  const names = t.locator('td[data-f=physical]');
  await names.nth(1).click();
  await page.click('[data-rt=down]');
  await expect(names).toHaveText(['id','email','name']);
  await page.click('[data-rt=up]');
  await expect(names).toHaveText(['id','name','email']);
  await page.click('[data-rt=key]');
  await expect(t.locator('.pk')).toHaveCount(2);
  await page.click('[data-rt=key]');
  await expect(names).toHaveText(['id','email','name']);
  await names.nth(1).click();
  await page.click('[data-rt=insert]');
  await page.fill('.inline-edit','extra');
  await page.keyboard.press('Shift+Enter');
  await page.click('[data-rt=info]');
  await page.fill('.erd-details [name=physical]','addr');
  await page.click('.erd-details [type=submit]');
  await expect(names).toHaveText(['id','email','addr','name']);
  await page.click('[data-rt=del]');
  await expect(names).toHaveText(['id','email','name']);

  await page.click('[data-tt=info]');
  await page.fill('.erd-details [name=logical]','회원');
  await page.click('.erd-details [type=submit]');
  await expect(t.locator('.t-log')).toHaveText('회원');
  await page.click('[data-tt=color]');
  await page.click('.tt-pop .cp-grid [data-color="#1C75BC"]');
  await expect(t).toHaveCSS('background-color','rgb(28, 117, 188)');
  await page.click('[data-tt=dup]');
  await expect(page.locator('.erd-table')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await t.locator('.t-head').click();
  await page.click('[data-tt=dup]');
  await page.mouse.click(700,450);
  await expect(page.locator('.inline-edit')).toHaveValue('Copy Of 회원');
  await page.keyboard.press('Escape');
  await expect(page.locator('.erd-table.sel')).toContainText('users_copy');
  await page.click('[data-tt=del]');
  await expect(page.locator('.erd-table')).toHaveCount(1);
  await expect(names).toHaveText(['id','email','name']);
});

test('row grip across multiple positions, undo, redo and reload',async ({page})=>{
  const t = await entity(page,'members');
  await field(page,'id',true);
  for (const name of ['name','email','phone','address']) await field(page,name);
  const names = t.locator('td[data-f=physical]');
  const move = async (from,to,offset) => {
    await names.nth(from).click();
    await dragTo(page,page.locator('.row-grip'),names.nth(to),offset);
  };
  await move(4,1,0);
  await expect(names).toHaveText(['id','address','name','email','phone']);
  await move(1,2,3);
  await expect(names).toHaveText(['id','name','address','email','phone']);
  await page.keyboard.press('Control+z');
  await expect(names).toHaveText(['id','address','name','email','phone']);
  await page.keyboard.press('Control+Shift+z');
  await expect(names).toHaveText(['id','name','address','email','phone']);
  await move(2,4,0);
  await expect(names).toHaveText(['id','name','email','phone','address']);
  await move(1,3,0);
  const expected = ['id','email','phone','name','address'];
  await expect(names).toHaveText(expected);
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('erd:d:mouseTest'))?.tables[0]?.columns.map(c=>c.physical))).toEqual(expected);
  await page.reload();
  await expect(names).toHaveText(expected);
});

async function place(page, tool, x=400, y=230) {
  await page.click('#subbar [data-tool="'+tool+'"]');
  await page.mouse.click(x,y);
  if (await page.locator('.shape-edit').count()) await page.keyboard.press('Escape');
}

for (const [bar,kinds] of Object.entries({
  shapes: 'rect rounded ellipse diamond cloud cube arrowR callout star pentagon trapezoid bracket brace folder server text',
  flow: 'terminator io document subprocess database preparation manual swimlane',
  uml: 'class interface package component actor initial final',
  seq: 'lifeline activation note angular frame:ref divider frame:alt frame:opt frame:loop frame:par separator'
})) test('expanded toolbar placement '+bar,async ({page})=>{
  test.setTimeout(65000);
  await page.click('[data-sub='+bar+']');
  for(const kind of kinds.split(' ')){
    await place(page,kind.includes(':') || kind==='separator' ? kind : 'shape:'+kind);
    const shape = page.locator('.erd-shape');
    await expect(shape).toHaveCount(1);
    const box = await shape.boundingBox();
    expect(Math.abs(box.x-400)).toBeLessThan(12);
    expect(Math.abs(box.y-230)).toBeLessThan(12);
    if(kind==='separator') await expect(shape).toContainText('[else]');
    if(kind.startsWith('frame:')) await expect(shape.locator('.fr-tab')).toHaveText(kind.slice(6));
    await page.keyboard.press('Control+z');
    await expect(shape).toHaveCount(0);
  }
});

test('expanded toolbar connectors and UML endpoints',async ({page})=>{
  await page.click('[data-sub=shapes]');
  await page.click('[data-sub=uml]');
  await place(page,'shape:rect');
  await place(page,'shape:rect',760,450);
  for(const kind of ['arrow','flow','inheritance','realization','association','aggregation','composition','dependency']){
    await page.click('#subbar [data-tool="link:'+kind+'"]');
    await page.mouse.click(440,260);
    await page.mouse.click(800,480);
    await expect(page.locator('.lnk')).toHaveCount(1);
    await page.keyboard.press('Control+z');
    await expect(page.locator('.lnk')).toHaveCount(0);
  }
});

test('expanded toolbar sequence messages and numbering',async ({page})=>{
  await page.click('[data-sub=seq]');
  await place(page,'shape:lifeline');
  await place(page,'shape:lifeline',730,230);
  for(const [kind,x,y,to] of [['sync',465,350,795],['reply',795,450,465]]){
    await page.click('#subbar [data-tool="msg:'+kind+'"]');
    await page.mouse.click(x,y);
    await page.mouse.click(to,y);
  }
  await expect(page.locator('.msg text')).toHaveText(['','']);
  await page.click('#subbar [data-cmd=seqNumbers]');
  await expect(page.locator('.msg text')).toHaveText(['1','2']);
});

test('key collisions and section ordering',async ({page})=>{
  const a=await entity(page,'a');
  await field(page,'Key',true);
  const b=await entity(page,'b',690,300);
  await field(page,'Key',true);
  await field(page,'Key2',true);
  await field(page,'Field');
  await page.locator('#leftbar [data-tool^="rel:"]').first().click();
  await a.locator('.t-head').click();
  await b.locator('.t-head').click();
  await page.click('.rel-pop [data-ident="0"]');
  const names=b.locator('td[data-f=physical]');
  await expect(names).toHaveText(['Key','Key2','Field','Key3']);
  await page.click('#leftbar [data-ident="1"]');
  await expect(names).toHaveText(['Key','Key2','Key3','Field']);
  await page.click('#leftbar [data-ident="0"]');
  await expect(names).toHaveText(['Key','Key2','Field','Key3']);
});

test('layout presets, SQL import and both previews', async ({page})=>{
  await page.click('[data-cmd=import]');
  await page.fill('#imIn','CREATE TABLE UX_DEMO (id INT NOT NULL, PRIMARY KEY (id)); CREATE TABLE demo2 (id INT PRIMARY KEY);');
  await page.click('#imGo');
  await expect(page.locator('.erd-table')).toHaveCount(2);
  await page.click('[data-cmd=export]');
  await expect(page.locator('#exOut')).toHaveValue(/UX_DEMO/i);
  await page.click('[data-tab=ts]');
  await expect(page.locator('#exTs')).toHaveValue(/export interface/i);
  await page.keyboard.press('Escape');
  for(const mode of ['grid','shuffle','circle','spiral','group','diag','scatter','hflow','vflow']){
    await page.click('[data-cmd=arrange]');
    await page.click('[data-lay='+mode+']');
    const [a,b]=await page.locator('.erd-table').evaluateAll(nodes=>nodes.map(el=>[el.offsetLeft,el.offsetTop]));
    expect(a).not.toEqual(b);
    if(mode==='vflow') expect(a[0]).toEqual(b[0]);
    if(mode==='hflow') expect(a[1]).toEqual(b[1]);
  }
});

test('direct text entry and separate undo for label and shape', async ({page})=>{
  await page.click('[data-sub=shapes]');
  await page.click('#subbar [data-tool="shape:rect"]');
  await page.mouse.click(360,320);
  await expect(page.locator('.shape-edit')).toBeFocused();
  await page.keyboard.insertText('학생 등록');
  await page.keyboard.press('Enter');
  await expect(page.locator('.k-rect')).toContainText('학생 등록');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.k-rect .sh-text')).not.toContainText('학생 등록');
  await page.keyboard.press('Control+z');
  await expect(page.locator('.k-rect')).toHaveCount(0);
});

test('both relationship choices for all seven tools, parallel foreign keys and diagonal routing',async ({page})=>{
  test.setTimeout(60000);
  const p = await entity(page,'student',210,140);
  await field(page,'Key',true);
  const c = await entity(page,'enrollment',420,480);
  await field(page,'Key',true);
  await field(page,'Key2',true);
  await field(page,'Field');
  const tools=page.locator('#leftbar [data-tool^="rel:"]');
  const connect=async(from,i,ident)=>{
    await tools.nth(i).click();
    await from.locator('.t-head').click();
    await c.locator('.t-head').click();
    const menu=page.locator('.rel-pop');
    const [left,right]=await menu.locator('button').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
    expect(left.right).toBeLessThan(right.left);
    expect(left.y).toEqual(right.y);
    await menu.locator('[data-ident="'+ident+'"]').click();
  };
  const names=c.locator('td[data-f=physical]');
  const lines=page.locator('.rel polyline.hit');
  const paths=()=>lines.evaluateAll(nodes=>nodes.map(n=>Array.from(n.points,p=>[p.x,p.y])));
  for(let i=0;i<7;i++) for(const ident of [0,1]){
    await connect(p,i,ident);
    await expect(names).toHaveText(ident ? ['Key','Key2','Key3','Field'] : ['Key','Key2','Field','Key3']);
    await expect(c.locator('tr.pk')).toHaveCount(ident?3:2);
    await expect(page.locator('.fk-hl')).toHaveCount(2);
    expect(await page.locator('.rel polyline:not(.hit)').getAttribute('stroke-dasharray')).toBe(ident?null:'5 3');
    const [path]=await paths();
    expect(path.some(([x,y],j)=>j && x!==path[j-1][0] && y!==path[j-1][1])).toBeTruthy();
    await page.keyboard.press('Delete');
    await expect(names).toHaveText(['Key','Key2','Field']);
  }
  await connect(p,0,0);
  await connect(p,1,0);
  await expect(names).toHaveText(['Key','Key2','Field','Key3','Key4']);
  const other=await entity(page,'teacher',590,140);
  await field(page,'Key',true);
  await connect(other,3,1);
  await expect(names).toHaveText(['Key','Key2','Key5','Field','Key3','Key4']);
  const points=await paths();
  expect(new Set(points.map(ps=>ps.at(-1).join(','))).size).toBe(3);
  await page.keyboard.press('Delete');
  await expect(names).toHaveText(['Key','Key2','Field','Key3','Key4']);
  const before=await paths();
  await drag(page,240,148,240,250);
  expect(await paths()).not.toEqual(before);
  // Pick the first line itself, even with a second one next to it.
  const point = await lines.first().evaluate(el=>{
    const pt = el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());
    return [pt.x,pt.y];
  });
  await page.mouse.click(...point);
  await expect(c.locator('tr.fk-hl td[data-f=physical]')).toHaveText('Key3');
  await page.keyboard.press('Delete');
  await expect(names).toHaveText(['Key','Key2','Field','Key4']);
  await expect(lines).toHaveCount(1);
});

test('live row preview follows pointer, shifts neighbours and cancels',async ({page})=>{
  const t = await entity(page,'members');
  for(const name of ['first','middle','last']) await field(page,name);
  const names = t.locator('td[data-f=physical]');
  await names.nth(1).click();
  const grip = page.locator('.row-grip');
  const slots = await names.evaluateAll(cells => cells.map(cell => cell.getBoundingClientRect().toJSON()));
  const h = await grip.boundingBox();
  const start = h.y+h.height/2, x=h.x+h.width/2;
  await page.mouse.move(x,start);
  await page.mouse.down();
  await page.mouse.move(x,start-5);
  const preview = t.locator('tr.drag-preview');
  await expect(preview).toContainText('middle');
  const lineColor = () => t.evaluate(el=>getComputedStyle(el,'::after').backgroundColor);
  expect(await lineColor()).toBe('rgb(255, 115, 115)');
  for(const dir of [-1,1]) {
    const dest = slots[1+dir];
    await page.mouse.move(x,dest.y+dest.height/2);
    expect(await lineColor()).toBe('rgb(85, 223, 238)');
    expect(Math.abs((await grip.boundingBox()).y+10-dest.y-dest.height/2)).toBeLessThan(1);
    expect(Math.abs((await preview.boundingBox()).y-dest.y)).toBeLessThan(1);
    await expect.poll(async()=>Math.abs((await names.nth(1+dir).boundingBox()).y-slots[1].y)).toBeLessThan(1);
  }
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
  await expect(names).toHaveText(['first','middle','last']);
  expect((await grip.boundingBox()).y).toBe(h.y);
});
test('table colour grid, compact buttons and undo',async ({page})=>{
  const t = await entity(page,'members');
  expect((await page.locator('.tt-r').boundingBox()).width).toBe(104);
  await page.click('[data-tt=color]');
  const colors = page.locator('.tt-pop .cp-grid button');
  await expect(colors).toHaveCount(84);
  expect(await colors.evaluateAll(btns=>new Set(btns.map(b=>b.offsetTop)).size)).toBe(6);
  await page.click('.tt-pop .cp-grid [data-color="#6A2D91"]');
  await expect(t).toHaveCSS('background-color','rgb(106, 45, 145)');
  await page.keyboard.press('Control+z');
  await expect(t).toHaveCSS('background-color','rgb(25, 25, 25)');
  await page.keyboard.press('Control+Shift+z');
  await page.click('[data-tt=color]');
  await expect(page.locator('.tt-pop .cp-grid [data-color="#6A2D91"]')).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.tt-pop')).toHaveCount(0);
  await page.reload();
  await expect(t).toHaveCSS('background-color','rgb(106, 45, 145)');
});

test('selecting text in a dialog and letting go outside keeps the dialog open', async ({page}) => {
  const t = await entity(page,'reports');
  await field(page,'report_type',true);
  await t.locator('td[data-f=physical]').first().click();
  await page.click('[data-rt=info]');
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('컬럼 정보');
  const box = dlg.locator('textarea, input[name=logical]').first();
  await box.fill('유형(INCIDENT/WEEKLY)');
  const b = await box.boundingBox(), d = await dlg.boundingBox();
  // press inside the field, drag past the dialog's edge, let go over the backdrop
  await drag(page, b.x + 10, b.y + b.height / 2, d.x + d.width + 80, b.y + b.height / 2);
  await expect(dlg).toBeVisible();
  await expect(box).toHaveValue('유형(INCIDENT/WEEKLY)');
  // a real click on the backdrop still closes it
  await page.mouse.click(d.x + d.width + 80, d.y + 10);
  await expect(dlg).toHaveCount(0);
});
