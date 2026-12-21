/* Shared snapshot rules for the dashboard and maintenance CLI. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.TravelMaintenance=factory();})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  function stableStringify(x){return JSON.stringify(normalize(x));}
  function normalize(x){if(Array.isArray(x))return x.map(normalize);if(x&&typeof x==='object'){var out={};Object.keys(x).sort().forEach(function(k){out[k]=normalize(x[k]);});return out;}return x;}
  function pick(x,keys){var out={};keys.forEach(function(k){out[k]=x[k]===undefined?null:x[k];});return out;}
  function mapSnapshot(t){var out=pick(t,['title','subtitle','country','region','year','dateLabel','dateStart','dateEnd','nights','flight','stay','pass','days']);out.spots=(t.spots||[]).map(function(s){return pick(s,['name','area','day','latlng']);});return out;}
  /* 查核目標索引:key → 來源物件(WeakMap 快取)。值在讀取時才由來源物件即時計算,
     因此就地修改營業時間/價格會立即反映;陣列替換、增刪或改名時索引自動重建。
     checkState 平均 O(1)、summary O(n),不再每次 targets().find() 造成 O(n²)。 */
  function spotValue(s){var value={};Object.keys(s).forEach(function(key){if(!['ref','day','latlng'].includes(key))value[key]=s[key];});return value;}
  function buildIndex(t){
    var list=[],byKey=new Map();
    function add(key,label,get,ok){var e={key:key,label:label,get:get,ok:ok};list.push(e);if(!byKey.has(key))byKey.set(key,e);}
    ['flight','pass'].forEach(function(k){if(t[k]){var src=t[k];add(k,k==='flight'?'航班':'交通票券',function(){return t[k];},function(){return t[k]===src;});}});
    ['spots','food'].forEach(function(k){var prefix=k==='spots'?'spot':'food';(t[k]||[]).forEach(function(s){
      var name=s.name;
      add(prefix+':'+name,name,function(){return spotValue(s);},function(){return s.name===name;});
      if(s.ref&&s.ref.url)add(prefix+'-ref:'+name,name+' 推薦連結',function(){return s.ref;},function(){return s.name===name&&!!(s.ref&&s.ref.url);});
    });});
    (t.budget||[]).forEach(function(b){var item=b.item;add('budget:'+item,item,function(){return b;},function(){return b.item===item;});});
    return{list:list,byKey:byKey,sig:signature(t)};
  }
  function signature(t){return [t.flight||null,t.pass||null,t.spots||null,(t.spots||[]).length,t.food||null,(t.food||[]).length,t.budget||null,(t.budget||[]).length];}
  function sameSig(a,b){for(var i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;}
  var cache=typeof WeakMap==='function'?new WeakMap():null;
  function indexOf(t,force){
    var hit=!force&&cache&&cache.get(t);
    if(hit&&sameSig(hit.sig,signature(t)))return hit;
    hit=buildIndex(t);if(cache)cache.set(t,hit);return hit;
  }
  function invalidate(t){if(cache&&t)cache.delete(t);}
  function entry(t,key){
    var e=indexOf(t).byKey.get(key);
    if(e&&e.ok())return e;
    e=indexOf(t,true).byKey.get(key);   // 改名或新增:重建一次再找
    return e&&e.ok()?e:null;
  }
  function targets(t){var idx=indexOf(t);if(!idx.list.every(function(e){return e.ok();}))idx=indexOf(t,true);return idx.list.map(function(e){return{key:e.key,label:e.label,value:e.get()};});}
  function mapState(t,m){var r=(m.maps||{})[t.id];if(!r)return{status:'untracked'};return{record:r,status:r.imagePath!==t.mapArt||stableStringify(r.baselineSnapshot)!==stableStringify(mapSnapshot(t))?'stale':r.aligned?'aligned':'unconfirmed'};}
  function checkState(t,key,m){var r=((m.checks||{})[t.id]||{})[key],target;if(!r)return{status:'unrecorded'};target=entry(t,key);return{record:r,status:target&&stableStringify(r.snapshot)===stableStringify(target.get())?'recorded':'changed'};}
  function summary(t,m){var out={total:0,recorded:0,changed:0,unrecorded:0};var idx=indexOf(t);if(!idx.list.every(function(e){return e.ok();}))idx=indexOf(t,true);var recs=(m.checks||{})[t.id]||{};idx.list.forEach(function(x){out.total++;var r=recs[x.key];out[!r?'unrecorded':stableStringify(r.snapshot)===stableStringify(x.get())?'recorded':'changed']++;});return out;}
  return{stableStringify:stableStringify,mapSnapshot:mapSnapshot,targets:targets,invalidate:invalidate,mapState:mapState,checkState:checkState,summary:summary};
});
