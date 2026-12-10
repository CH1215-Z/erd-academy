const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const S='/tmp/claude-0/s/276742416755/scratchpad/';
const p=await b.newPage({viewport:{width:1400,height:880}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push('c:'+m.text())});
await p.goto('http://127.0.0.1:8766/dist/');await p.waitForTimeout(800);
for (const k of ['flow','seq','uml','shapes']){
  await p.click('[data-cmd=new]');await p.waitForTimeout(200);await p.click(`[data-tpl=${k}]`);await p.waitForTimeout(500);
  console.log(k,'shapes',await p.$$eval('.erd-shape',x=>x.length),'links',await p.$$eval('.lnk',x=>x.length),'msgs',await p.$$eval('.msg',x=>x.length),'tools',await p.$$eval('#leftbar .lt',x=>x.length));
  await p.screenshot({path:S+`tpl_${k}.png`});
}
console.log('ERR',errs);await b.close()})();
