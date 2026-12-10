const {chromium}=require('playwright');const fs=require('fs');(async()=>{const S='/tmp/claude-0/s/276742416755/scratchpad/';const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1400,height:880}});
await p.addInitScript(()=>{const d=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');Object.defineProperty(HTMLImageElement.prototype,'src',{set(v){if(String(v).startsWith('data:image/svg'))window.__svg=v;d.set.call(this,v)},get(){return d.get.call(this)}});});
await p.goto('http://127.0.0.1:8769/d.html');await p.waitForTimeout(800);
await p.click('[data-cmd=export]');await p.click('[data-tab=img]');await p.waitForTimeout(3000);
const v=await p.evaluate(()=>window.__svg||'');const txt=decodeURIComponent(v.slice(v.indexOf(',')+1));fs.writeFileSync(S+'dump.svg',txt);
console.log(txt.length,(txt.match(/erd-table/g)||[]).length);await b.close()})();
