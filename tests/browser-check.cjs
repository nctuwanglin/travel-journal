// CI runs everything: node tests/browser-check.cjs
// 本機可拆開同時跑:browser-check.cjs page ・ browser-check.cjs pdf 1/3 ・ pdf 2/3 ・ pdf 3/3
const {chromium}=require('playwright');
const http=require('node:http');
const path=require('node:path');
const fs=require('node:fs/promises');
const os=require('node:os');
const [,,part='all',shard='1/1']=process.argv,[nth,of]=shard.split('/').map(Number);
if(!['all','page','pdf'].includes(part)||!(nth>=1&&nth<=of))throw new Error('用法:browser-check.cjs [page | pdf 1/3]');
// python http.server 的連線佇列太短,多份同時跑會斷線,所以用 Node 伺服器;埠由系統分配,互不衝突
const root=path.join(__dirname,'..'),TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.webmanifest':'application/manifest+json'};
const server=http.createServer(async(req,res)=>{
 const file=path.join(root,decodeURIComponent(new URL(req.url,'http://x').pathname).replace(/\/$/,'/index.html'));
 const data=file.startsWith(root+path.sep)?await fs.readFile(file).catch(()=>null):null;
 res.writeHead(data?200:404,{'content-type':TYPES[path.extname(file)]||'application/octet-stream'});res.end(data||'');
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const downloads=await fs.mkdtemp(path.join(os.tmpdir(),'travel-downloads-'));
 const results=path.join(__dirname,'../test-results/pdf');
 let browser;
 try{
  browser=await chromium.launch({downloadsPath:downloads});const page=await browser.newPage({acceptDownloads:true});
  if(part!=='pdf'){
  await page.goto(base+'/tests/browser.html');
  await page.waitForFunction(()=>['passed','failed'].includes(document.body.dataset.status),{},{timeout:180000});
  const status=await page.locator('body').getAttribute('data-status');
  const result=await page.locator('#result').innerText();
  if(status!=='passed')throw new Error(result);
  console.log(result.split('\n')[0]);
  }
  if(part==='page')return;
  await fs.mkdir(results,{recursive:true});
  const errors=[];page.on('dialog',async dialog=>{errors.push(dialog.message());await dialog.dismiss();});
  for(const id of ['hokkaido-2027','kyushu-chugoku-2027','tohoku-2026','shikoku-2026','hokkaido-2013','nagoya-2027','okinawa-2026','tokyo-2026','tokyo-2022','kansai-2016','seoul-2018'].filter((_,i)=>i%of===nth-1)){
   await page.goto(base+'/#/trip/'+id);
   const before=new Set(await fs.readdir(downloads));
   let eventDownload;
   const receive=download=>{eventDownload=download;};page.on('download',receive);
   try{
    // 旅行期間(1/1–1/10)開啟行程會自動跳出旅行模式，蓋住下載按鈕；先用「✕ 關閉」關掉。沒跳出時直接下載，任何日期都適用。
    const travelDialog=page.locator('dialog.travel-mode[open]');
    await travelDialog.waitFor({state:'visible',timeout:3000}).catch(()=>{});
    if(await travelDialog.count()){
     await travelDialog.getByRole('button',{name:'關閉旅行模式',exact:true}).click();
     await page.locator('dialog.travel-mode').waitFor({state:'detached',timeout:10000});
    }
    await page.getByRole('button',{name:'⬇ 下載旅遊書',exact:true}).click();
    const deadline=Date.now()+90000;let bytes;
    while(Date.now()<deadline&&!bytes){
     if(errors.length)throw new Error(errors.join('\n'));
     for(const file of await fs.readdir(downloads)){
      if(before.has(file))continue;
      const data=await fs.readFile(path.join(downloads,file)).catch(()=>null);
      if(data&&data.length>1000&&data.subarray(0,5).toString()==='%PDF-'&&data.subarray(-1024).includes(Buffer.from('%%EOF'))){bytes=data;break;}
     }
     if(!bytes)await new Promise(resolve=>setTimeout(resolve,250));
    }
    if(!bytes)throw new Error(id+' did not produce a complete PDF file');
    await fs.writeFile(path.join(results,id+'.pdf'),bytes);
    console.log(id+': PDF '+bytes.length+' bytes; download event '+(eventDownload?'received':'filesystem fallback'));
   }finally{page.off('download',receive);}
  }
 }finally{if(browser)await browser.close();server.closeAllConnections();server.close();await fs.rm(downloads,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
