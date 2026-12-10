const {chromium}=require('playwright');const fs=require('fs');(async()=>{const b=await chromium.launch();const S='/tmp/claude-0/s/276742416755/scratchpad/';
const c=await b.newContext({viewport:{width:1440,height:900}});await c.addInitScript({path:S+'mock.js'});
const errs=[];const A=await c.newPage();A.on('pageerror',e=>errs.push('A '+e.message));
const U='http://127.0.0.1:8766/dist/';
await A.goto(U);await A.waitForTimeout(800);
await A.click('#teamChip');await A.fill('#tmNick','민수');await A.fill('#tmTeam','백엔드팀');await A.click('[data-tm=join]');await A.waitForTimeout(300);
await A.click('[data-tm=share]');await A.waitForTimeout(600);
console.log('A status:',await A.textContent('#savedState'),'| chip:',await A.textContent('#teamChipText'));
await A.screenshot({path:S+'team1.png'});await A.click('[data-close]');
const B2=await c.newPage();B2.on('pageerror',e=>errs.push('B '+e.message));
await B2.goto(U);await B2.waitForTimeout(800);
// B: same browser profile shares nick/team in localStorage; change nick
await B2.click('#teamChip');await B2.fill('#tmNick','지영');await B2.click('[data-tm=join]');await B2.waitForTimeout(400);
console.log('B list rows:',await B2.$$eval('.tm-row',e=>e.map(x=>x.innerText.replace(/\s+/g,' '))));
console.log('B status:',await B2.textContent('#savedState'));
await B2.click('[data-close]');
// A edits: add a table
const nA=await A.$$eval('#nodes > *',e=>e.length);
await A.click('[title^="New table"]');await A.mouse.click(700,820);await A.waitForTimeout(1800);
console.log('A tables',nA,'->',await A.$$eval('#nodes > *',e=>e.length),'| B tables now',await B2.$$eval('#nodes > *',e=>e.length),'| B status:',await B2.textContent('#savedState'));
await B2.screenshot({path:S+'team2.png'});
console.log('ERR',errs);await b.close()})();
