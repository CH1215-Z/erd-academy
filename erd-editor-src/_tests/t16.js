const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1300,height:850}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:8766/dist/');await p.waitForTimeout(600);
await p.click('[data-cmd=new]');await p.click('[data-tpl=seq]');await p.waitForTimeout(300);
const g=await p.$eval('[data-msg=m3] .hit',e=>{const r=e.getBoundingClientRect();return [r.x+r.width*0.3,r.y+r.height/2]});
console.log('under:',await p.evaluate(([x,y])=>{const e=document.elementFromPoint(x,y);return e.tagName+'.'+(e.getAttribute('class')||'')+' '+(e.closest('.msg')?.dataset.msg)},g));
await p.evaluate(()=>{document.addEventListener('dblclick',e=>console.log('DBL',e.target.tagName,e.target.getAttribute('class')),true);const o=document.body.appendChild;});p.on('console',m=>console.log('pg:',m.text()));await p.mouse.dblclick(g[0],g[1]);await p.waitForTimeout(100);
console.log('inline:',await p.$('.inline-edit')!==null, await p.evaluate(()=>document.activeElement.className));
console.log('ERR',errs);await b.close()})();
