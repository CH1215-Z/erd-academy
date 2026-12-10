const {chromium}=require('playwright');const fs=require('fs');(async()=>{const S='/tmp/claude-0/s/276742416755/scratchpad/';const b=await chromium.launch();
const p=await b.newPage({viewport:{width:800,height:400}});
const svg=fs.readFileSync(S+'dump.svg','utf8');
const variants={orig:svg, nofk:svg.replace(/\.t-cols tr\.fk-hl[^}]*}/g,''), nostyle:svg.replace(/<style[\s\S]*?<\/style>/,'<style></style>')};
for(const [k,v] of Object.entries(variants)){await p.setContent(`<img id=i style="background:#222" width=740 src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(v)}">`);await p.waitForTimeout(800);await p.screenshot({path:S+`sv_${k}.png`});}
await b.close()})();
