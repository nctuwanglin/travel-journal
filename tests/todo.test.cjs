const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const T=require('../trip-todo.js');

function memory(initial){
 return {data:{...initial},getItem(k){return Object.prototype.hasOwnProperty.call(this.data,k)?this.data[k]:null;},setItem(k,v){this.data[k]=String(v);},removeItem(k){delete this.data[k];}};
}
const trip={id:'demo',info:[
 {title:'🚗 自駕注意',items:['不是待辦']},
 {title:'⏳ 出發前待確認',items:['待確認：旅平險。','待確認：eSIM。（訂位代號 ABC123）','待確認：eSIM。（訂位代號 ABC123）']},
 {title:'📌 其他待確認',items:[{id:'visit-japan-web',text:'Visit Japan Web'},{id:'visit-japan-web',text:'重複 ID'}]}
]};
function published(){const ctx={window:{}};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../data/trips.js'),'utf8'),ctx);return ctx.window.TRIPS;}

test('stable IDs come from card/item position (or explicit id), are unique, and survive text edits',()=>{
 const ids=T.items(trip).map(x=>x.id);
 assert.deepEqual(ids,['todo-1-1','todo-1-2','todo-1-3','visit-japan-web','visit-japan-web-2']);
 const edited=JSON.parse(JSON.stringify(trip));edited.info[1].items[0]='待確認：旅平險（已改寫）';
 assert.deepEqual(T.items(edited).map(x=>x.id),ids);
 assert.equal(new Set(ids).size,ids.length);
 for(const t of published()){const list=T.items(t);assert.equal(new Set(list.map(x=>x.id)).size,list.length,t.id);}
 assert.equal(T.items(published().find(t=>t.id==='hokkaido-2027')).length,7);
});

test('legacy full-text array migrates to the ID map without losing checkmarks',()=>{
 const mem=memory({tj_todo_demo:JSON.stringify(['待確認：eSIM。（訂位代號 ABC123）','Visit Japan Web','已刪除的舊項目'])});
 const r=T.load(trip,mem);
 assert.equal(r.migrated,true);assert.equal(r.error,null);
 assert.deepEqual({...r.checked},{'todo-1-2':true,'visit-japan-web':true});
 const stored=JSON.parse(mem.data.tj_todo_demo);
 assert.deepEqual(stored,{version:1,checked:{'todo-1-2':true,'visit-japan-web':true}});
 assert.ok(!mem.data.tj_todo_demo.includes('eSIM')&&!mem.data.tj_todo_demo.includes('ABC123'),'storage holds no item text');
 // Second load reads the new format and does not migrate again.
 const again=T.load(trip,mem);assert.equal(again.migrated,false);assert.deepEqual(again.checked,r.checked);
});

test('real hokkaido-2027 legacy storage migrates every checked item',()=>{
 const h=published().find(t=>t.id==='hokkaido-2027'),list=T.items(h);
 const mem=memory({'tj_todo_hokkaido-2027':JSON.stringify([list[0].text,list[3].text,list[6].text])});
 assert.deepEqual(Object.keys(T.load(h,mem).checked),[list[0].id,list[3].id,list[6].id]);
});

test('saved progress contains only item IDs, never item text or booking codes',()=>{
 const mem=memory({});T.save(trip,{'todo-1-2':true,'todo-1-1':false,'unknown':true,'visit-japan-web':true},mem);
 const json=mem.getItem('tj_todo_demo');
 assert.deepEqual(JSON.parse(json).checked,{'todo-1-2':true,'visit-japan-web':true});
 for(const forbidden of ['待確認','eSIM','ABC123','Visit Japan','訂位'])assert.ok(!json.includes(forbidden),forbidden);
});

test('storage failures are surfaced, never silently swallowed',()=>{
 const quota={getItem(){return null;},setItem(){const e=new Error('quota');e.name='QuotaExceededError';throw e;},removeItem(){throw Object.assign(new Error('x'),{name:'SecurityError'});}};
 const w=T.save(trip,{'todo-1-1':true},quota);assert.equal(w.ok,false);assert.match(w.error,/已滿/);
 const blocked={getItem(){throw Object.assign(new Error('denied'),{name:'SecurityError'});}};
 const r=T.load(trip,blocked);assert.deepEqual({...r.checked},{});assert.match(r.error,/私密瀏覽|封鎖/);
 assert.ok(T.load(trip,null).error,'no storage at all');
 // Legacy migration that cannot be written keeps checkmarks in memory and reports the error.
 const legacyFull={getItem(){return JSON.stringify(['待確認：旅平險。']);},setItem:quota.setItem};
 const m=T.load(trip,legacyFull);assert.deepEqual({...m.checked},{'todo-1-1':true});assert.equal(m.migrated,false);assert.ok(m.error);
 // Corrupt JSON never throws.
 assert.deepEqual({...T.load(trip,memory({tj_todo_demo:'{oops'})).checked},{});
});

test('index.html todo section keeps PDF-safe span.todo-box markup and a no-print warning',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 assert.ok(html.includes('<span class="todo-box" aria-hidden="true"></span>'));
 assert.ok(!/\binput(?:\[[^\]]*\]|:[a-z-]+(?:\([^)]*\))?)*::?(?:before|after)\b/i.test(html),'no pseudo-elements on <input>');
 assert.ok(!/color-mix\(/.test(html),'no color-mix()');
 assert.ok(!/匯出進度|匯入進度/.test(html));
 assert.match(html,/class="todo-warn no-print"/);
 assert.ok(!/catch\(e\)\{\}\}\s*\n\s*function todoSection/.test(html));
 assert.ok(!html.includes('function saveTodo'),'legacy silent-catch writer removed');
});

test('prototype names cannot become checklist entries',()=>{
 for(const id of ['constructor','__proto__','toString','hasOwnProperty']){
  const checked={[id]:true};
  const loaded=T.load(trip,memory({tj_todo_demo:JSON.stringify({version:1,checked})}));
  assert.equal(Object.getPrototypeOf(loaded.checked),null);
  assert.deepEqual(Object.keys(loaded.checked),[]);
 }
});
