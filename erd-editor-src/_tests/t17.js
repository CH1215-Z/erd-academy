const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const S='/tmp/claude-0/s/276742416755/scratchpad/';
const c=await b.newContext({viewport:{width:1300,height:850}});await c.addInitScript({path:S+'mock2.js'});
const A=await c.newPage();const errs=[];A.on('pageerror',e=>errs.push(e.message));
await A.goto('http://127.0.0.1:8766/dist/');await A.waitForTimeout(500);
const tk=await A.evaluate(()=>'t'+Array.from(new TextEncoder().encode('qa팀')).map(b=>b.toString(16).padStart(2,'0')).join(''));
await A.evaluate((tk)=>{const D={name:'예전',tables:[{id:'t1',logical:'회원',physical:'users',x:40,y:40,color:'default',columns:[{id:'c1',logical:'아이디',physical:'id',type:'BIGINT',pk:true,nn:true}]},{id:'t2',logical:'주문',physical:'orders',x:400,y:40,color:'default',columns:[{id:'c2',logical:'아이디',physical:'id',type:'BIGINT',pk:true,nn:true}]}],relations:[],memos:[],domains:[]};
 localStorage.setItem(`mockdb:teams/${tk}/diagrams/dold`,JSON.stringify({name:'예전 공유',tables:D.tables.length,data:JSON.stringify(D),updatedBy:'x',updatedAt:Date.now()}));},tk);
await A.click('#teamChip');await A.fill('#tmNick','qa');await A.fill('#tmTeam','qa팀');await A.click('[data-tm=join]');await A.waitForTimeout(500);
await A.click('[data-tm=open]');await A.waitForTimeout(2500);await A.click('[data-close]');
console.log('tables',await A.$$eval('.erd-table',x=>x.length),'items written',await A.evaluate((tk)=>Object.keys(localStorage).filter(k=>k.startsWith(`mockdb:teams/${tk}/diagrams/dold/items/`)).length,tk),
 'parent has data:',await A.evaluate((tk)=>'data' in JSON.parse(localStorage.getItem(`mockdb:teams/${tk}/diagrams/dold`)),tk),'status',await A.textContent('#savedState'));
await A.reload();await A.waitForTimeout(2500);console.log('after reload tables',await A.$$eval('.erd-table',x=>x.length),await A.textContent('#savedState'));
console.log('ERR',errs);await b.close()})();
