const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1440,height:900}});
const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));
const S='/tmp/claude-0/s/276742416755/scratchpad/';
await p.goto('http://127.0.0.1:8765/');await p.waitForTimeout(1000);await p.screenshot({path:S+'s0.png'});
await p.goto('http://127.0.0.1:8765/d/A2soSyPB2aE2CwXWR/');await p.waitForTimeout(1500);await p.screenshot({path:S+'s1.png'});
const btns=await p.$$eval('button,[title]',els=>els.map(e=>(e.getAttribute('title')||e.getAttribute('aria-label')||e.innerText||'').trim()).filter(Boolean));console.log(JSON.stringify([...new Set(btns)]).slice(0,2500));
console.log('ERR',errs);await b.close()})();
