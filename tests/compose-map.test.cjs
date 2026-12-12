const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const C=require('../tools/compose_map.cjs');

const ROOT=path.join(__dirname,'..');
const trip={id:'demo',days:[
 {day:1,date:'7/31 (六)',theme:'福岡｜抵達',items:[{time:'晚餐',text:'博多拉麵 ShinShin'},{time:'住',text:'天神索拉利亞西鐵酒店'}]},
 {day:2,date:'8/1 (日)',theme:'北九州',items:[{time:'玩',text:'小倉城'}]}]};
const layout=(lines,date='7/31(六)')=>({trip:'demo',elements:[
 {type:'day',day:1,date,region:'福岡',lines},
 {type:'day',day:2,date:'8/1(日)',region:'北九州',lines:['小倉城']}]});

test('layout text that matches the day itinerary passes',()=>{
 assert.deepEqual(C.checkLayout(layout(['晚餐 ShinShin','住 天神索拉利亞西鐵酒店']),trip),[]);
});
test('a mis-written character or unknown word is reported',()=>{
 const p=C.checkLayout(layout(['住 天神索拉利亞西鉄酒店','晚餐 ShinShln']),trip);
 assert.equal(p.length,2);assert.match(p[0],/鉄/);assert.match(p[1],/ShinShln/);
});
test('date or day-count drift from the itinerary is reported',()=>{
 assert.ok(C.checkLayout(layout(['住 天神索拉利亞西鐵酒店'],'8/1(六)'),trip).some(x=>x.includes('日期')));
 const missing={trip:'demo',elements:[{type:'day',day:1,date:'7/31(六)',region:'福岡',lines:[]}]};
 assert.ok(C.checkLayout(missing,trip).some(x=>x.includes('天數')));
});
test('html escapes itinerary text',()=>{
 const h=C.buildHtml({width:10,height:10,elements:[{type:'text',x:0,y:0,size:9,text:'<b>&'}]},{bgUrl:'x.png'});
 assert.ok(h.includes('&lt;b&gt;&amp;'));assert.ok(!h.includes('<b>&'));
});

const dir=path.join(ROOT,'map-art/layouts');
const layouts=fs.existsSync(dir)?fs.readdirSync(dir).filter(f=>f.endsWith('.json')):[];
const trips=C.loadTrips();
for(const f of layouts){
 test(`map layout ${f} matches its trip, base image and output`,()=>{
  const L=JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));
  const bg=path.resolve(dir,L.background);
  assert.ok(fs.existsSync(bg),`missing base ${L.background}`);
  assert.deepEqual(C.pngSize(fs.readFileSync(bg)),{width:L.width,height:L.height});
  assert.deepEqual(C.checkLayout(L,trips.find(t=>t.id===L.trip)),[]);
  assert.ok(fs.existsSync(path.join(ROOT,L.output)),`missing output ${L.output}`);
 });
}
