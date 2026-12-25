/* Fixed-page PDF export. Each canvas is one A4 page, never a slice of a tall canvas. */
(function(){
  'use strict';
  var HTML2PDF_SRC='https://cdn.jsdelivr.net/npm/html2pdf.js@0.10.2/dist/html2pdf.bundle.min.js';
  var HTML2PDF_SRI='sha384-aBc0BOllaGWrQx51DYt978St/L7B+21jzNGc4N/jnGD0NxGwj8S/ftRgW0AkXIak';
  var html2pdfPromise=null;
  // html2pdf(約 900KB)只在使用者按「下載旅遊書」時才載入;成功後快取 promise,失敗可重試。
  function ensureHtml2Pdf(){
    if(window.html2pdf)return Promise.resolve(window.html2pdf);
    if(html2pdfPromise)return html2pdfPromise;
    html2pdfPromise=new Promise(function(resolve,reject){
      var script=document.createElement('script');
      function fail(message){html2pdfPromise=null;script.remove();reject(new Error(message));}
      script.src=HTML2PDF_SRC;script.integrity=HTML2PDF_SRI;script.crossOrigin='anonymous';script.async=true;
      script.onload=function(){window.html2pdf?resolve(window.html2pdf):fail('PDF 元件載入不完整，請重新整理後再試');};
      script.onerror=function(){fail('PDF 元件載入失敗，請確認網路連線後重試');};
      document.head.appendChild(script);
    });
    return html2pdfPromise;
  }
  function clean(node){
    var clone=node.cloneNode(true);
    clone.querySelectorAll('[id]').forEach(function(n){n.removeAttribute('id');});
    clone.removeAttribute('id');
    // 螢幕專用控制項(匯出/匯入進度、倒數、警告)不進 PDF
    clone.querySelectorAll('.no-print').forEach(function(n){n.remove();});
    // 頁面上的行程圖是 lazy;PDF 排版用的複本必須立即載入才量得到高度
    if(clone.matches&&clone.matches('img[loading]'))clone.removeAttribute('loading');
    clone.querySelectorAll('img[loading]').forEach(function(n){n.removeAttribute('loading');});
    return clone;
  }
  async function waitImages(images){
    await Promise.all(Array.from(images).map(function(im){
      return new Promise(function(resolve,reject){
        function finish(){clearTimeout(timer);im.removeEventListener('load',loaded);im.removeEventListener('error',failed);}
        function loaded(){finish();im.naturalWidth?resolve():reject(new Error('行程圖無法讀取'));}
        function failed(){finish();reject(new Error('行程圖載入失敗，請確認圖片後重試'));}
        var timer=setTimeout(function(){finish();reject(new Error('行程圖載入逾時，請稍後重試'));},15000);
        im.addEventListener('load',loaded);im.addEventListener('error',failed);
        // loading="lazy" 的圖若還沒捲到附近不會開始下載;匯出前改為立即載入
        if(im.loading==='lazy'&&!im.complete)im.loading='eager';
        if(im.complete)loaded();
      });
    }));
  }
  async function buildPages(source,options){
    options=options||{};
    var holder=document.createElement('div');holder.className='book-stage';
    var status=document.createElement('div');status.className='book-status';status.setAttribute('role','status');status.textContent='正在整理旅遊書…';holder.appendChild(status);
    document.body.appendChild(holder);
    var pages=[],content;
    function newPage(){
      var page=document.createElement('article');page.className='book-page';
      content=document.createElement('div');content.className='book-content trip pdfbook';page.appendChild(content);
      holder.appendChild(page);pages.push(page);return page;
    }
    function fits(block,heading){
      if(heading)content.appendChild(heading);content.appendChild(block);
      var bottom=content.getBoundingClientRect().bottom;
      var ok=block.getBoundingClientRect().bottom<=bottom-2 && content.scrollHeight<=content.clientHeight;
      block.remove();if(heading)heading.remove();return ok;
    }
    function place(block,heading){
      if(!fits(block,heading))return false;
      if(heading)content.appendChild(heading);content.appendChild(block);return true;
    }
    function append(block,heading){
      if(place(block,heading))return;
      if(content.children.length){newPage();if(place(block,heading))return;}
      // Only oversized blocks are split. A row/stop/list item is always kept whole.
      var selector=block.matches('.day')?'.stop':block.querySelector('tbody')?'tbody tr':block.querySelector('.ulist')?'.ulist li':block.querySelector('.stay-item')?'.stay-item':null;
      var items=selector?Array.from(block.querySelectorAll(selector)):[];
      if(items.length<2)throw new Error('有內容超出單頁，請縮短過長的單筆文字後重試');
      var chunks=[],chunk,container;
      function emptyChunk(){
        var c=clean(block);c.querySelectorAll(selector).forEach(function(n){n.remove();});
        if(selector==='.stop')c.querySelectorAll('.tip').forEach(function(n){n.remove();});
        return c;
      }
      function itemContainer(c){return c.querySelector(selector==='.stop'?'.day-body':selector==='tbody tr'?'tbody':selector==='.stay-item'?'.infocard':'.ulist')||c;}
      chunk=emptyChunk();container=itemContainer(chunk);
      items.forEach(function(item){
        var n=clean(item);container.appendChild(n);
        if(!fits(chunk,chunks.length?null:heading)){
          n.remove();
          if(!container.children.length)throw new Error('單筆內容超出 PDF 頁面，請縮短內容後重試');
          chunks.push(chunk);chunk=emptyChunk();container=itemContainer(chunk);container.appendChild(n);
          if(!fits(chunk,null))throw new Error('單筆內容超出 PDF 頁面，請縮短內容後重試');
        }
      });
      chunks.push(chunk);
      chunks.forEach(function(c,i){
        if(i){var label=c.querySelector('.day-head .th,h3');if(label){var more=document.createElement('span');more.className='book-continuation';more.textContent='（續）';label.appendChild(more);}}
        append(c,i?null:heading);
      });
      if(selector==='.stop')block.querySelectorAll('.tip').forEach(function(tip){append(clean(tip));});
    }
    // 頁面上「點開看」的當日景點與美食,在旅遊書裡全部攤開,接在當天行程後面
    function expand(node){
      if(node.matches('.days,.ucols,.infogrid'))return Array.from(node.children).reduce(function(all,n){return all.concat(expand(n));},[]);
      if(node.matches('.day-more')){
        var label=node.querySelector('summary'),items=Array.from(node.children).filter(function(n){return n!==label;}).map(clean);
        if(items[0]&&!node.closest('.day')){var h=document.createElement('p');h.className='book-sub';h.textContent=label.textContent;items[0].prepend(h);}
        return items;
      }
      var more=node.matches('.day')&&node.querySelector('.day-more');
      if(!more)return[clean(node)];
      var day=clean(node);day.querySelector('.day-more').remove();
      return[day].concat(expand(more));
    }
    try{
      // Images/fonts are measured only after they have settled; failed images stop export.
      await waitImages(source.querySelectorAll('img.mapart'));
      if(document.fonts){
        var fontTimer;
        try{await Promise.race([document.fonts.ready,new Promise(function(_,reject){fontTimer=setTimeout(function(){reject(new Error('字型載入逾時，請稍後重試'));},15000);})]);}
        finally{clearTimeout(fontTimer);}
      }
      newPage();
      var cover=source.querySelector('.cover');if(cover){var c=clean(cover);c.querySelectorAll('.back,.no-print').forEach(function(n){n.remove();});append(c);}
      var art=source.querySelector('img.mapart');
      if(art){
        if(content.children.length)newPage();
        var artBlock=document.createElement('div');artBlock.appendChild(clean(art));
        append(artBlock);newPage();
      }
      for(var section of source.querySelectorAll('.section')){
        if(section.classList.contains('no-print')||section.querySelector('.detailmap,.mapart'))continue;
        var heading=clean(section.querySelector('.sec-head'));
        for(var part of Array.from(section.children).slice(1)){
          if(part.classList.contains('no-print'))continue;
          for(var b of expand(part)){append(b,heading);heading=null;}
        }
      }
      if(!content.children.length&&pages.length>1)pages.pop().remove();
      pages.forEach(function(page,i){
        var footer=document.createElement('footer');footer.className='book-footer';
        var title=document.createElement('span');title.textContent=options.title||'行程集錦';
        var number=document.createElement('span');number.textContent=(i+1)+' / '+pages.length;
        footer.append(title,number);page.appendChild(footer);
      });
      return{holder:holder,pages:pages,status:status,dispose:function(){holder.remove();}};
    }catch(e){holder.remove();throw e;}
  }
  async function download(source,trip,button){
    if(location.protocol==='file:'&&source.querySelector('img.mapart'))throw new Error('含行程圖的 PDF 請從線上網站或本機 HTTP 預覽下載，無法由 file:// 匯出本機圖片。請依維護指南啟動本機預覽。');
    var book,original=button.textContent;
    button.disabled=true;
    try{
      if(!window.html2pdf){button.textContent='載入 PDF 元件…';await ensureHtml2Pdf();}
      button.textContent='整理旅遊書中…';
      book=await buildPages(source,{title:trip.country+' '+trip.region+' '+trip.year});
      var pdf;
      for(var i=0;i<book.pages.length;i++){
        var page=book.pages[i];book.status.textContent='產生 PDF '+(i+1)+' / '+book.pages.length+' 頁…';button.textContent=book.status.textContent;
        var worker=window.html2pdf().set({margin:0,image:{type:'jpeg',quality:.95},html2canvas:{scale:2,useCORS:true,backgroundColor:'#fff',scrollX:0,scrollY:0},jsPDF:{unit:'mm',format:'a4',orientation:'portrait'},pagebreak:{mode:[]},enableLinks:false}).from(page).toCanvas();
        var canvas=await worker.get('canvas');
        if(!pdf){
          pdf=await worker.toPdf().get('pdf');
          // The worker provides its bundled jsPDF instance. Replace its automatic slices.
          while(pdf.getNumberOfPages())pdf.deletePage(1);
        }
        pdf.addPage();pdf.addImage(canvas.toDataURL('image/jpeg',.95),'JPEG',0,0,210,297);
        var bounds=page.getBoundingClientRect();
        page.querySelectorAll('a[href]').forEach(function(link){
          if(!/^https?:\/\//i.test(link.href))return;
          Array.from(link.getClientRects()).forEach(function(r){pdf.link((r.left-bounds.left)*210/bounds.width,(r.top-bounds.top)*297/bounds.height,r.width*210/bounds.width,r.height*297/bounds.height,{url:link.href});});
        });
        canvas.width=canvas.height=0;
      }
      pdf.setProperties({title:trip.title+' — 旅遊書',subject:'行程集錦',creator:'Travel Journal'});
      await pdf.save(trip.region+'_'+trip.year+'_旅遊書.pdf',{returnPromise:true});
    }finally{if(book)book.dispose();button.disabled=false;button.textContent=original;}
  }
  window.TravelBook={buildPages:buildPages,download:download,ensureHtml2Pdf:ensureHtml2Pdf};
})();
