/* 出發前待確認清單:穩定 ID、舊資料遷移、寫入防呆。
   UMD: Node (module.exports) / browser (window.TripTodo) / file://。
   儲存格式只含「項目 ID → true」,絕不包含項目文字、備註或訂位代碼。 */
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
  return{VERSION:VERSION,isTodoCard:isTodoCard,cards:cards,todoId:todoId,items:items,load:load,save:save,storageKey:key};
});
