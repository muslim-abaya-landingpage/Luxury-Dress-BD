(function(g){'use strict';
 var PATHS=['product-config.js','category-products.js','product-links-data.js','product-catalog-sections.js'];
 var baseTexts=null; // the catalog files this page's data came from (product-merge.js compares with them)
 var base=null,assets={},request=null,job=null,checking=false,timer=null,notify=function(){},lastLiveError='';
 // Photos already sent to R2 in this browser session (local path -> CDN URL). A later save of the same
 // product may still carry the local path from the editor; it is swapped for the URL instead of being
 // committed as a file that does not exist in the repository (DR-9, 2026-11-02).
 var uploaded={};try{uploaded=JSON.parse(sessionStorage.getItem('ma_r2_uploaded')||'{}')||{};}catch(e){uploaded={};}
 function rememberUploaded(){try{sessionStorage.setItem('ma_r2_uploaded',JSON.stringify(uploaded));}catch(e){}}
 async function assertPhotosExist(files){
  var re=/(^|["'(\s])\/?(images\/uploads\/[A-Za-z0-9_.-]+\.(?:webp|avif|jpg|png))/g,seen={},missing=[];
  files.forEach(function(f){var m;re.lastIndex=0;while((m=re.exec(f.content))){seen[m[2]]=1;}});
  var list=Object.keys(seen);
  for(var i=0;i<list.length;i++){
   var ok=false;try{var r=await fetch('/'+list[i],{method:'HEAD',cache:'no-store',redirect:'manual'});ok=r.ok;}catch(e){ok=false;}
   if(!ok)missing.push(list[i]);
  }
  if(missing.length)throw Error('PHOTO_NOT_UPLOADED: '+missing.join(', ')+' — this photo is not on the website or Cloudflare R2. Choose the photo again, then save.');
 }
 // Photos start going to R2 the moment they are chosen (like the WordPress media library), so Publish
 // only waits for the ones still on their way. One shared limit of 3 uploads at a time.
 var pending={},active=0,waiting=[],UPLOAD_LIMIT=3;
 function slot(){if(active<UPLOAD_LIMIT){active++;return Promise.resolve();}return new Promise(function(r){waiting.push(r);});}
 function release(){var n=waiting.shift();if(n)n();else active--;}
 function ensureUpload(item){
  if(uploaded[item.path])return Promise.resolve({ok:true,url:uploaded[item.path]});
  if(pending[item.path])return pending[item.path];
  var job=slot().then(function(){return g.MaAdmin.uploadImage(item.path,item.content,'image/webp');})
   .catch(function(e){return {ok:false,message:e&&e.message};})
   .then(function(up){release();if(up&&up.ok&&up.url){uploaded[item.path]=up.url;rememberUploaded();}else delete pending[item.path];return up;});
  pending[item.path]=job;return job;
 }
 function call(type,data){return g.MaAdmin.call(type,data||{},{maxAgeMs:0});}
 function bytes(text){return new TextEncoder().encode(text);}
 function hex(buf){return Array.from(new Uint8Array(buf)).map(function(b){return b.toString(16).padStart(2,'0');}).join('');}
 async function gitHash(text){var content=bytes(text),header=bytes('blob '+content.length+'\u0000'),full=new Uint8Array(header.length+content.length);full.set(header);full.set(content,header.length);return hex(await crypto.subtle.digest('SHA-1',full));}
 function storeJob(){try{sessionStorage.setItem('ma_product_publish_job',JSON.stringify(job));}catch(e){}}
 function setJob(j){job=j;storeJob();}
 function status(s,error){notify(s,!!error);}
 function sha256Hex(text){return crypto.subtle.digest('SHA-256',bytes(text)).then(hex);}
 // The order-check code files change only with a website deploy: fetched together, reused for 10 minutes.
 var codeCache={};
 function codeText(path){
  var c=codeCache[path];if(c&&Date.now()-c.at<600000)return c.text;
  var text=fetch('/'+path+'?live='+Date.now(),{cache:'no-store'}).then(function(r){if(!r.ok)throw Error('LIVE_CODE_'+path);return r.text();});
  codeCache[path]={at:Date.now(),text:text};text.catch(function(){delete codeCache[path];});return text;
 }
 function prefetchCode(){['catalog-validation-core.js','product-utils.js','product-catalog-sync.js'].forEach(function(p){codeText(p).catch(function(){});});}
 // Same order-check data the website build makes (scripts/build-catalog-validation.mjs), computed in a
 // sandboxed Web Worker from the files just saved, so order prices match what visitors now see.
 async function buildValidation(map,sha){
  var code3=await Promise.all([codeText('catalog-validation-core.js'),codeText('product-utils.js'),codeText('product-catalog-sync.js')]);
  var core=code3[0],utils=code3[1],sync=code3[2];
  var sources=['product-config.js','product-utils.js','category-products.js','product-links-data.js','product-catalog-sync.js'];
  var texts={'product-config.js':map['product-config.js'],'product-utils.js':utils,'category-products.js':map['category-products.js'],'product-links-data.js':map['product-links-data.js'],'product-catalog-sync.js':sync};
  if(sources.some(function(f){return typeof texts[f]!=='string';}))throw Error('LIVE_FILES_MISSING');
  var feedBuilder = String.raw`
function buildMetaFeed(w){
 var site='https://muslimabaya.com',columns=['id','title','description','availability','condition','price','link','image_link','brand','product_type','additional_image_link','color','size','inventory'];
 function cell(v){return '"'+String(v==null?'':v).replace(/[\r\n]+/g,' ').replace(/"/g,'""')+'"';}
 function absolute(raw){var v=String(raw||'').trim();if(!v||/^(?:data:|blob:|javascript:)/i.test(v))return '';try{return new URL(v,site+'/').href;}catch(e){return '';}}
 // The website shows every photo; Meta takes at most 20 extra ones and 2000 characters per product.
 function extraPhotos(all){var out=all.slice(1,21);while(out.join(',').length>2000)out.pop();return out.join(',');}
 function clean(v){return String(v==null?'':v).replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();}
 var sections=new Map((w.CATALOG_SECTIONS||[]).map(function(x){return [x.key,x];})),seen=new Set(),rows=[];
 var catalog=w.maCatalog.normalizeAll(w.CATEGORY_PRODUCTS,w.PRODUCT_LINKS_DATA||w.PRODUCT_IMAGE_LISTS||{});
 Object.keys(catalog).forEach(function(category){
  (catalog[category]||[]).forEach(function(p){
   if(!p||!p.id||!p.name||p.isImageView===true||p.catalogVisibility==='hidden'||seen.has(String(p.id))||!w.maCatalog.isPublishedProduct(p))return;
   var price=Number(p.price),images=[p.image].concat(Array.isArray(p.images)?p.images:[]).map(absolute).filter(function(u,i,a){return u&&a.indexOf(u)===i;});
   if(!Number.isFinite(price)||price<=0||!images.length)return;
   seen.add(String(p.id));
   var stock=w.maCatalog.getStockStatus(p),section=sections.get(category);
   var details=[p.name,p.fabric?'Fabric: '+clean(p.fabric):'',p.colorLabel||p.color?'Color: '+clean(p.colorLabel||p.color):'',Array.isArray(p.sizes)&&p.sizes.length?'Available sizes: '+p.sizes.map(clean).join(', '):'',p.detailNote?clean(p.detailNote):''].filter(Boolean).join(' | ');
   var inventory=stock.qty!=null&&stock.qty!==''&&Number.isFinite(Number(stock.qty))?Math.max(0,Number(stock.qty)):'';
   rows.push([String(p.id),clean(p.name).slice(0,150),details.slice(0,5000),stock.inStock?'in stock':'out of stock','new',price.toFixed(2)+' BDT',site+'/product/'+encodeURIComponent(String(p.id)),images[0],'MUSLIM ABAYA',clean(section&&(section.menu||section.menuBn)||category),extraPhotos(images),clean(p.colorLabel||p.color),Array.isArray(p.sizes)?p.sizes.map(clean).join(', '):'',inventory]);
  });
 });
 if(!rows.length)throw Error('META_FEED_EMPTY');
 return [columns].concat(rows).map(function(row){return row.map(cell).join(',');}).join('\r\n')+'\r\n';
}`;
  var code='var __post=self.postMessage.bind(self);(function(){var window={},console={log:function(){},info:function(){},warn:function(){},error:function(){}},self,fetch,XMLHttpRequest,importScripts,setTimeout,setInterval,localStorage,sessionStorage,indexedDB,document,location,navigator,postMessage,caches;\n'+(texts['product-catalog-sections.js']||'')+'\n;\n'+sources.map(function(f){return texts[f];}).join('\n;\n')+'\n;\n'+core+'\n;\n'+feedBuilder+'\n;try{__post({ok:true,sources:window.__maValidationSources,products:window.__maBuildValidationProducts(window),delivery:window.__maValidationDelivery?window.__maValidationDelivery(window):null,metaFeed:buildMetaFeed(window)});}catch(e){__post({ok:false,error:String(e&&e.message||e)});}})();';
  var url=URL.createObjectURL(new Blob([code],{type:'text/javascript'})),worker=new Worker(url);
  var out=await new Promise(function(resolve,reject){var t=setTimeout(function(){reject(Error('LIVE_TIMEOUT'));},15000);worker.onmessage=function(e){clearTimeout(t);resolve(e.data);};worker.onerror=function(e){clearTimeout(t);e.preventDefault&&e.preventDefault();reject(Error('LIVE_WORKER'));};}).finally(function(){worker.terminate();URL.revokeObjectURL(url);});
  if(!out||!out.ok||JSON.stringify(out.sources)!==JSON.stringify(sources))throw Error('LIVE_VALIDATION');
  var hash=await sha256Hex(sources.map(function(f){return f+'\u0000'+texts[f]+'\u0000';}).join(''));
  var vj={version:1,releaseSha:sha,sources:sources,sourceSha256:hash,products:out.products};if(out.delivery)vj.delivery=out.delivery;
  if(typeof out.metaFeed!=='string'||!out.metaFeed.startsWith('"id","title","description"'))throw Error('LIVE_META_FEED');
  return {products:out.products,json:JSON.stringify(vj),metaFeed:out.metaFeed};
 }
 async function pushLive(files,sent,sha){
  try{
   var session=g.MaAdmin&&g.MaAdmin.getSession&&g.MaAdmin.getSession();if(!session||!session.token)return false;
   var map={};files.forEach(function(f){map[f.path]=f.content;});
   var v=await buildValidation(map,sha),index={},names={};
   v.products.forEach(function(p){index[p.id]=p.category;names[p.id]=p.name;});
   var res=await fetch('/api/live-publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({Token:session.token,sha:sha,files:map,validation:v.json,index:index,names:names,metaFeed:v.metaFeed,assets:(sent||[]).map(function(a){return {path:a.path,content:a.content};})})});
   var r=await res.json().catch(function(){return null;});
   if(r&&r.ok){
     // The D1 write succeeding is not proof that customers receive this catalog.
     // Verify the actual served catalog bytes before showing a green Live status.
     for(var attempt=0;attempt<3;attempt++){
       try{
         var response=await fetch('/category-products.js?live_verify='+encodeURIComponent(sha)+'-'+Date.now(),{cache:'no-store'});
         if(response.ok&&(await response.text())===map['category-products.js']){lastLiveError='';return true;}
       }catch(verifyError){}
       if(attempt<2)await new Promise(function(resolve){setTimeout(resolve,700);});
     }
     lastLiveError='LIVE_CATALOG_NOT_YET_VISIBLE';return false;
   }
   lastLiveError=(r&&r.error)||('HTTP '+res.status);
   return false;
  }catch(e){lastLiveError='Connection or validation failed';return false;}
 }
 // Fast save (/api/catalog-save): one Cloudflare request commits to GitHub and makes the catalog live.
 // Returns null when that endpoint is not set up yet (or not deployed), so the old Apps Script path runs.
 async function fastSave(data){
  var session=g.MaAdmin&&g.MaAdmin.getSession&&g.MaAdmin.getSession();if(!session||!session.token)return null;
  var map={};data.files.forEach(function(f){map[f.path]=f.content;});
  var v;try{v=await buildValidation(map,'0'.repeat(40));}catch(e){return null;}
  var index={},names={};v.products.forEach(function(p){index[p.id]=p.category;names[p.id]=p.name;});
  var res;
  try{res=await fetch('/api/catalog-save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({Token:session.token,requestId:data.requestId,baseShas:data.baseShas,files:data.files,validation:v.json,index:index,names:names,metaFeed:v.metaFeed})});}
  catch(e){throw Error('Connection lost while saving. Reload current data to see whether the save went through.');}
  var r=await res.json().catch(function(){return null;});
  if(res.status===404||res.status===405||(r&&r.error==='NOT_CONFIGURED'))return null;
  // Token expired, deleted or without access: save the old way so nothing is lost, and tell the owner.
  if(r&&/^GITHUB_ACCESS_/.test(String(r.error||''))){tokenNotice('bad','Fast save is off: the Cloudflare GitHub token is not working ('+r.error+'). This save is using the older, slower route.');return null;}
  if(!r||!r.ok||!r.sha){var saveError=Error((r&&(r.message||r.error))||('HTTP '+res.status));saveError.code=(r&&r.error)||'';throw saveError;}
  return r;
 }
 // Owner notice when a GitHub token is about to expire or no longer works (Settings has the replacement steps).
 function tokenNotice(state,message){
  var host=document.getElementById('pmSaveStatus');if(!host)return;
  var el=document.getElementById('pmTokenNotice');
  if(!el){el=document.createElement('p');el.id='pmTokenNotice';el.setAttribute('role','alert');host.parentNode.insertBefore(el,host.nextSibling);}
  el.style.cssText='margin:8px 0;padding:10px 12px;border-left:4px solid '+(state==='bad'?'#d63638':'#dba617')+';background:'+(state==='bad'?'#fcf0f1':'#fcf9e8')+';color:#1d2327;font-size:14px';
  el.innerHTML='';el.appendChild(document.createTextNode('⚠ '+message+' '));
  var a=document.createElement('a');a.href='admin-setup.html#stTokens';a.textContent='How to fix →';el.appendChild(a);
 }
 function checkTokens(){
  var session=g.MaAdmin&&g.MaAdmin.getSession&&g.MaAdmin.getSession();if(!session||!session.token)return;
  fetch('/api/token-status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({Token:session.token})})
   .then(function(r){return r.json();}).then(function(res){
    var gh=res&&res.ok&&(res.items||[]).filter(function(i){return i.id==='cf-github';})[0];
    if(gh&&(gh.state==='bad'||gh.state==='warn'))tokenNotice(gh.state,'Fast-save GitHub token: '+gh.message);
   }).catch(function(){});
 }
 async function servesFiles(shas){
  try{for(var path of Object.keys(shas)){var r=await fetch('/'+path+'?live='+Date.now(),{cache:'no-store'});if(!r.ok||await gitHash(await r.text())!==shas[path])return false;}return Object.keys(shas).length>0;}catch(e){return false;}
 }
 async function check(){
  if(!job||checking)return;checking=true;
  try {
   var manifest=await fetch('/catalog-validation.json?publish='+job.sha+'-'+Date.now(),{cache:'no-store'}).then(function(r){if(!r.ok)throw Error('NOT_READY');return r.json();});
   var live=manifest.releaseSha===job.sha&&(!job.productId||manifest.products.some(function(p){return p.id===job.productId;}));
   // A later commit (another save, a code update) can be the one that went live; it still carries this save,
   // so also accept the change as live when the site serves exactly the catalog files this save wrote.
   if(!live&&manifest.releaseSha!==job.sha&&job.shas)live=await servesFiles(job.shas);
   if(live){status('✅ Product is visible on the website.');document.dispatchEvent(new CustomEvent('ma-product-live',{detail:job}));setJob(null);clearTimeout(timer);return;}
   try{var r=await call('AdminCatalogStatus',{Sha:job.sha});if(r.state==='failed'){status('Publish check failed. The previous site is still live; the new details are saved.',true);clearTimeout(timer);return;}}catch(e){}
   status('Photos and details saved. Publishing to the website…');
  }catch(e){status('Details saved. Checking publish status…');}
  finally{checking=false;}
  if(job&&Date.now()-job.started<10*60*1000)timer=setTimeout(check,5000);
  else if(job)status('Details are saved; publishing is not confirmed yet. Click “Check publish status”.',true);
 }
 // GitHub head + catalog file SHAs straight from Cloudflare (/api/catalog-state); null → Apps Script.
 async function edgeState(){
  var session=g.MaAdmin&&g.MaAdmin.getSession&&g.MaAdmin.getSession();if(!session||!session.token)return null;
  var r=await fetch('/api/catalog-state',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({Token:session.token})});
  var j=await r.json().catch(function(){return null;});
  return j&&j.ok&&j.version===1&&j.head&&j.shas?j:null;
 }
 async function init(onStatus,reloadData){
  notify=onStatus;status('Syncing current product data…');
  base=await edgeState().catch(function(){return null;})||await call('AdminCatalogState');if(base.version!==1)throw Error('The new publishing system is not active yet.');
  prefetchCode();
  var paths=PATHS,texts={};
  for(var path of paths){var response=await fetch('/'+path+'?catalog='+base.head,{cache:'reload'});if(response.ok)texts[path]=await response.text();if(!response.ok||await gitHash(texts[path])!==base.shas[path])throw Error('Earlier changes are being published. Reload current data in a moment.');}
  for(var path of paths)await new Promise(function(resolve,reject){var script=document.createElement('script');script.src='/'+path+'?catalog='+base.head;script.onload=resolve;script.onerror=reject;document.head.appendChild(script);});
  baseTexts=texts;reloadData();status('Ready. Add a new product or edit an existing one.');checkTokens();
  try{job=JSON.parse(sessionStorage.getItem('ma_product_publish_job')||'null');}catch(e){}if(job)check();
 }
 /**
  * The newest catalog, for a save that met a change made elsewhere: { state, texts }. That change may still be on its
  * way to the website, so it waits up to WAIT_LATEST for the site to serve exactly the files GitHub has.
  */
 var WAIT_LATEST=180000;
 async function latest(waitMs,pauseMs){
  var until=Date.now()+(waitMs==null?WAIT_LATEST:waitMs);
  for(;;){
   var state=await edgeState().catch(function(){return null;})||await call('AdminCatalogState'),texts={},ready=true;
   for(var path of PATHS){
    var r=await fetch('/'+path+'?catalog='+state.head+'-'+Date.now(),{cache:'reload'}).catch(function(){return null;});
    if(r&&r.ok)texts[path]=await r.text();
    if(!r||!r.ok||await gitHash(texts[path])!==state.shas[path]){ready=false;break;}
   }
   if(ready)return {state:state,texts:texts};
   if(Date.now()>=until)throw Error('Another change is still going live. Wait a minute, then press Update again');
   status('Another change is going live. Your save continues right after it… keep this page open.');
   await new Promise(function(resolve){setTimeout(resolve,pauseMs||5000);});
  }
 }
 /** From now on this page's data is based on that catalog. */
 function adopt(newer){base={version:1,head:newer.state.head,shas:newer.state.shas};baseTexts=newer.texts;request=null;}
 function keepTexts(files){baseTexts={};files.forEach(function(f){baseTexts[f.path]=f.content;});}
 async function publish(files,target){
  if(!base)throw Error('Current data is not ready. Refresh the page and try again.');
  // Only referenced photos are uploaded. Image bytes go to R2 first; the catalog commit contains URLs only.
  var text=files.map(function(f){return f.content;}).join('\n');
  Object.keys(assets).forEach(function(k){if(text.indexOf(k)<0)delete assets[k];});
  var queued=Object.keys(assets).map(function(k){return assets[k];});
  var urls={},done=0,failed=null,t0=Date.now();
  // Most photos are already uploaded (they start when chosen); wait for the rest, 3 at a time.
  var left=queued.filter(function(q){return !uploaded[q.path];}).length;
  if(left)status('Uploading product photos '+(queued.length-left)+'/'+queued.length+' to Cloudflare R2… keep this page open.');
  await Promise.all(queued.map(function(item){
   return ensureUpload(item).then(function(up){
    if(!up||!up.ok||!up.url){failed=failed||Error((up&&(up.message||up.error))||'Cloudflare R2 photo upload failed.');return;}
    urls[item.path]=up.url;done++;
    if(left)status('Uploading product photos '+done+'/'+queued.length+' to Cloudflare R2… keep this page open.');
   });
  }));
  if(Object.keys(urls).length){Object.keys(urls).forEach(function(k){uploaded[k]=urls[k];});rememberUploaded();}
  if(failed)throw failed;
  rememberUploaded();
  Object.keys(uploaded).forEach(function(k){if(!urls[k])urls[k]=uploaded[k];});
  var savedFiles=files.map(function(f){var content=f.content;Object.keys(urls).forEach(function(path){content=content.split(path).join(urls[path]);});return {path:f.path,content:content};});
  await assertPhotosExist(savedFiles);
  var data={baseShas:base.shas,files:savedFiles,assets:[]};
  var fingerprint=JSON.stringify(data);if(!request||request.fingerprint!==fingerprint)request={fingerprint:fingerprint,id:crypto.randomUUID()};data.requestId=request.id;
  status('Saving photos and product details… keep this page open.');
  var fast=await fastSave(data);
  if(fast){
   assets={};base={head:fast.sha,shas:fast.shas};keepTexts(savedFiles);request=null;
   var fastJob={sha:fast.sha,shas:fast.shas,productId:target&&target.id||'',category:target&&target.category||'',started:Date.now()};
   if(fast.live){
    setJob(null);clearTimeout(timer);
    status('✅ Saved and live on the website now ('+((Date.now()-t0)/1000).toFixed(1)+' s).');
    document.dispatchEvent(new CustomEvent('ma-product-live',{detail:fastJob}));
   }else{
    setJob(fastJob);
    status('✅ Saved. Instant publish unavailable ('+(fast.liveError||'live')+'). Waiting for Cloudflare deployment.');
    check();
   }
   fast.uploadedUrls=Object.assign({},urls);
   return fast;
  }
  var result=await call('AdminCatalogPublish',{Payload:JSON.stringify(data)});
  if(!result.sha)throw Error('Publish info not found.');
  assets={};base={head:result.sha,shas:result.shas};keepTexts(savedFiles);request=null;setJob({sha:result.sha,shas:result.shas,productId:target&&target.id||'',category:target&&target.category||'',started:Date.now()});
  status('✅ Saved. Updating the website…');
  // GitHub has confirmed the save. Release the Save controls now instead of
  // keeping the editor blocked during the separate validation/D1 request.
  // Do not claim the product is live until the D1 endpoint confirms it.
  var currentJob = job, liveFiles = data.files, livePhotos = [];
  status('✅ Saved to GitHub. Updating the live website…');
  Promise.resolve().then(function(){return pushLive(liveFiles,livePhotos,result.sha);}).then(function(ok){
    if(!job || job.sha !== currentJob.sha)return;
    if(ok){
      setJob(null);clearTimeout(timer);
      status('✅ Saved and live on the website now.');
      document.dispatchEvent(new CustomEvent('ma-product-live',{detail:currentJob}));
    }else{
      status('✅ Saved. Instant publish unavailable ('+lastLiveError+'). Waiting for Cloudflare deployment.');
      check();
    }
  }).catch(function(){
    if(job && job.sha===currentJob.sha){
      status('Saved to GitHub; instant publish failed. Checking deployment…');
      check();
    }
  });
  // The editor still holds the local paths it queued; it swaps them for these URLs so the next save is correct.
  result.uploadedUrls=Object.assign({},urls);
  return result;
 }
 g.MaCatalogPublisher={init:init,publish:publish,latest:latest,adopt:adopt,current:function(){return base&&baseTexts?{state:{head:base.head,shas:base.shas},texts:baseTexts}:null;},baseFiles:function(){return baseTexts;},enqueue:function(rows){rows.forEach(function(a){assets[a.path]=a;if(base)ensureUpload(a);});},pendingPhotos:function(){return Object.keys(assets).length;},check:check,_buildValidation:buildValidation,isReady:function(){return !!base;},gitHash:gitHash};
})(window);
