const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const S='/tmp/claude-0/s/276742416755/scratchpad/';
const p=await b.newPage({viewport:{width:1300,height:850}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:8766/dist/');await p.waitForTimeout(600);
await p.click('[data-cmd=new]');await p.click('[data-tpl=seq]');await p.waitForTimeout(300);
const nm=()=>p.$$eval('.msg',x=>x.length);
// new message: sync from 웹 화면 (p2) to DB (p4)
const cx=async(id)=>p.$eval(`[data-shape=${id}] .ll-line`,e=>{const r=e.getBoundingClientRect();return r.x+r.width/2});
await p.click('[data-tool="msg:sync"]');await p.mouse.click(await cx('p2'),700);await p.mouse.click(await cx('p4'),700);await p.waitForTimeout(200);
console.log('msgs',await nm(),'sel',await p.$eval('#panelTitle',e=>e.textContent));
// drag message up
const g=await p.$eval('.msg.sel .hit',e=>{const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]});
await p.mouse.move(g[0],g[1]);await p.mouse.down();await p.mouse.move(g[0],g[1]-40,{steps:4});await p.mouse.up();
console.log('moved y',await p.evaluate(()=>0));
// dblclick label edit
const g2=await p.$eval('.msg.sel .hit',e=>{const r=e.getBoundingClientRect();return [r.x+r.width*0.3,r.y+r.height/2]});console.log('y after drag',g[1]-g2[1]);await p.mouse.dblclick(g2[0],g2[1]);await p.keyboard.type('조회 요청');await p.keyboard.press('Enter');await p.waitForTimeout(150);
console.log('label:',await p.$eval('.msg.sel text',e=>e.textContent).catch(()=>'?'));
// add lifeline
await p.click('[data-tool="shape:lifeline"]');await p.mouse.click(1150,200);await p.waitForTimeout(150);
console.log('lifelines',await p.$$eval('.k-lifeline',x=>x.length));
await p.keyboard.press('Control+z');await p.waitForTimeout(100);console.log('after undo lifelines',await p.$$eval('.k-lifeline',x=>x.length));
await p.screenshot({path:S+'seq2.png'});
// UML: new class, edit attrs inline, connect with port drag
await p.click('[data-cmd=new]');await p.click('[data-tpl=uml]');await p.waitForTimeout(300);
await p.click('[data-tool="shape:class"]');await p.mouse.click(1050,150);await p.waitForTimeout(150);
const id=await p.$eval('.erd-shape.sel',e=>e.dataset.shape);
await p.dblclick(`[data-shape=${id}] [data-sf=attrs]`);await p.keyboard.press('Control+a');await p.keyboard.type('- code: String');await p.keyboard.press('Shift+Enter');await p.keyboard.type('- desc: String');await p.keyboard.press('Control+Enter');
console.log('attrs:',await p.$eval(`[data-shape=${id}] [data-sf=attrs]`,e=>e.innerText));
const nl=()=>p.$$eval('.lnk',x=>x.length);const l0=await nl();
await p.hover(`[data-shape=${id}]`);const port=await p.$eval(`[data-shape=${id}] .sh-port[data-port=w]`,e=>{const r=e.getBoundingClientRect();return [r.x+5,r.y+5]});
const tgt=await p.$eval('[data-shape=c3]',e=>{const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+20]});
await p.mouse.move(port[0],port[1]);await p.mouse.down();await p.mouse.move(tgt[0],tgt[1],{steps:6});await p.mouse.up();await p.waitForTimeout(150);
console.log('links',l0,'->',await nl(),'panel',await p.$eval('#panelTitle',e=>e.textContent));
await p.click('.preset-grid [data-preset=inheritance]').catch(()=>{});
await p.screenshot({path:S+'uml2.png'});
// flowchart: drag port into empty space creates connected shape
await p.click('[data-cmd=new]');await p.click('[data-tpl=flow]');await p.waitForTimeout(300);
const s0=await p.$$eval('.erd-shape',x=>x.length);
await p.hover('[data-shape=f7]');const pp=await p.$eval('[data-shape=f7] .sh-port[data-port=e]',e=>{const r=e.getBoundingClientRect();return [r.x+5,r.y+5]});
await p.mouse.move(pp[0],pp[1]);await p.mouse.down();await p.mouse.move(pp[0]+200,pp[1],{steps:6});await p.mouse.up();await p.waitForTimeout(150);
console.log('flow shapes',s0,'->',await p.$$eval('.erd-shape',x=>x.length));
// shape resize & marquee
console.log('ERR',errs);await b.close()})();
