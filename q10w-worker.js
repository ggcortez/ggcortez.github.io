const root=self.registration.scope;
let probe;
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('message',e=>{
  if (!e.source || new URL(e.source.url).pathname!=='/receiver.html' || !e.ports[0]) return;
  const {id,base}=e.data;
  if (!/^[a-f0-9]{32}$/.test(id)) return;
  const u=new URL(base);
  if (u.protocol!=='http:' || u.pathname!=='/'+id+'/' || u.search || u.hash || u.username || u.password || !/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)) return;
  probe={id,base:u.href};
  e.ports[0].postMessage(id);
});
self.addEventListener('fetch',e=>{
  if (!probe) return;
  const {id,base}=probe;
  const options={credentials:'omit',redirect:'error',cache:'no-store'};
  if (e.request.url===root) {
    const html=`<video muted playsinline width="320" height="180"></video><script>
    const v=document.querySelector('video'),base=${JSON.stringify(base)};
    const tell=step=>parent.postMessage({step,id:'${id}',pos:v.currentTime},location.origin);
    const mark=name=>fetch(base+'diag-'+name,{credentials:'omit',redirect:'error',cache:'no-store'}).catch(()=>{});
    const read=async url=>{
      const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),3000);
      try {
        const r=await fetch(url,{headers:{Range:'bytes=4096-8191'},signal:ctl.signal,credentials:'omit',redirect:'error',cache:'no-store'});
        return r.ok && (await r.arrayBuffer()).byteLength===4096;
      }catch(_){return false;}finally{clearTimeout(timer);}
    };
    function play(label,url){
      return new Promise(resolve=>{
        let done=false;
        const finish=async code=>{
          if(done)return;
          done=true;clearTimeout(timer);
          await mark(label+'-'+code);
          resolve(code==='end');
        };
        const timer=setTimeout(()=>finish('timeout'),14500);
        v.onplaying=()=>{tell('playing');mark(label+'-playing')};
        v.onended=()=>finish('end');
        v.onerror=()=>finish('media'+(v.error?v.error.code:0));
        v.muted=true;v.src=url;
        v.play().catch(err=>finish('reject-'+err.name));
      });
    }
    (async()=>{
      if(navigator.serviceWorker.controller)tell('controlled');
      if(await (await fetch('./ping')).text()!=='${id}')throw Error();
      tell('streamed');
      await mark('revision2');
      await mark(await read(base+'page')?'child-ok':'child-fail');
      await mark(await read('./check')?'worker-ok':'worker-fail');
      await mark(v.canPlayType('video/mp4; codecs="avc1.640029"')?'avc-ok':'avc-unknown');
      if(await play('stream','./clip'))return tell('ended');
      if(await play('direct',base+'sample.mp4'))return tell('ended');
      tell('failed');
    })().catch(()=>tell('failed'));
    </script>`;
    e.respondWith(new Response(html,{headers:{'Content-Type':'text/html','Cache-Control':'no-store'}}));
  } else if (e.request.url===root+'ping') {
    e.respondWith(new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(id));c.close();}})));
  } else if (e.request.url===root+'check') {
    e.respondWith((async()=>{
      const r=await fetch(base+'page',{...options,headers:{Range:'bytes=4096-8191'}});
      if (r.status!==206||r.headers.get('X-Session')!==id)throw Error();
      const d=await r.arrayBuffer();
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',d)),x=>x.toString(16).padStart(2,'0')).join('');
      if (r.headers.get('X-Page')!==digest)throw Error();
      return new Response(d);
    })());
  } else if (e.request.url===root+'clip') {
    let at=0;
    const stream=new ReadableStream({async pull(c){
      const r=await fetch(base+'sample.mp4',{...options,headers:{Range:'bytes='+at+'-'+(at+1048575)}});
      const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(r.headers.get('Content-Range'));
      if(r.status!==206||!m||+m[1]!==at||+m[3]>33554432)throw Error();
      const data=new Uint8Array(await r.arrayBuffer());
      if(!data.length||data.length>1048576||at+data.length>+m[3]||at+data.length!==+m[2]+1)throw Error();
      at+=data.length;c.enqueue(data);
      if(at===+m[3])c.close();
    }});
    e.respondWith(new Response(stream,{headers:{'Content-Type':'video/mp4','Cache-Control':'no-store'}}));
  }
});
