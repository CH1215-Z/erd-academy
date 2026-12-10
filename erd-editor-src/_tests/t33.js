const {chromium}=require('playwright');(async()=>{const S='/tmp/claude-0/s/276742416755/scratchpad/';const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1400,height:880}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text())});
await p.goto('http://127.0.0.1:8769/d.html');await p.waitForTimeout(800);
await p.click('[data-cmd=export]');await p.click('[data-tab=img]');await p.waitForTimeout(3000);
const pv=await p.$('#exPrev img, #exPrev canvas');if(pv) await pv.screenshot({path:S+'prev.png'});
console.log('ERR',errs);await b.close()})();
