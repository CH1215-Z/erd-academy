const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const S='/tmp/claude-0/s/276742416755/scratchpad/';
const c=await b.newContext({viewport:{width:1400,height:880}});await c.addInitScript({path:S+'mock2.js'});
const errs=[];const U='http://127.0.0.1:8766/dist/';
const A=await c.newPage();A.on('pageerror',e=>errs.push('A '+e.message));A.on('dialog',d=>d.accept());
await A.goto(U);await A.waitForTimeout(600);
await A.click('#teamChip');await A.fill('#tmNick','민수');await A.fill('#tmTeam','백엔드팀');await A.click('[data-tm=join]');await A.waitForTimeout(200);await A.click('[data-close]');
await A.click('[data-cmd=new]');await A.click('[data-tpl=flow]');await A.waitForTimeout(300);
await A.click('#teamChip');await A.click('[data-tm=share]');await A.waitForTimeout(1500);await A.click('[data-close]');
const B=await c.newPage();B.on('pageerror',e=>errs.push('B '+e.message));B.on('dialog',d=>d.accept());
await B.goto(U);await B.waitForTimeout(1500);
await B.click('#teamChip');await B.fill('#tmNick','지영');await B.click('[data-tm=join]');await B.waitForTimeout(300);await B.click('[data-close]');
await B.waitForTimeout(800);
// A edits a shape -> log
const edit=async(p,id,t)=>{await p.dblclick(`[data-shape="${id}"] [data-sf=text]`);await p.keyboard.press('Control+a');await p.keyboard.type(t);await p.keyboard.press('Enter');};
await edit(A,'f2','주문 확인');await A.waitForTimeout(400);
await edit(B,'f4','결제 처리');await A.waitForTimeout(1200);
await B.click('[data-panel=history]');await B.waitForTimeout(300);
console.log('B log:',await B.$$eval('.hlog li',x=>x.map(e=>e.innerText.replace(/\s+/g,' ').trim())));
// B reverts A's edit
const rv=await B.$$('.hlog [data-act=logrevert]');await rv[rv.length-1].click();await B.waitForTimeout(1500);
console.log('after revert A f2:',await A.$eval('[data-shape=f2] [data-sf=text]',e=>e.textContent),' f4 kept:',await A.$eval('[data-shape=f4] [data-sf=text]',e=>e.textContent));
// snapshot from A seen by B
await A.click('[data-panel=snapshots]');await A.fill('#snapName','1차 검토');await A.click('[data-act=snapsave]');await A.waitForTimeout(1200);
await B.click('[data-panel=snapshots]');await B.waitForTimeout(300);
console.log('B snaps:',await B.$$eval('.snap',x=>x.map(e=>e.innerText.replace(/\s+/g,' ').trim())));
// B changes then restores snapshot
await edit(B,'f6','바뀜');await B.waitForTimeout(500);
await B.click('[data-panel=snapshots]');await B.waitForTimeout(200);await B.click('[data-act=snaprestore]');await A.waitForTimeout(1500);
console.log('after restore A f6:',await A.$eval('[data-shape=f6] [data-sf=text]',e=>e.textContent));
// comments: A selects f3 and comments
await A.click('[data-panel=comments]');await A.waitForTimeout(200);
await A.click('[data-shape=f3] [data-sf=text]');await A.waitForTimeout(200);
console.log('A comment target:',await A.$eval('.cm-new .lbl',e=>e.innerText));
await A.fill('#cmtText','이 단계 이름 바꿀까요?');await A.keyboard.press('Control+Enter');await A.waitForTimeout(1200);
console.log('B badges:',await B.$$eval('.cbadge',x=>x.map(e=>e.innerText.trim())),'count',await B.textContent('#cmtCount'));
await B.click('.cbadge');await B.waitForTimeout(300);
console.log('B comments:',await B.$$eval('.cm-th',x=>x.map(e=>e.innerText.replace(/\s+/g,' ').trim())));
await B.click('[data-act=cmtreply]');await B.fill('#cmtRep','좋아요, 바꿉시다');await B.keyboard.press('Enter');await B.waitForTimeout(1200);
console.log('A thread:',await A.$$eval('.cm-th',x=>x.map(e=>e.innerText.replace(/\s+/g,' ').trim())));
await A.click('[data-act=cmtresolve]');await A.waitForTimeout(1200);
console.log('B badges after resolve:',await B.$$eval('.cbadge',x=>x.length),'count',JSON.stringify(await B.textContent('#cmtCount')));
await A.screenshot({path:S+'cmt_A.png'});
// reload B: log persists
await B.reload();await B.waitForTimeout(2000);await B.click('[data-panel=history]');await B.waitForTimeout(300);
console.log('B log after reload:',await B.$$eval('.hlog li',x=>x.length));
await B.screenshot({path:S+'hist_B.png'});
// visibility dialog
await A.click('[data-cmd=lock]');await A.waitForTimeout(200);console.log('vis:',(await A.$eval('.vis',e=>e.innerText)).slice(0,80));
console.log('ERR',errs);await b.close()})();
