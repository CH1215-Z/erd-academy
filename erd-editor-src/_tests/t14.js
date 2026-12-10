const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const S='/tmp/claude-0/s/276742416755/scratchpad/';
const c=await b.newContext({viewport:{width:1300,height:850}});await c.addInitScript({path:S+'mock2.js'});
const errs=[];const U='http://127.0.0.1:8766/dist/';
const A=await c.newPage();A.on('pageerror',e=>errs.push('A '+e.message));
await A.goto(U);await A.waitForTimeout(600);
await A.click('#teamChip');await A.fill('#tmNick','민수');await A.fill('#tmTeam','백엔드팀');await A.click('[data-tm=join]');await A.waitForTimeout(200);await A.click('[data-close]');
await A.click('[data-cmd=new]');await A.click('[data-tpl=flow]');await A.waitForTimeout(300);
await A.click('#teamChip');await A.click('[data-tm=share]');await A.waitForTimeout(1500);await A.click('[data-close]');
console.log('A status:',await A.textContent('#savedState'));
const B=await c.newPage();B.on('pageerror',e=>errs.push('B '+e.message));
await B.goto(U);await B.waitForTimeout(1500);
await B.click('#teamChip');await B.fill('#tmNick','지영');await B.click('[data-tm=join]');await B.waitForTimeout(300);await B.click('[data-close]');
const cnt=async(p)=>(await p.$$eval('.erd-shape',x=>x.length))+'/'+(await p.$$eval('.lnk',x=>x.length));
console.log('B shapes/links',await cnt(B),'A',await cnt(A),'B status',await B.textContent('#savedState'),'| peers B:',await B.textContent('#peers'));
const txt=(p,id)=>p.$eval(`[data-shape="${id}"] [data-sf=text]`,e=>e.textContent);
// simultaneous edits to two different shapes
const edit=async(p,id,t)=>{await p.dblclick(`[data-shape="${id}"] [data-sf=text]`);await p.keyboard.press('Control+a');await p.keyboard.type(t);await p.keyboard.press('Enter');};
await Promise.all([edit(A,'f2','A가 고침'),edit(B,'f4','B가 고침')]);await A.waitForTimeout(1500);
console.log('diff shapes  A:',await txt(A,'f2'),'|',await txt(A,'f4'),'  B:',await txt(B,'f2'),'|',await txt(B,'f4'));
// same shape, different fields at once: A text, B fill
await Promise.all([edit(A,'f6','동시 수정'),(async()=>{await B.click('[data-shape="f6"] [data-sf=text]');await B.click('.ed-rbar [data-cmd=panel]');await B.click('.sw[data-kind=fill][data-color=pink]');})()]);
await A.waitForTimeout(1800);
const fillOf=(p)=>p.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('erd:t:')))).shapes.find(x=>x.id==='f6').fill);
console.log('same shape  A text:',await txt(A,'f6'),' B text:',await txt(B,'f6'),' fill A/B:',await A.$eval('[data-shape=f6] polygon, [data-shape=f6] rect',e=>e.getAttribute('fill')),await B.$eval('[data-shape=f6] polygon, [data-shape=f6] rect',e=>e.getAttribute('fill')));
// cursor of A visible in B
await A.mouse.move(400,300);await A.mouse.move(420,320);await B.waitForTimeout(400);
console.log('B sees cursors:',await B.$$eval('.rcur',x=>x.map(e=>e.textContent)), 'rsel:',await B.$$eval('.rsel',x=>x.length));
// live drag: A drags f7; B sees it move mid-drag
const box=await A.$eval('[data-shape=f7]',e=>{const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]});
const before=await B.$eval('[data-shape=f7]',e=>e.style.left);
await A.mouse.move(box[0],box[1]);await A.mouse.down();for(let i=1;i<=10;i++){await A.mouse.move(box[0]+i*15,box[1]);await A.waitForTimeout(30)}
await B.waitForTimeout(200);const mid=await B.$eval('[data-shape=f7]',e=>e.style.left);
await A.mouse.up();await A.waitForTimeout(3000);
console.log('live drag B left:',before,'-> mid',mid,'-> final',await B.$eval('[data-shape=f7]',e=>e.style.left),'A final',await A.$eval('[data-shape=f7]',e=>e.style.left));
// B adds a shape; A undoes its own last change (drag) — B's shape must stay
await B.click('[data-tool="shape:process"]');await B.mouse.click(900,700);await B.waitForTimeout(1200);
console.log('after B add  A',await cnt(A),'B',await cnt(B));
await A.click('#canvas',{position:{x:1100,y:120}});await A.keyboard.press('Control+z');await A.waitForTimeout(1500);
console.log('after A undo  A',await cnt(A),'B',await cnt(B),'A f7',await A.$eval('[data-shape=f7]',e=>e.style.left),'B f7',await B.$eval('[data-shape=f7]',e=>e.style.left));
// delete on B
await B.click('[data-shape="f5"] [data-sf=text]');await B.keyboard.press('Delete');await A.waitForTimeout(1500);
console.log('after B delete  A',await cnt(A),'B',await cnt(B));
console.log('status A:',await A.textContent('#savedState'),'| B:',await B.textContent('#savedState'));
await B.screenshot({path:S+'rt_b.png'});
console.log('ERR',errs);await b.close()})();
