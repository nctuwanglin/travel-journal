/* 首頁小縮圖:把每趟行程圖的中央地圖裁成 img/thumbs/<同檔名>.webp(約 20–40KB)。
   用法:node tools/make_thumbs.cjs [--force]   只補缺少的縮圖;--force 全部重做。 */
'use strict';
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const WIDTH=480,HEIGHT=360,QUALITY=.72;
function trips(){
  const ctx={window:{}};require('node:vm').runInNewContext(fs.readFileSync(path.join(root,'data/trips.js'),'utf8'),ctx);
  return ctx.window.TRIPS;
}
(async()=>{
  const force=process.argv.includes('--force'),out=path.join(root,'img/thumbs');
  fs.mkdirSync(out,{recursive:true});
  const jobs=trips().filter(t=>t.mapArt).map(t=>({src:path.join(root,t.mapArt),dest:path.join(out,path.basename(t.mapArt).replace(/\.\w+$/,'.webp'))}))
    .filter(j=>force||!fs.existsSync(j.dest));
  if(!jobs.length){console.log('縮圖皆已存在');return;}
  const browser=await chromium.launch(),page=await browser.newPage();
  try{
    for(const j of jobs){
      const mime=/\.png$/i.test(j.src)?'image/png':/\.jpe?g$/i.test(j.src)?'image/jpeg':'image/webp';
      const url='data:'+mime+';base64,'+fs.readFileSync(j.src).toString('base64');
      const data=await page.evaluate(async([url,W,H,q])=>{
        const im=new Image();im.src=url;await im.decode();
        // 圖面中央是地圖本體,左右兩側是每日文字欄:取中央 40% 寬、4:3
        const w=im.naturalWidth*.4,h=w*H/W,x=(im.naturalWidth-w)/2,y=(im.naturalHeight-h)/2;
        const c=document.createElement('canvas');c.width=W;c.height=H;
        const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(im,x,y,w,h,0,0,W,H);
        return c.toDataURL('image/webp',q);
      },[url,WIDTH,HEIGHT,QUALITY]);
      if(!data.startsWith('data:image/webp'))throw new Error('瀏覽器不支援 webp 輸出');
      fs.writeFileSync(j.dest,Buffer.from(data.split(',')[1],'base64'));
      console.log(path.relative(root,j.dest),Math.round(fs.statSync(j.dest).size/1024)+'KB');
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
