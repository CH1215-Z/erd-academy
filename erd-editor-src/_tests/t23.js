const {chromium}=require('playwright');(async()=>{const S='/tmp/claude-0/s/276742416755/scratchpad/';const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1400,height:880}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());
await p.goto('http://127.0.0.1:8769/d.html');await p.waitForTimeout(800);
const names=await p.$$eval('.erd-table .t-phy',x=>x.map(e=>e.textContent));console.log(names);
const T=(n)=>p.locator(`.erd-table:has(.t-phy:text-is("${n}"))`);
// select orders by header
const ob=await T('orders').boundingBox();await p.mouse.click(ob.x+40,ob.y+10);await p.waitForTimeout(200);
console.log('tools',await p.$$eval('#ttools [data-tt]',x=>x.length));
// click a row (status)
const row=T('orders').locator('tr[data-col] >> nth=2');await row.click();await p.waitForTimeout(200);
console.log('rowsel',await p.$$eval('tr.rowsel',x=>x.length),'rowtools',await p.$$eval('#ttools [data-rt]',x=>x.map(e=>e.dataset.rt)));
await p.screenshot({path:S+'tt1.png',clip:{x:ob.x-60,y:ob.y-50,width:500,height:220}});
// click cell again -> inline edit
await row.locator('[data-f=physical]').click();await p.waitForTimeout(200);console.log('inline',await p.$eval('.inline-edit',e=>e.value).catch(()=>null));
await p.keyboard.press('Escape');
// hover FK row user_id in orders
await T('orders').locator('tr[data-col] >> nth=1').hover();await p.waitForTimeout(200);
console.log('hl rows',await p.$$eval('tr.fk-hl',x=>x.length),'hl rel',await p.$$eval('.rel.hl',x=>x.length));
await p.screenshot({path:S+'tt2.png'});
// add column via blue +
await p.mouse.click(ob.x+40,ob.y+10);await p.click('#ttools [data-tt=addcol]');await p.waitForTimeout(200);
await p.keyboard.type('메모');await p.keyboard.press('Enter');await p.waitForTimeout(200);
console.log('orders cols',await T('orders').locator('tr[data-col]').count(),await T('orders').locator('tr[data-col] >> nth=-1').innerText());
// grip drag: select row 0 (id) of products? use categories -> reviews relation
const cb=await T('categories').boundingBox();await p.mouse.click(cb.x+40,cb.y+10);
{const rb=await T('categories').locator('tr[data-col] >> nth=0').boundingBox();await p.mouse.click(rb.x+60,rb.y+8);}await p.waitForTimeout(200);
const g=await p.$('#ttools [data-grip]');const gb=await g.boundingBox();
const rv=await T('reviews').boundingBox();
await p.mouse.move(gb.x+10,gb.y+10);await p.mouse.down();await p.mouse.move(rv.x+50,rv.y+40,{steps:8});await p.waitForTimeout(200);
console.log('zones',await p.$$eval('.relzones .rz',x=>x.length),'tgt',await p.$$eval('.rel-tgt',x=>x.length));
const z=await p.$('.rz[data-zone="1"]');const zb=await z.boundingBox();await p.mouse.move(zb.x+50,zb.y+50,{steps:8});await p.waitForTimeout(100);
await p.screenshot({path:S+'tt3.png'});
await p.mouse.up();await p.waitForTimeout(300);
console.log('reviews cols',await T('reviews').locator('tr[data-col]').allInnerTexts());
// reorder: in orders move last col to top
await p.mouse.click(ob.x+40,ob.y+10);
{const rb=await T('orders').locator('tr[data-col] >> nth=-1').boundingBox();await p.mouse.click(rb.x+60,rb.y+8);}await p.waitForTimeout(100);
const g2=await (await p.$('#ttools [data-grip]')).boundingBox();const r0=await T('orders').locator('tr[data-col] >> nth=1').boundingBox();
await p.mouse.move(g2.x+10,g2.y+10);await p.mouse.down();await p.mouse.move(r0.x+30,r0.y+3,{steps:6});await p.mouse.up();await p.waitForTimeout(200);
console.log('orders order',(await T('orders').locator('tr[data-col] td[data-f=physical]').allInnerTexts()).join(','));
console.log('ERR',errs);await b.close()})();
