const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');

function precache(){
 const sw=read('sw.js'),block=sw.match(/\/\* PRECACHE:START[^\n]*\*\/\n([\s\S]*?)\/\* PRECACHE:END \*\//);
 assert.ok(block,'sw.js has a generated precache block');
 const ctx={};vm.runInNewContext(block[1].replace(/const /g,'this.'),ctx);
 return {version:ctx.VERSION,list:ctx.PRECACHE};
}

test('sw.js never precaches or caches OpenStreetMap tiles or any external host',()=>{
 const sw=read('sw.js'),{list}=precache();
 assert.ok(Array.isArray(list)&&list.length>=5);
 for(const url of list){
  assert.ok(url.startsWith('./'),'local only: '+url);
  assert.ok(!/tile\.openstreetmap\.org|openstreetmap|:\/\//i.test(url),url);
 }
 assert.equal((sw.match(/tile\.openstreetmap\.org/g)||[]).length,0,'no literal tile URL anywhere in sw.js');
 assert.match(sw,/NEVER_CACHE_HOSTS = \/\(\^\|\\\.\)tile\\\.openstreetmap\\\.org\$\/i/);
 assert.match(sw,/url\.origin !== self\.location\.origin \|\| NEVER_CACHE_HOSTS\.test\(url\.hostname\)\) return;/,'cross-origin requests are not intercepted');
 assert.ok(!/img\//.test(JSON.stringify(list)),'map art is cached on demand, not precached');
});

test('sw.js precaches the App Shell: index, manifest, icons, every versioned local JS/CSS and data/*.js',()=>{
 const {list,version}=precache(),html=read('index.html');
 assert.ok(!list.includes('./index.html'));
 assert.match(version,/^[0-9a-f]{16}$/,'stamped by tools/version_assets.py');
 for(const u of ['./','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png'])assert.ok(list.includes(u),u);
 const local=[...html.matchAll(/(?:src|href)="([^"?:]+\.(?:js|css)\?v=[0-9a-f]+)"/g)].map(m=>'./'+m[1]);
 assert.ok(local.length>=10);
 for(const u of local)assert.ok(list.includes(u),'precached '+u);
 for(const f of ['trips','maintenance','achievement-catalog','achievement-visits'])assert.ok(list.some(u=>u.startsWith('./data/'+f+'.js?v=')),f);
 for(const u of list)assert.ok(fs.existsSync(path.join(root,u==='./'?'index.html':u.slice(2).split('?')[0])),'exists '+u);
});

test('sw.js routing behaves: network-first shell, cache-first versioned assets, SWR images, tiles untouched',async()=>{
 const listeners={},put=[],cached=new Map();
 const cache={addAll:async()=>{},match:async r=>cached.get(typeof r==='string'?r:r.url),put:async(r,res)=>{put.push(typeof r==='string'?r:r.url);}};
 const ctx={URL,Request:class{constructor(u){this.url=u;}},Response:{error:()=>'ERR'},console,
  self:{location:{origin:'https://x.test'},registration:{scope:'https://x.test/app/'},addEventListener:(k,f)=>listeners[k]=f,skipWaiting(){},clients:{claim(){}}},
  caches:{open:async()=>cache,keys:async()=>[],delete:async()=>true},
  fetch:async req=>({ok:true,clone(){return this;},url:req.url||req})};
 vm.runInNewContext(read('sw.js'),ctx);
 function dispatch(url,mode){let responded=null;listeners.fetch({request:{url,method:'GET',mode},respondWith:p=>responded=p,waitUntil(){}});return responded;}
 assert.equal(dispatch('https://tile.openstreetmap.org/5/27/12.png','no-cors'),null,'OSM tile not intercepted');
 assert.equal(dispatch('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js','no-cors'),null);
 assert.equal(dispatch('https://x.test/app/tests/browser.html','navigate'),null,'test pages untouched');
 await dispatch('https://x.test/app/','navigate');assert.ok(put.includes('./'),'shell refreshed from network');
 await dispatch('https://x.test/app/travel-mode.js?v=abc','no-cors');assert.ok(put.includes('https://x.test/app/travel-mode.js?v=abc'));
 await dispatch('https://x.test/app/img/hokkaido-2027-v4.webp','no-cors');assert.ok(put.includes('https://x.test/app/img/hokkaido-2027-v4.webp'));
 assert.ok(!put.some(u=>/openstreetmap/.test(u)));
});

test('manifest, registration, and deploy workflow ship the PWA files',()=>{
 const m=JSON.parse(read('manifest.webmanifest'));
 assert.equal(m.start_url,'./');assert.equal(m.display,'standalone');assert.ok(m.name&&m.short_name&&m.background_color&&m.theme_color);
 for(const icon of m.icons)assert.ok(fs.existsSync(path.join(root,icon.src)),icon.src);
 assert.ok(m.icons.some(i=>i.sizes==='512x512')&&m.icons.some(i=>i.sizes==='192x192'));
 const html=read('index.html');
 assert.match(html,/<link rel="manifest" href="manifest\.webmanifest">/);
 assert.match(html,/if\(!\("serviceWorker" in navigator\)\|\|!\/\^https\?:\$\/\.test\(location\.protocol\)\)return;/,'never registers on file://');
 const yml=read('.github/workflows/pages.yml');
 for(const f of ['sw.js','manifest.webmanifest','trip-todo.js','cp -R icons deploy-site/icons'])assert.ok(yml.includes(f),f);
});

test('Leaflet and web fonts load without blocking itinerary text; OSM attribution stays visible',()=>{
 const html=read('index.html');
 assert.match(html,/<script defer src="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.js"/);
 assert.ok(!/<link href="https:\/\/fonts\.googleapis\.com[^>]*rel="stylesheet">/.test(html),'fonts are not render-blocking');
 assert.match(html,/rel="preload" as="style" href="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.css"[\s\S]*?onload=/);
 assert.ok(!/attributionControl:\s*false/.test(html),'never hides OSM attribution');
 assert.match(html,/OpenStreetMap<\/a> contributors/);
 assert.ok(!/buildMiniMap|L\.circleMarker/.test(html),'no per-card Leaflet mini maps');
 assert.match(html,/class="card-thumb" src="'\+esc\(thumbPath\(t\.mapArt\)\)\+'" alt="" loading="lazy" decoding="async"/);
 assert.match(html,/@media\(prefers-reduced-motion:reduce\)/);
});

test('activation preserves other scopes and runtime writes survive quota failures',async()=>{
 const keys=new Set(['tj-shell-legacy']);
 function worker(path){
  const handlers={},waits=[];
  const ctx={URL,self:{registration:{scope:'https://x.test'+path},location:{origin:'https://x.test'},
   clients:{claim(){}},addEventListener:(k,f)=>handlers[k]=f},
   caches:{keys:async()=>[...keys],delete:async k=>keys.delete(k),
    open:async()=>({put:async()=>{throw Error('quota');},match:async()=>undefined})},
   fetch:async req=>({ok:true,url:req.url,clone(){return this;}})};
  const names=vm.runInNewContext(read('sw.js')+'\n;[SHELL_CACHE,IMG_CACHE]',ctx);
  names.forEach(k=>keys.add(k));
  return {handlers,names,waits,waitUntil:p=>waits.push(p)};
 }
 const rootWorker=worker('/'),app=worker('/travel-journal/');
 assert.equal(keys.size,5);
 const old=app.names[0].replace(precache().version,'old');
 keys.add(old);
 app.handlers.activate(app);
 await Promise.all(app.waits);
 assert.equal(keys.has(old),false);
 assert.deepEqual(keys,new Set(['tj-shell-legacy',...rootWorker.names,...app.names]));
 for(const rel of ['', 'app.js?v=1','img/photo.png']){
  app.waits.length=0;
  let response;
  app.handlers.fetch({request:{method:'GET',url:'https://x.test/travel-journal/'+rel},
   waitUntil:app.waitUntil,respondWith:p=>response=p});
  assert.ok((await response).ok);
  assert.equal(app.waits.length,1);
  await Promise.all(app.waits);
 }
});

for(const scopePath of ['/','/travel-journal/']){
 test('install and offline shell after redirects under '+scopePath,async()=>{
  const scope='https://x.test'+scopePath;
  const handlers={},entries=new Map(),waits=[];
  let offline=false,activated=false;
  const cache={
   put:async(key,response)=>entries.set(key,response),
   match:async key=>entries.get(key)?.clone()
  };
  const ctx={URL,Response,
   Request:class extends Request{constructor(url,init){super(new URL(url,scope),init);}},
   self:{location:new URL(scope),registration:{scope},skipWaiting(){activated=true;},
    addEventListener:(name,handler)=>handlers[name]=handler},
   caches:{open:async name=>{
    assert.equal(name,'tj:'+encodeURIComponent(scopePath)+':shell-'+precache().version);
    return cache;
   }},
   fetch:async request=>{
    if(offline)throw Error('offline');
    const navigation=request.mode==='navigate';
    if(!navigation)assert.equal(request.mode,'same-origin');
    const rel=request.url.slice(scope.length);
    const redirect=rel==='index.html'?Response.redirect(scope,308):
     rel==='manifest.webmanifest'?Response.redirect(scope+'manifest.json',301):null;
    if(redirect && request.redirect!=='follow')throw Error('redirect blocked');
    const url=redirect?.headers.get('location')||request.url;
    const response=new Response(url===scope?(navigation?'updated shell':'installed shell'):'asset');
    Object.defineProperties(response,{redirected:{value:!!redirect},url:{value:url}});
    return response;
   }};
  vm.runInNewContext(read('sw.js'),ctx);
  const waitUntil=p=>waits.push(p);
  handlers.install({waitUntil});
  await Promise.all(waits);
  assert.ok(activated);
  assert.equal(entries.size,precache().list.length);
  for(const response of entries.values())assert.equal(response.redirected,false);

  async function navigate(rel,expected){
   let result;
   handlers.fetch({request:{url:scope+rel,method:'GET',mode:'navigate',redirect:'follow'},
    waitUntil,respondWith:p=>result=p});
   const response=await result;
   await Promise.all(waits);
   assert.equal(response.redirected,false);
   assert.equal(await response.text(),expected);
  }
  offline=true;
  for(const rel of ['', 'index.html'])await navigate(rel,'installed shell');
  offline=false;
  await navigate('index.html','updated shell');
  offline=true;
  entries.set('./index.html',new Response('legacy shell'));
  for(const rel of ['', 'index.html'])await navigate(rel,'updated shell');
  entries.delete('./');
  await navigate('index.html','legacy shell');
 });
}
