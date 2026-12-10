const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const S='/tmp/claude-0/s/276742416755/scratchpad/';
for(const blocked of [false,true]){const c=await b.newContext({viewport:{width:1440,height:900}});
if(blocked)await c.addInitScript(()=>{Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked')}})});
const p=await c.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:8766/dist/');await p.waitForTimeout(1200);
const t=await p.$$eval('[title],[aria-label]',els=>els.map(e=>e.getAttribute('title')||e.getAttribute('aria-label')));
console.log('blocked',blocked,'login/signup present:',t.some(x=>/log in|sign up|library/i.test(x)),'tables:',await p.$$eval('#nodes > *',e=>e.length));
await p.click('[title="New diagram"]');await p.waitForTimeout(300);const n1=await p.$$eval('#nodes > *',e=>e.length);
await p.keyboard.press('Control+z');await p.waitForTimeout(300);console.log(' new->',n1,'undo->',await p.$$eval('#nodes > *',e=>e.length));
await p.click('text=Export');await p.waitForTimeout(300);console.log(' sql ok',(await p.inputValue('#exOut')).includes('CREATE TABLE'));
await p.click('[data-tab=json]');console.log(' json ok',(await p.inputValue('#exJsonOut')).includes('erd-diagram'));
if(!blocked)await p.screenshot({path:S+'s3.png'});
console.log(' ERR',errs);await c.close()}
await b.close()})();
