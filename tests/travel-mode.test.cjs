const {test}=require('node:test');const assert=require('node:assert/strict');
const M=require('../travel-mode.js');
const t={country:'日本',dateStart:'2027-01-01',dateEnd:'2027-01-10',days:Array.from({length:10},(_,i)=>({day:i+1}))};
test('today uses destination calendar day across UTC midnight',()=>{
 assert.equal(M.today(t,new Date('2026-12-31T15:01:00Z')).day,1);
 assert.equal(M.today(t,new Date('2027-01-09T15:01:00Z')).day,10);
 assert.equal(M.today(t,new Date('2027-01-10T15:01:00Z')).day,null);
});
test('outside trip dates is preview, not a fabricated today',()=>{
 assert.equal(M.today(t,new Date('2026-09-08T00:00:00Z')).status,'before');
 assert.equal(M.today(t,new Date('2027-02-08T00:00:00Z')).status,'after');
});
test('missing itinerary day does not select unrelated day',()=>{
 assert.equal(M.today({...t,days:[{day:1},{day:3}]},new Date('2027-01-02T01:00:00Z')).day,null);
});
test('navigation uses named destination, encodes query, and does not assume transport',()=>{
 const u=new URL(M.navigation(t,{name:'A & B',area:'函館'}));
 assert.equal(u.origin,'https://www.google.com');assert.equal(u.searchParams.get('api'),'1');
 assert.equal(u.searchParams.get('destination'),'日本 函館 A & B');assert.equal(u.searchParams.has('travelmode'),false);
});

/* ---------- Wave 2: shared trip clock ---------- */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const A=require('../achievements.js');
test('tripClock uses destination time zone across UTC midnight (Tokyo vs Taipei)',()=>{
 const now=new Date('2026-12-31T15:01:00Z');
 const c=M.tripClock(t,now);
 assert.equal(c.timeZone,'Asia/Tokyo');assert.equal(c.todayISO,'2027-01-01');assert.equal(c.todayLocalTime,'00:01');
 assert.equal(c.status,'in-trip');assert.equal(c.dayIndex,1);assert.equal(c.daysUntilStart,0);
 assert.equal(c.homeTimeZone,'Asia/Taipei');assert.equal(c.homeTodayISO,'2026-12-31');assert.equal(c.homeLocalTime,'23:01');
 // Same instant, Taiwan destination: still the previous day and one day before departure.
 const tw=M.tripClock({...t,country:'台灣'},now);
 assert.equal(tw.todayISO,'2026-12-31');assert.equal(tw.status,'upcoming');assert.equal(tw.daysUntilStart,1);assert.equal(tw.dayIndex,null);
 assert.equal(M.tripClock(t,new Date('2026-12-31T14:59:00Z')).status,'upcoming');
});
test('tripClock returns structured upcoming / in-trip / completed states and D-N countdown',()=>{
 const up=M.tripClock(t,new Date('2026-12-21T04:00:00Z'));
 assert.deepEqual({status:up.status,dayIndex:up.dayIndex,daysUntilStart:up.daysUntilStart,startISO:up.startISO,endISO:up.endISO},{status:'upcoming',dayIndex:null,daysUntilStart:11,startISO:'2027-01-01',endISO:'2027-01-10'});
 assert.equal(M.countdownLabel(up),'D-11');
 assert.equal(M.countdownLabel(M.tripClock(t,new Date('2026-12-31T14:00:00Z'))),'D-1');
 const mid=M.tripClock(t,new Date('2027-01-05T03:00:00Z'));assert.equal(mid.status,'in-trip');assert.equal(mid.dayIndex,5);assert.equal(M.countdownLabel(mid),'');
 const done=M.tripClock(t,new Date('2027-01-10T15:00:00Z'));assert.equal(done.status,'completed');assert.equal(done.dayIndex,null);assert.equal(done.daysUntilStart,0);
});
test('tripClock falls back to Asia/Taipei and data status when country or dates are unknown',()=>{
 assert.equal(M.tripClock({...t,country:'火星'},new Date()).timeZone,'Asia/Taipei');
 assert.equal(M.tripClock({country:'日本',status:'即將出發'}).status,'upcoming');
 assert.equal(M.tripClock({country:'日本',status:'旅遊回憶',dateStart:'2027-02-30',dateEnd:'x'}).status,'completed');
});
test('achievements use the same destination clock as travel mode at the 15:00-16:00 UTC boundary',()=>{
 const ctx={window:{}};
 for(const f of ['data/trips.js','data/achievement-catalog.js','data/achievement-visits.js'])vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),ctx);
 const trips=ctx.window.TRIPS;
 for(const iso of ['2026-12-31T14:59:00Z','2026-12-31T15:00:00Z','2026-12-31T15:30:00Z','2026-12-31T16:00:00Z']){
  const now=new Date(iso);
  for(const trip of trips)assert.equal(A.todayFor(trip,now),M.tripClock(trip,now).todayISO,trip.id+' '+iso);
 }
 const before=A.summarize(trips,ctx.window.ACHIEVEMENT_CATALOG,ctx.window.ACHIEVEMENT_VISITS,new Date('2026-12-21T04:00:00Z'));
 assert.equal(before.prefectures.completed,27,'only data-verified completed visits count');
 // A trip whose end date has passed in Tokyo but whose data status is still 即將出發 never auto-completes.
 const fake={...trips.find(x=>x.id==='hokkaido-2027'),status:'即將出發'};
 const r=A.summarize([fake],ctx.window.ACHIEVEMENT_CATALOG,ctx.window.ACHIEVEMENT_VISITS,new Date('2027-01-10T15:30:00Z'));
 assert.equal(r.prefectures.completed,0);
 const planned=A.summarize([fake],ctx.window.ACHIEVEMENT_CATALOG,ctx.window.ACHIEVEMENT_VISITS,new Date('2027-01-10T14:30:00Z'));
 assert.ok(planned.prefectures.planned>=1,'still planned on the last local day');
});

