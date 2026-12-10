const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const S='/tmp/claude-0/s/276742416755/scratchpad/';
const p=await b.newPage({viewport:{width:1500,height:950}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push('c:'+m.text())});
await p.goto('http://127.0.0.1:8766/dist/');await p.waitForTimeout(800);
await p.click('[data-cmd=new]');await p.waitForTimeout(200);await p.click('[data-tpl=blankFlow]');await p.waitForTimeout(400);
await p.click('[data-cmd=palette]');await p.click('[data-pal=shapes]');await p.waitForTimeout(200);
await p.click('.more-btn');await p.waitForTimeout(200);
const n=await p.$$eval('#palMenu .more-grid button',x=>x.length);console.log('popover items',n);
await p.screenshot({path:S+'more_pop.png'});
const kinds=await p.$eval('#palMenu .more-grid',g=>[...g.querySelectorAll('button')].map(b=>b.dataset.tool));
await p.keyboard.press('Escape');
const c=await p.$('#canvas');const bb=await c.boundingBox();
let i=0;for(const k of kinds){await p.click('.more-btn');await p.click(`#palMenu [data-tool="${k}"]`);await p.mouse.click(bb.x+150+(i%6)*190,bb.y+110+Math.floor(i/6)*170);i++;}
console.log('shapes',await p.$$eval('.erd-shape',x=>x.length));
// fit and screenshot
await p.click('[data-cmd=fit]');await p.waitForTimeout(300);await p.mouse.click(bb.x+5,bb.y+bb.height-5);await p.screenshot({path:S+'more_shapes.png'});
// rotation via panel: select the first shape
await p.click('.ed-rbar [data-cmd=panel]');await p.waitForTimeout(200);const s1=await p.$('.erd-shape.k-arrowR');await s1.click();await p.waitForTimeout(150);
await p.click('[data-act=srot][data-deg="90"]');await p.waitForTimeout(150);
console.log('rot after panel',await p.$eval('.erd-shape.k-arrowR',e=>e.style.transform));
// rotate handle drag
const h=await p.$('.erd-shape.k-arrowR .sh-rot');const hb=await h.boundingBox();const sb=await (await p.$('.erd-shape.k-arrowR')).boundingBox();
await p.mouse.move(hb.x+6,hb.y+6);await p.mouse.down();await p.mouse.move(sb.x+sb.width/2+100,sb.y+sb.height/2+100,{steps:5});await p.mouse.up();
console.log('rot after handle',await p.$eval('.erd-shape.k-arrowR',e=>e.style.transform));
await p.keyboard.press('Control+z');await p.waitForTimeout(100);console.log('undo',await p.$eval('.erd-shape.k-arrowR',e=>e.style.transform));
// swimlane in flow palette
await p.click('[data-cmd=new]');await p.waitForTimeout(200);await p.click('[data-tpl=blankFlow]');await p.waitForTimeout(400);
await p.click('[data-cmd=palette]');await p.click('[data-pal=flow]');await p.waitForTimeout(150);await p.click('#leftbar [data-tool="shape:swimlane"]');await p.mouse.click(bb.x+500,bb.y+150);
await p.click('#leftbar [data-tool="shape:process"]');await p.mouse.click(bb.x+500,bb.y+250);
const lane=await p.$('.sl-lane[data-sf="lane:1"]');const lb=await lane.boundingBox();await p.mouse.dblclick(lb.x+lb.width/2,lb.y+lb.height/2);await p.waitForTimeout(150);
await p.keyboard.type('매니저');await p.keyboard.press('Enter');await p.waitForTimeout(150);
console.log('lanes',await p.$$eval('.sl-lane span',x=>x.map(e=>e.textContent)));
// move swimlane by title carries process
const px0=await p.$eval('.erd-shape.k-process',e=>e.style.left);
const t=await (await p.$('.sl-title')).boundingBox();await p.mouse.move(t.x+t.width/2,t.y+t.height/2);await p.mouse.down();await p.mouse.move(t.x+t.width/2+80,t.y+t.height/2+20,{steps:4});await p.mouse.up();
console.log('process moved',px0,'->',await p.$eval('.erd-shape.k-process',e=>e.style.left));
await p.click('.sl-title');await p.waitForTimeout(150);await p.click('[data-act=laneadd]');await p.waitForTimeout(150);
console.log('lanes after add',await p.$$eval('.sl-lane',x=>x.length));
// uml package/component
await p.click('[data-cmd=palette]');await p.click('[data-pal=uml]');
await p.click('#leftbar [data-tool="shape:package"]');await p.mouse.click(bb.x+500,bb.y+550);
await p.click('#leftbar [data-tool="shape:component"]');await p.mouse.click(bb.x+560,bb.y+640);
await p.mouse.click(bb.x+5,bb.y+bb.height-5);await p.screenshot({path:S+'lanes.png'});
console.log('ERR',errs);await b.close()})();
