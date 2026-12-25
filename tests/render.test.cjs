const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.join(__dirname,'..');
function load(){
  let filter;
  const visible=new Set(),events=[],popups=[];
  const map={setView(){return this;},fitBounds(){},invalidateSize(){},removeLayer(m){visible.delete(m);}};
  const legend={addEventListener(_,f){filter=f;},querySelectorAll(){return[];}};
  const ctx={window:{addEventListener(){}}, location:{protocol:'file:'},setTimeout(){},
    document:{getElementById(id){return id==='maplegend'?legend:{};},querySelectorAll(){return[];}}};
  ctx.L={map(){return map;},tileLayer(){return{addTo(){}};},divIcon(x){return x;},marker(ll,opts){return{
    ll,number:Number(opts.icon.html.match(/>(\d+)</)[1]),addTo(){visible.add(this);return this;},bindPopup(html){popups.push(html);return this;},on(ev){events.push(ev);return this;}
  };}};
  ctx.window.L=ctx.L;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root,'data/trips.js'),'utf8'),ctx);
  vm.runInContext(fs.readFileSync(path.join(root,'trip-maintenance.js'),'utf8'),ctx);
  vm.runInContext(fs.readFileSync(path.join(root,'data/maintenance.js'),'utf8'),ctx);
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  const inline=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
  vm.runInContext(inline.split('/* ---------- boot ---------- */')[0]+'window.review={seedTravelHistory,todoSection,paintCards,cardHtml,prepCards,daysRail,restPlaces,infoCards,coverNote,buildDetailMap,tripMatches,footprintGroups,cardThumb,haystack,achievementsHtml,parseRoute,isUpcoming,countdownOf};})();',ctx);
  return{ctx,events,popups,review:ctx.window.review,groups:ctx.window.review.footprintGroups,trips:ctx.window.TRIPS,map(t,day){
    ctx.window.review.buildDetailMap(t);
    filter({target:{closest(){return{getAttribute(){return String(day);}};}}});
    return [...visible].map(m=>m.number).sort((a,b)=>a-b);
  }};
}
test('practical cards of an upcoming trip are readable, including legacy weather objects',()=>{
 const {trips,review}=load(),t=trips.find(t=>t.id==='hokkaido-2013'),text=review.prepCards(t);
 assert.ok(!text.includes('[object Object]'));
 for(const value of ['-8–2°C','隆冬嚴寒',t.tips[0].title,t.tips[0].items[0]])assert.ok(text.includes(value),value);
});
test('every spot and food of every trip is listed exactly once, on its own day',()=>{
 const {trips,review}=load();
 for(const t of trips){
  const days=review.daysRail(t),rest=review.restPlaces(t),all=days+rest;
  assert.equal((all.match(/data-spot="/g)||[]).length,t.spots.length,t.id);
  const merged=t.food.filter(f=>t.spots.some(s=>s.day===f.day&&s.name===f.name)).length;
  assert.equal((all.match(/class="spot eat"/g)||[]).length,t.food.length-merged,t.id);
  for(const d of t.days){
   const block=days.slice(days.indexOf('id="day-'+d.day+'"')).split(/id="day-\d+"/)[1];
   assert.equal((block.match(/data-spot="/g)||[]).length,t.spots.filter(s=>s.day===d.day).length,t.id+' Day '+d.day);
   for(const i of d.items)assert.ok(block.includes(i.text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')),t.id+' '+i.text);
  }
  for(const x of [...t.spots,...t.food])if(x.ref?.url)assert.ok(all.includes('href="'+x.ref.url.replace(/&/g,'&amp;')+'"'),t.id+' '+x.name);
  assert.ok(!/undefined|\[object Object\]/.test(all),t.id);
 }
});
test('finished trips drop pre-trip reminders; upcoming trips keep every warning in view',()=>{
 const {trips,review}=load(),past=review.daysRail({...trips.find(t=>t.id==='tohoku-2026'),status:'旅遊回憶'});
 assert.ok(!past.includes('務必提前預約')&&!past.includes('class="tip warn"'));
 const up={...trips.find(t=>t.id==='hokkaido-2027'),status:'即將出發'},html=review.daysRail(up);
 const outside=html.replace(/<details[\s\S]*?<\/details>/g,'');
 for(const d of up.days)for(const tip of d.tips){assert.ok(html.includes(tip.text),tip.title);assert.equal(outside.includes(tip.text),tip.type==='warn',tip.title);}
});
test('verification date and changed-data notice appear once, not per item',()=>{
 const {trips,review}=load(),t=trips.find(t=>t.id==='nagoya-2027');
 assert.match(review.coverNote(t),/資料查核於 2026-\d\d-\d\d/);
 assert.ok(!review.coverNote(t).includes('needs-check'));
 const changed={...t,spots:t.spots.map((s,i)=>i?s:{...s,desc:'改過'})};
 assert.match(review.coverNote(changed),/有 1 項修改後尚未重新查核/);
 assert.ok(!/最後查核|再確認公告/.test(review.daysRail(t).replace(/<p class="desc">[\s\S]*?<\/p>/g,'')));
});
test('every map image has a small home thumbnail',()=>{
 for(const t of load().trips)if(t.mapArt){
  const f=path.join(root,'img/thumbs',path.basename(t.mapArt).replace(/\.\w+$/,'.webp'));
  assert.ok(fs.existsSync(f),'執行 node tools/make_thumbs.cjs：'+t.mapArt);assert.ok(fs.statSync(f).size<100000,f);
 }
});
test('Tohoku Day 2 shows gorge and museum, not Day 5 aquarium',()=>{
 const x=load();assert.deepEqual(x.map(x.trips.find(t=>t.id==='tohoku-2026'),2),[1,2]);
});
test('Busan Day 1 shows its first chronological marker',()=>{
 const x=load();assert.deepEqual(x.map(x.trips.find(t=>t.id==='busan-2026'),1),[1]);
});

test('planned restaurants without ratings do not invent stars; repeated date prefix is dropped',()=>{
 const x=load(),html=x.review.daysRail({id:'fixture',status:'即將出發',days:[{day:1,date:'1/1',theme:'x',items:[]}],food:[{name:'餐廳',day:1,note:'1/1 晚餐；預定燒肉'}]});
 assert.ok(html.includes('>預定燒肉<'));assert.ok(!html.includes('undefined')&&!html.includes('★'));
});

test('footprints group all regional trips despite different centers and regional aliases',()=>{
 const x=load(),groups=x.groups(x.trips);
 const counts=Object.fromEntries(groups.map(g=>[g.region,g.trips.length]));
 for(const [region,count] of Object.entries({'北海道':4,'沖繩':3,'東京':3,'東北':2,'九州':3,'關西':4,'中國地方':2,'中部':1}))assert.equal(counts[region],count,region);
 const ids=groups.flatMap(g=>g.trips.map(t=>t.id));
 assert.equal(ids.length,x.trips.length+3);
 for(const g of groups)assert.equal(new Set(g.trips.map(t=>t.id)).size,g.trips.length);
 assert.equal(new Set(ids).size,x.trips.length);
});
test('footprints do not merge different regions or countries at the same coordinates',()=>{
 const x=load();
 const trips=[{country:'日本',region:'東京',mapCenter:[35,139]},{country:'日本',region:'名古屋',mapCenter:[35,139]},{country:'其他',region:'東京',mapCenter:[35,139]}];
 assert.equal(x.groups(trips).length,3);
});

test('cross-region trips appear once in each visited region with distinct map markers',()=>{
 const x=load(),groups=x.groups(x.trips);
 const memberships=id=>Array.from(groups.filter(g=>g.trips.some(t=>t.id===id)),g=>g.region).sort();
 assert.deepEqual(memberships('tohoku-winter-2025'),['北海道','東北'].sort());
 assert.deepEqual(memberships('kansai-sanyo-2025'),['中國地方','關西'].sort());
 assert.deepEqual(memberships('nagoya-2027'),['中部']);
 assert.deepEqual(memberships('kyushu-chugoku-2027'),['九州','中國地方'].sort());
 const west=x.groups([x.trips.find(t=>t.id==='kansai-sanyo-2025')]);
 assert.notDeepEqual(Array.from(west[0].center),Array.from(west[1].center));
});

/* ---------- Wave 2 ---------- */
test('home cards use lazy mapArt thumbnails or an inline SVG, never Leaflet',()=>{
 const x=load(),t=x.trips.find(t=>t.id==='hokkaido-2027');
 const img=x.review.cardThumb(t);
 assert.match(img,/^<img class="card-thumb" src="img\/thumbs\/hokkaido-2027-v4\.webp" alt="" loading="lazy" decoding="async">$/);
 const svg=x.review.cardThumb({...t,mapArt:undefined});
 assert.match(svg,/^<svg class="card-svg"/);assert.equal((svg.match(/<circle /g)||[]).length,t.spots.length);
 assert.ok(!svg.includes('NaN'));
 assert.match(x.review.cardThumb({id:'empty',spots:[]}),/^<svg/);
});
test('search index covers title, subtitle, region, country, day items, spots and stay names',()=>{
 const x=load(),t=x.trips.find(t=>t.id==='hokkaido-2027'),h=x.review.haystack(t);
 for(const s of [t.subtitle,t.region,t.country,t.days[0].items[0].text,t.spots[0].name,t.stay[2].name])assert.ok(h.includes(String(s).toLowerCase()),s);
 assert.equal(x.review.haystack(t),h,'cached');
});
test('route map markers open a popup with an explicit jump button instead of forcing scroll',()=>{
 const x=load();x.map(x.trips.find(t=>t.id==='tohoku-2026'),'');
 assert.ok(!x.events.includes('click'),'no marker click → scrollIntoView handler');
 assert.ok(x.events.includes('popupopen'));
 assert.ok(x.popups.every(p=>/data-goto-spot="\d+"[^>]*>看介紹/.test(p)));
});
test('home survives a missing achievements module with a clean fallback notice',()=>{
 const x=load();
 const html=x.review.achievementsHtml();
 assert.match(html,/成就模組暫時無法載入/);
});
test('without TravelMode the router still rejects malformed hashes instead of throwing',()=>{
 const x=load();
 assert.equal(x.review.parseRoute('#/trip/%E0%A4%A').view,'notfound');
 assert.equal(x.review.parseRoute('#/trip/missing').reason,'unknown');
 assert.equal(x.review.parseRoute('#/trip/tohoku-2026').view,'trip');
});
test('index status and countdown come from TravelMode.tripClock when it is loaded',()=>{
 const x=load();
 vm.runInContext(fs.readFileSync(path.join(root,'travel-mode.js'),'utf8'),x.ctx);
 // re-evaluate the inline script so it captures window.TravelMode
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),inline=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
 vm.runInContext(inline.split('/* ---------- boot ---------- */')[0]+'window.review2={isUpcoming,countdownOf,parseRoute};})();',x.ctx);
 const RealDate=Date,fixed=new RealDate('2026-12-21T04:00:00Z');
 x.ctx.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[fixed]));}};
 const r=x.ctx.window.review2,h=x.trips.find(t=>t.id==='hokkaido-2027');
 assert.equal(r.countdownOf(h),'D-11');assert.equal(r.isUpcoming(h),true);
 assert.equal(r.isUpcoming(x.trips.find(t=>t.id==='hokkaido-2013')),false);
 assert.deepEqual(JSON.parse(JSON.stringify(r.parseRoute('#/trip/hokkaido-2027/travel/3'))),{view:'trip',id:'hokkaido-2027',travel:true,day:3});
});

test('missing checklist module keeps escaped printable items and a read-only notice',()=>{
 const {review}=load();
 const html=review.todoSection({status:'即將出發',tips:[{title:'待確認',items:['A&B',{text:'<test>'}]}]});
 assert.match(html,/role="status".*僅供閱讀/);
 assert.match(html,/A&amp;B/);
 assert.match(html,/&lt;test&gt;/);
 assert.equal(html.match(/class="todo-box"/g).length,2);
 assert.doesNotMatch(html,/<input|<button/);
});

test('direct travel history puts the encoded trip immediately before the selected day',()=>{
 const {ctx,review}=load(),entries=['original'];
 ctx.history={replaceState(s,t,url){entries[0]=url;},pushState(s,t,url){entries.push(url);}};
 assert.equal(review.seedTravelHistory('a b',3),true);
 assert.deepEqual(entries,['#/trip/a%20b','#/trip/a%20b/travel/3']);
 ctx.document.getElementById=()=>null;
 assert.doesNotThrow(()=>review.paintCards());
});
