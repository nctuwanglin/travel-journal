/* One-day travel view + shared trip clock. No itinerary mutation or location permission required.
   UMD: Node (module.exports) / browser (window.TravelMode) / file://. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.TravelMode=factory();})(typeof window!=='undefined'?window:globalThis,function(){
 'use strict';
 /* ---------- 時區單一來源:目的地國家 → IANA 時區,未知時以台灣為準 ---------- */
 var HOME_ZONE='Asia/Taipei';
 var zones={'日本':'Asia/Tokyo','韓國':'Asia/Seoul','越南':'Asia/Ho_Chi_Minh','中國':'Asia/Shanghai','台灣':'Asia/Taipei','香港':'Asia/Hong_Kong'};
 var zoneNames={'Asia/Tokyo':'日本','Asia/Seoul':'韓國','Asia/Ho_Chi_Minh':'越南','Asia/Shanghai':'中國','Asia/Taipei':'台灣','Asia/Hong_Kong':'香港'};
 var ISO=/^\d{4}-\d{2}-\d{2}$/;
 var fmtCache={};
 function fmt(zone,kind){
  var key=zone+'|'+kind;
  if(!fmtCache[key])fmtCache[key]=new Intl.DateTimeFormat('en-US',kind==='date'?{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}:{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  return fmtCache[key];
 }
 function parts(date,zone,kind){var out={};fmt(zone,kind).formatToParts(date).forEach(function(p){out[p.type]=p.value;});return out;}
 function zoneOf(t){return (t&&zones[t.country])||HOME_ZONE;}
 function dateInZone(now,zone){var p=parts(now||new Date(),zone||HOME_ZONE,'date');return p.year+'-'+p.month+'-'+p.day;}
 function timeInZone(now,zone){var p=parts(now||new Date(),zone||HOME_ZONE,'time');return (p.hour==='24'?'00':p.hour)+':'+p.minute;}
 function dayDiff(a,b){return Math.round((Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000);}
 function validISO(s){return typeof s==='string'&&ISO.test(s)&&isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
 /* tripClock(t, now):所有模組(首頁、行程頁、旅行模式、成就)共用的旅程時鐘。
    以目的地時區的「今天」判定 upcoming / in-trip / completed,跨 UTC 午夜也一致。 */
 function tripClock(t,now){
  now=now||new Date();
  var zone=zoneOf(t),todayISO=dateInZone(now,zone),start=t&&validISO(t.dateStart)?t.dateStart:null,end=t&&validISO(t.dateEnd)?t.dateEnd:null;
  var status,dayIndex=null,daysUntilStart=0;
  if(start&&end){
   if(todayISO<start){status='upcoming';daysUntilStart=dayDiff(start,todayISO);}
   else if(todayISO>end)status='completed';
   else{status='in-trip';dayIndex=dayDiff(todayISO,start)+1;}
  }else status=t&&t.status==='即將出發'?'upcoming':'completed';
  return{timeZone:zone,todayISO:todayISO,todayLocalTime:timeInZone(now,zone),homeTimeZone:HOME_ZONE,homeTodayISO:dateInZone(now,HOME_ZONE),homeLocalTime:timeInZone(now,HOME_ZONE),
   startISO:start,endISO:end,status:status,dayIndex:dayIndex,daysUntilStart:daysUntilStart};
 }
 /* 相容舊 API:today(t) → {date,zone,status:'before'|'during'|'after',day(行程中且有排定的 Day N 或 null)} */
 function today(t,now){
  var c=tripClock(t,now),status=c.status==='upcoming'?'before':c.status==='completed'?'after':'during';
  return{date:c.todayISO,zone:c.timeZone,status:status,day:c.dayIndex!==null&&(t.days||[]).some(function(d){return d.day===c.dayIndex;})?c.dayIndex:null,clock:c};
 }
 function countdownLabel(c){return c&&c.status==='upcoming'&&c.daysUntilStart>=1?'D-'+c.daysUntilStart:'';}
 /* 座標優先導航:spot.navLatLng || spot.latlng 為有效 [lat,lng] 時以座標開 Google Maps,否則以名稱 + 地區 + 國家搜尋 */
 function validLatLng(ll){return Array.isArray(ll)&&ll.length===2&&ll.every(function(n){return typeof n==='number'&&isFinite(n);})&&Math.abs(ll[0])<=90&&Math.abs(ll[1])<=180&&!(ll[0]===0&&ll[1]===0);}
 function navUrl(spot,trip){
  spot=spot||{};trip=trip||{};
  var ll=validLatLng(spot.navLatLng)?spot.navLatLng:validLatLng(spot.latlng)?spot.latlng:null;
  var dest=ll?ll[0]+','+ll[1]:[trip.country,spot.area||trip.region,spot.name].filter(Boolean).join(' ');
  return 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(dest);
 }
 /* 只寫「依公告／待確認」而沒有任何時間的營業資訊不顯示(封面已統一提醒) */
 function usefulHours(h){h=String(h||'');return /公告|待確認/.test(h)&&!/\d{1,2}:\d{2}|小時|休/.test(h)?'':h;}
 function navigation(t,s){return navUrl(s,t);}
 /* 路由解析(純函式):#/、#/trip/:id、#/trip/:id/travel、#/trip/:id/travel/:day */
 function parseRoute(hash,known){
  var h=String(hash==null?'':hash).replace(/^#/,'');
  if(h===''||h==='/')return{view:'home'};
  var m=h.match(/^\/trip\/([^/]+)(?:\/(travel)(?:\/([^/]+))?)?\/?$/);
  if(!m)return{view:'notfound',reason:'malformed'};
  var id,day=null;
  try{id=decodeURIComponent(m[1]);}catch(e){return{view:'notfound',reason:'malformed'};}
  if(m[3]!==undefined){if(!/^[1-9]\d{0,2}$/.test(m[3]))return{view:'notfound',reason:'malformed',id:id};day=Number(m[3]);}
  var ok=typeof known==='function'?!!known(id):known&&typeof known.has==='function'?known.has(id):Array.isArray(known)?known.indexOf(id)>=0:true;
  if(!ok)return{view:'notfound',reason:'unknown',id:id};
  return{view:'trip',id:id,travel:!!m[2],day:day};
 }
 function tripHash(id,travel,day){return '#/trip/'+encodeURIComponent(id)+(travel?'/travel'+(day?'/'+day:''):'');}
 /* 打卡紀錄:只存 Day 編號與項目索引(非敏感),格式 {"version":1,"days":{"3":[0,2]}} */
 function storageOf(s){if(s)return s;try{return typeof localStorage!=='undefined'?localStorage:null;}catch(e){return null;}}
 function loadCheckins(tripId,storage){
  var out={},s=storageOf(storage);
  if(!s)return out;
  var raw;try{raw=s.getItem('tj_checkin_'+tripId);}catch(e){return out;}
  if(!raw)return out;
  try{var v=JSON.parse(raw),days=v&&v.version===1&&v.days&&typeof v.days==='object'?v.days:{};
   Object.keys(days).forEach(function(k){if(/^\d+$/.test(k)&&Array.isArray(days[k]))out[k]=days[k].filter(function(n){return Number.isInteger(n)&&n>=0&&n<500;});});}catch(e){}
  return out;
 }
 function saveCheckins(tripId,days,storage){
  var s=storageOf(storage);if(!s)return{ok:false,error:'此瀏覽器無法使用本機儲存空間'};
  try{s.setItem('tj_checkin_'+tripId,JSON.stringify({version:1,days:days}));return{ok:true};}
  catch(e){return{ok:false,error:(e&&e.name==='QuotaExceededError'?'儲存空間已滿':'瀏覽器拒絕寫入（可能為私密瀏覽）')};}
 }
 var TRANSPORT_LABEL=/^(交通|租車|取車|還車|抵達|出發|返台|移動)$/;
 var STAY_LABEL=/^(住|住宿|入住)$/;
 function mdOf(s){var r=[];String(s||'').replace(/(\d{1,2})\/(\d{1,2})/g,function(_,m,d){r.push(Number(m)*100+Number(d));return _;});return r;}
 function rowMatchesDay(cell,dayDate){
  var d=mdOf(dayDate)[0],r=mdOf(cell);if(!d||!r.length)return false;
  if(r.length===1||!/[–~\-～至]/.test(String(cell)))return r.indexOf(d)>=0;
  var a=r[0],b=r[r.length-1];return a<=b?d>=a&&d<=b:(d>=a||d<=b);
 }
 function norm(s){return String(s||'').replace(/[\s（）()・·]/g,'').toLowerCase();}
 function stayFor(t,d){
  var item=(d.items||[]).filter(function(i){return STAY_LABEL.test(String(i.time||'').trim());})[0];
  if(!item)return null;
  var key=norm(item.text),hit=(t.stay||[]).filter(function(s){var n=norm(s.name);return n&&key&&(n.indexOf(key)>=0||key.indexOf(n)>=0||n.indexOf(key.slice(0,6))===0);})[0];
  return{text:item.text,stay:hit||null};
 }
 function transportFor(t,d){
  var p=t.pass||{};
  return{
   items:(d.items||[]).filter(function(i){return TRANSPORT_LABEL.test(String(i.time||'').trim());}),
   rows:(p.rows||[]).filter(function(r){return Array.isArray(r)&&rowMatchesDay(r[0],d.date);}),
   head:p.head||null
  };
 }
 function esc(x){return String(x==null?'':x).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
 function mount(t,button,opts){
  opts=opts||{};
  if(!button||!(t.days||[]).length){var noop=function(){};noop.open=noop;noop.close=noop;noop.isOpen=function(){return false;};noop.refresh=noop;return noop;}
  var dialog=null,selected=0,oldOverflow='',clock,tab='plan',checkins=loadCheckins(t.id,opts.storage),saveError='';
  function dispose(){if(dialog){var d=dialog;dialog=null;try{if(d.open)d.close();}catch(e){}d.remove();document.body.style.overflow=oldOverflow;}clearInterval(clock);}
  function indexOfDay(n){return t.days.findIndex(function(d){return d.day===n;});}
  // 使用者要求關閉:交給宿主(歷史紀錄整合);宿主回傳 true 表示會透過路由關閉
  function requestClose(){
   if(!dialog)return;
   if(typeof opts.onRequestClose==='function'&&opts.onRequestClose()===true)return;
   close();
  }
  function close(){if(!dialog)return;var wasFocus=button;dispose();if(wasFocus&&wasFocus.isConnected)wasFocus.focus({preventScroll:true});if(typeof opts.onClose==='function')opts.onClose();}
  // open(dayNum):指定 Day N 直接開啟;未指定(或不存在)時依目的地日期選今天,否則 Day 1
  function open(dayNum,o){
   o=o||{};
   var want=typeof dayNum==='number'&&isFinite(dayNum)?indexOfDay(dayNum):-1;
   if(dialog){if(want>=0&&want!==selected){selected=want;paint();}return;}
   var current=today(t);selected=want>=0?want:Math.max(0,indexOfDay(current.day));
   dialog=document.createElement('dialog');dialog.className='travel-mode no-print';dialog.setAttribute('aria-labelledby','travel-title');
   dialog.innerHTML='<header class="travel-head"><div><span class="eyebrow">TRAVEL MODE</span><h2 id="travel-title">'+esc(t.title)+'</h2><p class="travel-clock" aria-live="off"></p></div><button type="button" class="btn" aria-label="關閉旅行模式" data-close>✕ 關閉</button></header>'+
    '<div class="travel-controls"><button type="button" class="btn" data-today>今天行程</button><label>快速切換日期<select aria-label="旅行模式日期">'+t.days.map(function(d,i){return '<option value="'+i+'">Day '+esc(d.day)+' ・ '+esc(d.date)+'</option>';}).join('')+'</select></label><p class="travel-status" role="status"></p></div>'+
    '<div class="travel-day-title"></div>'+
    '<div class="travel-tabs" role="tablist" aria-label="今日隨身卡">'+
     [['plan','行程'],['move','交通'],['stay','住宿'],['todo','待辦']].map(function(x){return '<button type="button" role="tab" class="travel-tab" id="tt-'+x[0]+'" data-tab="'+x[0]+'" aria-controls="tp-'+x[0]+'">'+x[1]+'<span class="travel-tab-n"></span></button>';}).join('')+
    '</div>'+
    '<main class="travel-body"></main><nav class="travel-nav" aria-label="每日切換"><button type="button" class="btn" data-prev>← 前一天</button><span class="travel-count"></span><button type="button" class="btn" data-next>後一天 →</button></nav>';
   document.body.appendChild(dialog);oldOverflow=document.body.style.overflow;document.body.style.overflow='hidden';
   var panel=dialog;
   dialog.addEventListener('cancel',function(e){e.preventDefault();requestClose();});
   dialog.addEventListener('close',function(){if(dialog!==panel)return;requestClose();if(dialog===panel)close();});
   dialog.querySelector('[data-close]').onclick=requestClose;
   dialog.querySelector('select').onchange=function(e){select(Number(e.target.value));};
   dialog.querySelector('[data-prev]').onclick=function(){if(selected>0)select(selected-1);};
   dialog.querySelector('[data-next]').onclick=function(){if(selected<t.days.length-1)select(selected+1);};
   dialog.querySelector('[data-today]').onclick=function(){var day=today(t).day;if(day!==null)select(indexOfDay(day));};
   dialog.querySelector('.travel-tabs').addEventListener('click',function(e){var b=e.target.closest('[data-tab]');if(!b||b.disabled)return;tab=b.getAttribute('data-tab');showTab();});
   dialog.querySelector('.travel-tabs').addEventListener('keydown',function(e){
    if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return;
    var tabs=Array.from(dialog.querySelectorAll('[data-tab]:not([disabled])')),i=tabs.findIndex(function(b){return b.getAttribute('data-tab')===tab;});
    var n=tabs[(i+(e.key==='ArrowRight'?1:tabs.length-1))%tabs.length];if(n){tab=n.getAttribute('data-tab');showTab();n.focus();}
   });
   dialog.querySelector('.travel-body').addEventListener('click',onBodyClick);
   paint();dialog.showModal();dialog.querySelector('[data-close]').focus({preventScroll:true});resetScroll();
   clock=setInterval(updateStatus,30000);
   if(!o.silent&&typeof opts.onOpen==='function')opts.onOpen(t.days[selected].day);
  }
  function select(i){if(i<0||i>=t.days.length||i===selected)return;selected=i;paint();if(typeof opts.onDayChange==='function')opts.onDayChange(t.days[selected].day);}
  function onBodyClick(e){
   var cb=e.target.closest('[data-checkin]');
   if(cb){
    var key=String(t.days[selected].day),idx=Number(cb.getAttribute('data-checkin')),list=(checkins[key]||[]).slice(),at=list.indexOf(idx);
    if(at>=0)list.splice(at,1);else list.push(idx);
    list.sort(function(a,b){return a-b;});
    if(list.length)checkins[key]=list;else delete checkins[key];
    var r=saveCheckins(t.id,checkins,opts.storage);saveError=r.ok?'':r.error;
    paintPlanState();return;
   }
   var cp=e.target.closest('[data-copy]');
   if(cp){
    var text=cp.getAttribute('data-copy'),done=function(ok){cp.textContent=ok?'✓ 已複製':'請長按名稱複製';setTimeout(function(){if(cp.isConnected)cp.textContent='複製名稱';},1600);};
    try{if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(text).then(function(){done(true);},function(){done(false);});else done(false);}catch(x){done(false);}
   }
  }
  function updateStatus(){
   if(!dialog)return;
   var current=today(t),day=t.days[selected],c=current.clock;
   dialog.querySelector('[data-today]').disabled=current.day===null;
   var countdown=countdownLabel(c);
   dialog.querySelector('.travel-status').textContent=c.todayISO+' ・ '+c.timeZone+'｜'+(current.day===null?(current.status==='before'?'尚未出發'+(countdown?'（'+countdown+'）':'')+'，預覽行程':current.status==='after'?'旅程已結束，回顧行程':'今天未排定行程'):current.day===day.day?'正在查看今天行程':'正在預覽 Day '+day.day+'；今天是 Day '+current.day);
   dialog.querySelector('.travel-clock').textContent=c.timeZone===c.homeTimeZone?'🕒 當地／台灣 '+c.todayLocalTime:'🕒 當地（'+(zoneNames[c.timeZone]||c.timeZone)+'）'+c.todayLocalTime+' ・ 台灣 '+c.homeLocalTime+(c.todayISO!==c.homeTodayISO?'（台灣仍是 '+c.homeTodayISO.slice(5).replace('-','/')+'）':'');
  }
  function todoInfo(){
   if(typeof opts.todoSummary!=='function')return null;
   var c=tripClock(t);if(c.status==='completed')return null;
   var s=opts.todoSummary();return s&&s.total?s:null;
  }
  function paint(){
   var d=t.days[selected],tips=d.tips||(d.tip?[d.tip]:[]),spots=(t.spots||[]).filter(function(s){return s.day===d.day;});
   dialog.querySelector('select').value=String(selected);
   dialog.querySelector('[data-prev]').disabled=selected===0;dialog.querySelector('[data-next]').disabled=selected===t.days.length-1;
   dialog.querySelector('.travel-count').textContent=(selected+1)+' / '+t.days.length;
   var body=dialog.querySelector('.travel-body');
   // 日期標題固定在捲動區之上;捲動區第一個元素就是當日行程
   dialog.querySelector('.travel-day-title').innerHTML='<span class="eyebrow">DAY '+esc(d.day)+' ・ '+esc(d.date)+'</span><h3>'+esc(d.theme)+'</h3>';
   var mv=transportFor(t,d),st=stayFor(t,d),todo=todoInfo(),isFirst=selected===0,isLast=selected===t.days.length-1,f=t.flight||{},p=t.pass||{};
   var plan='<section class="travel-panel" id="tp-plan" role="tabpanel" aria-labelledby="tt-plan" data-panel="plan">'+
    '<p class="travel-progress" aria-live="polite"></p>'+
    '<ol class="travel-stops">'+(d.items||[]).map(function(i,n){return '<li data-stop="'+n+'"><span>'+esc(i.time)+'</span><div>'+esc(i.text)+'</div><button type="button" class="travel-check" data-checkin="'+n+'" aria-pressed="false" aria-label="標記完成：'+esc(i.text)+'">✓</button></li>';}).join('')+'</ol>'+
    tips.map(function(tp){return '<aside class="tip '+(tp.type==='warn'?'warn':'info')+'"><span class="ti">'+(tp.type==='warn'?'⚠️ ':'💡 ')+esc(tp.title)+'</span><span>'+esc(tp.text)+'</span></aside>';}).join('')+
    '<details class="travel-nav-details"><summary>📍 當日景點導航（'+spots.length+' 個景點）</summary>'+
     '<p class="travel-note">優先以座標開啟 Google Maps；湖泊、街區可能有多個入口，請在地圖上確認。</p>'+
     (spots.length?spots.map(function(s){return '<section class="travel-spot"><h4>'+esc(s.name)+'</h4><p>'+esc(s.area)+'</p>'+(usefulHours(s.hours)?'<p>'+esc(usefulHours(s.hours))+'</p>':'')+'<a class="btn btn-ink" target="_blank" rel="noopener noreferrer" href="'+esc(navUrl(s,t))+'" aria-label="導航到 '+esc(s.name)+'">↗ 導航</a></section>';}).join(''):'<p>這天尚未建立景點導航資料，請參考上方行程。</p>')+
    '</details></section>';
   var moveCards=[];
   if(t.flight&&(isFirst||isLast))moveCards.push('<div class="travel-card"><h4>✈ '+esc(f.airline||'航班')+'</h4>'+(isFirst&&f.out?'<p><b>去程</b> '+esc(f.out)+'</p>':'')+(isLast&&f.back?'<p><b>回程</b> '+esc(f.back)+'</p>':'')+'</div>');
   if(mv.rows.length)moveCards.push('<div class="travel-card"><h4>'+esc(p.icon||'🚄')+' 今日'+esc(p.label||'交通票券')+'</h4>'+mv.rows.map(function(r){return '<p>'+r.map(function(c,i){return i===0?'<b>'+esc(c)+'</b>':esc(c);}).join('<br>')+'</p>';}).join('')+'</div>');
   if(mv.items.length)moveCards.push('<div class="travel-card"><h4>🧭 今日移動</h4>'+mv.items.map(function(i){return '<p><b>'+esc(i.time)+'</b> '+esc(i.text)+'</p>';}).join('')+'</div>');
   if(t.pass&&(p.name||p.price))moveCards.push('<div class="travel-card travel-card-soft"><h4>🎫 '+esc(p.label||'交通票券')+'</h4><p>'+esc(p.name||'')+(p.price?'<br><small>'+esc(p.price)+'</small>':'')+'</p></div>');
   if(t.flight&&!isFirst&&!isLast)moveCards.push('<div class="travel-card travel-card-soft"><h4>✈ 航班</h4>'+(f.out?'<p><small>去程 '+esc(f.out)+'</small></p>':'')+(f.back?'<p><small>回程 '+esc(f.back)+'</small></p>':'')+'</div>');
   var move='<section class="travel-panel" id="tp-move" role="tabpanel" aria-labelledby="tt-move" data-panel="move" hidden>'+(moveCards.length?moveCards.join(''):'<p class="travel-empty">這天沒有記錄特別的交通安排。</p>')+'</section>';
   var stayHtml;
   if(st){
    var name=st.stay?st.stay.name:st.text;
    stayHtml='<div class="travel-card"><h4>🏨 今晚住宿</h4><p class="travel-stay-name">'+esc(name)+'</p>'+(st.stay?(st.stay.nights?'<p><small>'+esc(st.stay.nights)+'</small></p>':'')+(st.stay.note?'<p><small>'+esc(st.stay.note)+'</small></p>':''):'')+
     '<div class="travel-actions"><button type="button" class="btn" data-copy="'+esc(name)+'">複製名稱</button><a class="btn btn-ink" target="_blank" rel="noopener noreferrer" href="'+esc(navUrl({name:name},t))+'">↗ 地圖</a></div></div>';
   }else stayHtml='<p class="travel-empty">'+(isLast?'今天是回程日，沒有安排住宿。':'這天的行程沒有標記住宿，請參考行程頁的住宿資訊。')+'</p>';
   var stay='<section class="travel-panel" id="tp-stay" role="tabpanel" aria-labelledby="tt-stay" data-panel="stay" hidden>'+stayHtml+'</section>';
   var todoHtml=todo?('<div class="travel-card"><h4>⏳ 出發前待確認</h4><p>'+(todo.unchecked.length?'尚有 <b>'+todo.unchecked.length+'</b> / '+todo.total+' 項未確認':'全部 '+todo.total+' 項已確認 ✓')+'</p>'+
     (todo.unchecked.length?'<ul class="travel-todo">'+todo.unchecked.map(function(x){return '<li>'+esc(x)+'</li>';}).join('')+'</ul>':'')+'<p class="travel-note">在行程頁「行前準備」勾選。</p></div>'):'<p class="travel-empty">沒有待確認項目。</p>';
   var todoPanel='<section class="travel-panel" id="tp-todo" role="tabpanel" aria-labelledby="tt-todo" data-panel="todo" hidden>'+todoHtml+'</section>';
   body.innerHTML=plan+move+stay+todoPanel;
   var todoTab=dialog.querySelector('[data-tab="todo"]');todoTab.hidden=!todo;
   todoTab.querySelector('.travel-tab-n').textContent=todo&&todo.unchecked.length?' '+todo.unchecked.length:'';
   if(tab==='todo'&&!todo)tab='plan';
   showTab();paintPlanState();updateStatus();resetScroll();
  }
  function paintPlanState(){
   if(!dialog)return;
   var d=t.days[selected],done=checkins[String(d.day)]||[],lis=dialog.querySelectorAll('.travel-stops>li'),next=-1;
   lis.forEach(function(li,n){var on=done.indexOf(n)>=0;li.classList.toggle('is-done',on);li.querySelector('[data-checkin]').setAttribute('aria-pressed',String(on));if(!on&&next<0)next=n;});
   lis.forEach(function(li,n){li.classList.toggle('is-next',n===next);if(n===next)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current');});
   var pr=dialog.querySelector('.travel-progress');
   if(pr)pr.textContent=(lis.length?'已完成 '+done.filter(function(n){return n<lis.length;}).length+' / '+lis.length+(next>=0?' ・ 下一站：'+((d.items||[])[next]||{}).text:' ・ 今日行程全部完成 🎉'):'')+(saveError?'｜⚠️ 打卡無法儲存：'+saveError:'');
  }
  function showTab(){
   if(!dialog)return;
   dialog.querySelectorAll('[data-tab]').forEach(function(b){var on=b.getAttribute('data-tab')===tab;b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1;b.classList.toggle('on',on);});
   dialog.querySelectorAll('[data-panel]').forEach(function(p){p.hidden=p.getAttribute('data-panel')!==tab;});
   resetScroll();
  }
  // 開啟或切換日期時,行程一律從頂端開始
  function resetScroll(){if(!dialog)return;var body=dialog.querySelector('.travel-body');if(body)body.scrollTop=0;}
  function onClick(){open();}
  button.addEventListener('click',onClick);
  var disposeAll=function(){button.removeEventListener('click',onClick);dispose();};
  disposeAll.open=open;
  disposeAll.close=close;
  disposeAll.isOpen=function(){return !!dialog;};
  disposeAll.refresh=function(){if(dialog)paint();};
  disposeAll.selectedDay=function(){return dialog?t.days[selected].day:null;};
  return disposeAll;
 }
 return{tripClock:tripClock,today:today,zoneOf:zoneOf,dateInZone:dateInZone,timeInZone:timeInZone,countdownLabel:countdownLabel,zones:zones,
  navUrl:navUrl,usefulHours:usefulHours,navigation:navigation,validLatLng:validLatLng,parseRoute:parseRoute,tripHash:tripHash,
  loadCheckins:loadCheckins,saveCheckins:saveCheckins,stayFor:stayFor,transportFor:transportFor,rowMatchesDay:rowMatchesDay,mount:mount};
});
