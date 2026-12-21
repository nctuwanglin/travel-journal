/* 出發前待確認清單:穩定 ID、舊資料遷移、寫入防呆、純 ID + 布林值的跨裝置移轉。
   UMD: Node (module.exports) / browser (window.TripTodo) / file://。
   儲存與匯出格式只含「項目 ID → true」,絕不包含項目文字、備註或訂位代碼。 */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.TripTodo=factory();})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  var VERSION=1, PREFIX='tj_todo_', ID_RE=/^[a-z0-9][a-z0-9_-]{0,63}$/i;
  function isTodoCard(c){return !!(c&&c.title&&/待確認/.test(c.title));}
  function cards(t){return ((t&&t.info)||[]).concat((t&&t.tips)||[]).filter(isTodoCard);}
  function itemText(x){return x&&typeof x==='object'?String(x.text==null?'':x.text):String(x);}
  /* 穩定 ID:優先採用 item.id;否則依「第幾張待確認卡 + 第幾項」決定,修改項目文字不會改變 ID。
     重複 ID 會自動加上 -2、-3… 確保唯一。 */
  function todoId(t,groupIdx,itemIdx,item){
    if(item&&typeof item==='object'&&typeof item.id==='string'&&ID_RE.test(item.id)&&!(item.id in Object.prototype))return item.id;
    return 'todo-'+(groupIdx+1)+'-'+(itemIdx+1);
  }
  function items(t){
    var out=[],seen=Object.create(null);
    cards(t).forEach(function(c,g){
      (c.items||[]).forEach(function(x,i){
        var base=todoId(t,g,i,x),id=base,n=2;
        while(seen[id])id=base+'-'+(n++);
        seen[id]=true;
        out.push({id:id,text:itemText(x),group:g,index:i,card:c.title});
      });
    });
    return out;
  }
  function key(t){return PREFIX+t.id;}
  function storageOf(s){if(s!==undefined)return s;try{return typeof localStorage!=='undefined'?localStorage:null;}catch(e){return null;}}
  function describe(e){
    var name=e&&e.name||'';
    if(name==='QuotaExceededError'||name==='NS_ERROR_DOM_QUOTA_REACHED')return '儲存空間已滿';
    if(name==='SecurityError')return '瀏覽器封鎖本機儲存（可能為私密瀏覽或隱私設定）';
    return '瀏覽器拒絕寫入本機儲存';
  }
  function known(t){var m=Object.create(null);items(t).forEach(function(x){m[x.id]=true;});return m;}
  function clean(t,checked){var k=known(t),out=Object.create(null);Object.keys(checked||{}).forEach(function(id){if(k[id]&&checked[id]===true)out[id]=true;});return out;}
  /* 讀取:新格式 {"version":1,"checked":{...}};舊格式為「完整文字陣列」,自動比對成 ID 並改寫為新格式 */
  function load(t,storage){
    var s=storageOf(storage),res={checked:Object.create(null),migrated:false,error:null};
    if(!s){res.error='此瀏覽器無法使用本機儲存空間';return res;}
    var raw;
    try{raw=s.getItem(key(t));}catch(e){res.error=describe(e);return res;}
    if(!raw)return res;
    var v;try{v=JSON.parse(raw);}catch(e){return res;}
    if(Array.isArray(v)){
      var byText=Object.create(null);items(t).forEach(function(x){if(!(x.text in byText))byText[x.text]=x.id;});
      v.forEach(function(text){if(typeof text==='string'&&byText[text])res.checked[byText[text]]=true;});
      var w=save(t,res.checked,s);res.migrated=w.ok;if(!w.ok)res.error=w.error;
      return res;
    }
    if(v&&typeof v==='object'&&v.version===VERSION&&v.checked&&typeof v.checked==='object')res.checked=clean(t,v.checked);
    return res;
  }
  function save(t,checked,storage){
    var s=storageOf(storage);
    if(!s)return{ok:false,error:'此瀏覽器無法使用本機儲存空間'};
    try{s.setItem(key(t),JSON.stringify({version:VERSION,checked:clean(t,checked)}));return{ok:true,error:null};}
    catch(e){return{ok:false,error:describe(e)};}
  }
  function reset(t,storage){
    var s=storageOf(storage);
    if(!s)return{ok:false,error:'此瀏覽器無法使用本機儲存空間'};
    try{s.removeItem(key(t));return{ok:true,error:null};}catch(e){return{ok:false,error:describe(e)};}
  }
  /* 匯出:只含 version、tripId 與已勾選 ID */
  function exportData(t,checked){return{version:VERSION,tripId:t.id,checked:clean(t,checked)};}
  function exportJSON(t,checked){return JSON.stringify(exportData(t,checked));}
  /* 匯入:嚴格驗證。接受單趟 {"version":1,"tripId":"…","checked":{…}}
     或多趟 {"version":1,"trips":{"<tripId>":{"<id>":true}}};僅允許此行程已知 ID 與布林值。 */
  function importJSON(t,text){
    var fail=function(msg){return{ok:false,error:msg,checked:null,restored:0};};
    if(typeof text!=='string'||text.length>100000)return fail('檔案格式不正確');
    var v;try{v=JSON.parse(text);}catch(e){return fail('不是有效的 JSON 檔案');}
    if(!v||typeof v!=='object'||Array.isArray(v))return fail('檔案格式不正確');
    if(v.version!==VERSION)return fail('不支援的版本');
    var map;
    if(v.trips!==undefined){
      if(!v.trips||typeof v.trips!=='object'||Array.isArray(v.trips))return fail('檔案格式不正確');
      if(!Object.prototype.hasOwnProperty.call(v.trips,t.id))return fail('檔案中沒有這趟行程的進度');
      var valid=Object.keys(v.trips).every(function(key){
        var entry=v.trips[key];
        return !(key in Object.prototype)&&entry&&typeof entry==='object'&&!Array.isArray(entry)&&
          Object.keys(entry).every(function(id){return !(id in Object.prototype)&&typeof entry[id]==='boolean';});
      });
      if(!valid)return fail('每趟行程只能包含項目 ID 與布林值');
      map=v.trips[t.id];
      var extraM=Object.keys(v).filter(function(k){return k!=='version'&&k!=='trips';});
      if(extraM.length)return fail('含有不允許的欄位：'+extraM.join(', '));
    }else{
      if(v.tripId!==t.id)return fail('這份進度屬於其他行程');
      var extra=Object.keys(v).filter(function(k){return k!=='version'&&k!=='tripId'&&k!=='checked';});
      if(extra.length)return fail('含有不允許的欄位：'+extra.join(', '));
      map=v.checked;
    }
    if(!map||typeof map!=='object'||Array.isArray(map))return fail('缺少勾選資料');
    var k=known(t),out=Object.create(null),restored=0;
    var ids=Object.keys(map);
    for(var i=0;i<ids.length;i++){
      var id=ids[i];
      if(!k[id])return fail('含有未知項目 ID：'+String(id).slice(0,40));
      if(typeof map[id]!=='boolean')return fail('項目 '+id+' 的值必須是 true 或 false');
      if(map[id]){out[id]=true;restored++;}
    }
    return{ok:true,error:null,checked:out,restored:restored};
  }
  return{VERSION:VERSION,isTodoCard:isTodoCard,cards:cards,todoId:todoId,items:items,load:load,save:save,reset:reset,exportData:exportData,exportJSON:exportJSON,importJSON:importJSON,storageKey:key};
});
