const {chromium}=require('playwright');(async()=>{const S='/tmp/claude-0/s/276742416755/scratchpad/';const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1400,height:880}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:8769/d.html');await p.waitForTimeout(800);
for (const m of ['grid','shuffle','circle','spiral','hflow','vflow','group','diag','scatter']){
  await p.click('.ed-top [data-cmd=arrange], header [data-cmd=arrange] >> nth=0');await p.waitForTimeout(150);
  if(m==='grid') await p.screenshot({path:S+'lay_dlg.png'});
  await p.click(`[data-lay=${m}]`);await p.waitForTimeout(250);
  const ov=await p.$$eval('.erd-table',els=>{const r=els.map(e=>e.getBoundingClientRect());let n=0;for(let i=0;i<r.length;i++)for(let j=i+1;j<r.length;j++){const a=r[i],c=r[j];if(a.left<c.right&&c.left<a.right&&a.top<c.bottom&&c.top<a.bottom)n++;}return n;});
  console.log(m,'overlaps',ov);await p.screenshot({path:S+`lay_${m}.png`});
}
console.log('ERR',errs);await b.close()})();
