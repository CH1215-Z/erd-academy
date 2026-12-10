(() => {
  const P='mockdb:';
  const read=(p)=>{const v=localStorage.getItem(P+p);return v?JSON.parse(v):null};
  const subs=new Set();
  const notify=()=>subs.forEach(f=>f());
  window.addEventListener('storage',e=>{if(e.key&&e.key.startsWith(P))notify()});
  const snapDoc=(p)=>{const d=read(p);return{id:p.split('/').pop(),exists:!!d,data:()=>d||undefined,metadata:{fromCache:false,hasPendingWrites:false}}};
  const docRef=(p)=>({path:p,id:p.split('/').pop(),
    get:async()=>snapDoc(p),
    set:async(b)=>{localStorage.setItem(P+p,JSON.stringify(b));notify()},
    delete:async()=>{localStorage.removeItem(P+p);notify()},
    onSnapshot:(next)=>{let last;const f=()=>{const v=localStorage.getItem(P+p);if(v!==last){last=v;next(snapDoc(p))}};subs.add(f);setTimeout(f,10);return()=>subs.delete(f)}});
  const coll=(c)=>{let ord=null,lim=1000;const q={
    orderBy:(f,d)=>{ord=[f,d];return q},limit:(n)=>{lim=n;return q},
    onSnapshot:(next)=>{let last;const f=()=>{const keys=Object.keys(localStorage).filter(k=>k.startsWith(P+c+'/')&&k.slice((P+c+'/').length).indexOf('/')<0);
      let docs=keys.map(k=>snapDoc(k.slice(P.length)));if(ord)docs.sort((a,b)=>(b.data()[ord[0]]||0)-(a.data()[ord[0]]||0));docs=docs.slice(0,lim);
      const sig=docs.map(d=>d.id+JSON.stringify(d.data().updatedAt)).join();if(sig!==last){last=sig;next({docs,size:docs.length,empty:!docs.length,docChanges:()=>[],metadata:{fromCache:false}})}};subs.add(f);setTimeout(f,10);return()=>subs.delete(f)},
    doc:(id)=>docRef(c+'/'+id)};return q};
  const db={doc:docRef,collection:coll};
  let peersCb=[];const room={presence:async(p)=>{window.__pres=p},onPeers:(f)=>{peersCb.push(f);setTimeout(()=>f({peers:[{peer:'x',isMe:true,sameTab:true,kind:'viewer',presence:{nick:'나',team:'?',dia:null}}]}),20);return()=>{}}};
  window.claude={use:async(n)=>n==='db'?db:n==='room'?room:null};
})();