/* ---------- Wave 2: router ---------- */
test('parseRoute handles home, trips, travel deep links, malformed and unknown hashes',()=>{
 const known=new Set(['hokkaido-2027']);
 assert.deepEqual(M.parseRoute('',known),{view:'home'});
 assert.deepEqual(M.parseRoute('#/',known),{view:'home'});
 assert.deepEqual(M.parseRoute('#/trip/hokkaido-2027',known),{view:'trip',id:'hokkaido-2027',travel:false,day:null});
 assert.deepEqual(M.parseRoute('#/trip/hokkaido-2027/travel',known),{view:'trip',id:'hokkaido-2027',travel:true,day:null});
 assert.deepEqual(M.parseRoute('#/trip/hokkaido-2027/travel/3',known),{view:'trip',id:'hokkaido-2027',travel:true,day:3});
 assert.deepEqual(M.parseRoute('#/trip/hokkaido%2D2027',id=>known.has(id)),{view:'trip',id:'hokkaido-2027',travel:false,day:null});
 assert.deepEqual(M.parseRoute('#/trip/%E0%A4%A',known),{view:'notfound',reason:'malformed'});
 assert.equal(M.parseRoute('#/trip/hokkaido-2027/travel/abc',known).view,'notfound');
 assert.equal(M.parseRoute('#/trip/hokkaido-2027/travel/0',known).view,'notfound');
 assert.deepEqual(M.parseRoute('#/trip/no-such-trip',known),{view:'notfound',reason:'unknown',id:'no-such-trip'});
 assert.equal(M.parseRoute('#/elsewhere',known).view,'notfound');
 assert.equal(M.tripHash('hokkaido-2027',true,3),'#/trip/hokkaido-2027/travel/3');
 assert.equal(M.tripHash('a b'),'#/trip/a%20b');
});

