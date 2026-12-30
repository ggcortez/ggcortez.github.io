const root=self.registration.scope;
let probe;
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('message',e=>{
  if (!e.source || new URL(e.source.url).pathname!=='/receiver.html' || !e.ports[0]) return;
  const {id,base}=e.data;
  if (!/^[a-f0-9]{32}$/.test(id)) return;
  probe={id,base};
  e.ports[0].postMessage(id);
});
self.addEventListener('fetch',e=>{
  if (!probe) return;
  const {id,base}=probe;
  if (e.request.url===root) {
    const html=`<video muted playsinline></video><script>
    const v=document.querySelector('video');
    const tell=step=>parent.postMessage({step,id:'${id}',pos:v.currentTime},location.origin);
    if(navigator.serviceWorker.controller)tell('controlled');
    v.onplaying=()=>tell('playing');
    v.onended=()=>tell('ended');
    v.onerror=()=>tell('failed');
    fetch('./ping').then(r=>r.text()).then(t=>{
      if(t!=='${id}')throw Error();
      tell('streamed');v.src='./clip';v.muted=true;return v.play();
    }).catch(()=>tell('failed'));
    </script>`;
    e.respondWith(new Response(html,{headers:{'Content-Type':'text/html','Cache-Control':'no-store'}}));
  } else if (e.request.url===root+'ping') {
    e.respondWith(new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(id));c.close();}})));
  } else if (e.request.url===root+'clip') {
    let at=0;
    const stream=new ReadableStream({async pull(c){
      const r=await fetch(base+'sample.mp4',{headers:{Range:'bytes='+at+'-'+(at+1048575)},credentials:'omit',redirect:'error',cache:'no-store'});
      const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get('Content-Range'));
      if(r.status!==206||!m||+m[1]!==at||+m[3]>33554432)throw Error();
      const data=new Uint8Array(await r.arrayBuffer());
      if(!data.length||data.length>1048576||at+data.length!==+m[2]+1)throw Error();
      at+=data.length;c.enqueue(data);
      if(at===+m[3])c.close();
    }});
    e.respondWith(new Response(stream,{headers:{'Content-Type':'video/mp4','Cache-Control':'no-store'}}));
  }
});