/* ---------- Wave 2: coordinate-first navigation ---------- */
test('navUrl prefers navLatLng, then latlng, as exact coordinates',()=>{
 const viaNav=new URL(M.navUrl({name:'洞爺湖',area:'洞爺',latlng:[42.6,140.8],navLatLng:[42.5632,140.8195]},t));
 assert.equal(viaNav.origin+viaNav.pathname,'https://www.google.com/maps/dir/');
 assert.equal(viaNav.searchParams.get('api'),'1');assert.equal(viaNav.searchParams.get('destination'),'42.5632,140.8195');
 assert.equal(new URL(M.navUrl({name:'函館山',latlng:[41.7592,140.7043]},t)).searchParams.get('destination'),'41.7592,140.7043');
 assert.equal(viaNav.searchParams.has('travelmode'),false);
});
test('navUrl falls back to encoded name + area/region + country when coordinates are absent or invalid',()=>{
 for(const latlng of [undefined,[],[91,0],['41','140'],[NaN,140],[0,0]]){
  const u=new URL(M.navUrl({name:'A & B',area:'函館',latlng},t));
  assert.equal(u.searchParams.get('destination'),'日本 函館 A & B',JSON.stringify(latlng));
 }
 assert.equal(new URL(M.navUrl({name:'飯店'},{country:'韓國',region:'釜山'})).searchParams.get('destination'),'韓國 釜山 飯店');
 assert.ok(M.navUrl({name:'A & B'},t).includes('A%20%26%20B'));
});
test('every published spot navigates by its own coordinates',()=>{
 const ctx={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../data/trips.js'),'utf8'),ctx);
 for(const trip of ctx.window.TRIPS)for(const s of trip.spots||[]){
  const dest=new URL(M.navUrl(s,trip)).searchParams.get('destination');
  assert.equal(dest,s.latlng[0]+','+s.latlng[1],trip.id+' '+s.name);
 }
});

/* ---------- Wave 2: today card helpers ---------- */
test('check-ins store only day numbers and item indices; write failures are reported',()=>{
 const mem={data:{},getItem(k){return this.data[k]??null;},setItem(k,v){this.data[k]=String(v);}};
 assert.deepEqual(M.saveCheckins('trip',{'3':[0,2]},mem),{ok:true});
 assert.equal(mem.data.tj_checkin_trip,'{"version":1,"days":{"3":[0,2]}}');
 assert.deepEqual(M.loadCheckins('trip',mem),{'3':[0,2]});
 mem.data.tj_checkin_trip='{"version":1,"days":{"x":[1],"2":["a",1,-1]}}';
 assert.deepEqual(M.loadCheckins('trip',mem),{'2':[1]});
 const full={getItem(){return null;},setItem(){const e=new Error('full');e.name='QuotaExceededError';throw e;}};
 const r=M.saveCheckins('trip',{'1':[0]},full);assert.equal(r.ok,false);assert.match(r.error,/已滿/);
});
test('today card finds tonight stay and same-day transport rows',()=>{
 const ctx={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../data/trips.js'),'utf8'),ctx);
 const h=ctx.window.TRIPS.find(x=>x.id==='hokkaido-2027');
 assert.match(M.stayFor(h,h.days[0]).stay.name,/JR INN 函館/);
 assert.equal(M.transportFor(h,h.days[1]).rows.length,1,'Day 2 Hokuto train row');
 assert.equal(M.transportFor(h,h.days[5]).rows.length,1,'Day 6 falls inside the 1/5–1/8 car rental range');
 assert.equal(M.rowMatchesDay('1/5–1/8','1/9 (六)'),false);
 assert.equal(M.rowMatchesDay('12/30–1/2','1/1 (五)'),true);
});

test('opening-hours text without any actual time is hidden',()=>{
 for(const h of ['2027 年初營業／開放安排待確認','依官方當日公告；2027 出遊前再確認','',undefined])assert.equal(M.usefulHours(h),'');
 for(const h of ['10:00–18:00','09:00–17:00；最後入場 16:30','公園 24 小時自由入園；園內設施另依公告','依當日潮汐；退潮時可通行'])assert.equal(M.usefulHours(h),h);
});
