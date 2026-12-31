const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const catalog=JSON.parse(fs.readFileSync(path.join(root,'catalog-validation.json'),'utf8'));
const source=fs.readFileSync(path.join(root,'apps-script/Operations.gs'),'utf8');
const c={console,Date,JSON,Number,String,Math,Array,Object,Error,isFinite};vm.createContext(c);vm.runInContext(source,c);
c.opsCatalog_=()=>JSON.parse(JSON.stringify(catalog));c.validateCouponCode_=()=>({ok:false});
assert.equal(c.opsAmount_(''),null);assert.equal(c.opsAmount_(0),0);assert.equal(c.opsAmount_('12.50'),12.5);
for(const n of [-1,'garbage',1.001,Infinity])assert.throws(()=>c.opsAmount_(n));
assert.equal(c.opsResult_(c.opsFinance_({})).profit,null);
assert.throws(()=>c.opsFinance_({finalized:true}),/INCOMPLETE/);
const money={goodsCost:600,packagingCost:50,courierCost:100,otherCost:0,customerPaid:100,courierCollected:900,courierRemitted:700,refundPaid:0,finalized:true};
assert.equal(c.opsResult_(c.opsFinance_(money)).profit,250);assert.equal(c.opsResult_(c.opsFinance_(money)).courierDue,100);
assert.equal(c.opsResult_(c.opsFinance_({...money,courierRemitted:900})).courierDue,-100);
// Every catalog product must have at least one accepted variant and authoritative price.
for(const p of catalog.products){let size;
 if(p.kind==='abaya')size='Body '+(p.bodySizes[0]||(p.bodyLabel.match(/\d+/)||[])[0])+' · Length '+p.lengths[0];
 else if(p.kind==='two-piece'&&p.dressLengths&&p.dressLengths.length){size='Body '+(p.bodySizes[0]||(p.bodyLabel.match(/\d+/)||[])[0])+' · Length '+p.dressLengths[0];if(p.sleeveSizes&&p.sleeveSizes.length)size+=' · Sleeve '+p.sleeveSizes[0];if(p.palazzoLengths&&p.palazzoLengths.length)size+=' · Palazzo '+p.palazzoLengths[0];}
 else if(p.kind==='two-piece')size=p.sizes[0];else size=p.sizes[0];
 const it={id:p.id,qty:1,price:1,size,productType:p.prices?Object.keys(p.prices)[0]:''};
 const expected=p.prices?p.prices[it.productType]:p.price;
 assert.equal(c.opsLinePrice_(it,p),expected,p.id);assert.equal(it.price,expected,p.id+' overwrites client price');
}
// A two-piece-page product with a dress length but no palazzo (a single abaya) orders without a palazzo size.
{const solo={...catalog.products.find(p=>p.kind==='two-piece'&&p.dressLengths&&p.dressLengths.length),id:'SOLO-T',palazzoLengths:[],sleeveSizes:[]};
 const b=solo.bodySizes[0]||(solo.bodyLabel.match(/\d+/)||[])[0];const t=solo.prices?Object.keys(solo.prices)[0]:'';
 assert.ok(c.opsLinePrice_({qty:1,size:'Body '+b+' · Length '+solo.dressLengths[0],productType:t},solo)>0);
 assert.throws(()=>c.opsLinePrice_({qty:1,size:'Body '+b+' · Length 999',productType:t},solo),/INVALID_SIZE/);
 const withPl={...solo,id:'PL-T',palazzoLengths:['40']};
 assert.throws(()=>c.opsLinePrice_({qty:1,size:'Body '+b+' · Length '+solo.dressLengths[0],productType:t},withPl),/INVALID_SIZE/);}
const dr4=catalog.products.find(p=>p.id==='DR-4');
// The owner may delete this product; that must not stop the website build.
if(dr4){
let dr4Size='Body '+dr4.bodySizes[0]+' · Length '+dr4.dressLengths[0];
if(dr4.sleeveSizes&&dr4.sleeveSizes.length)dr4Size+=' · Sleeve '+dr4.sleeveSizes[0];
if(dr4.palazzoLengths&&dr4.palazzoLengths.length)dr4Size+=' · Palazzo '+dr4.palazzoLengths[0];
const dr4Line={id:dr4.id,qty:1,price:1,size:dr4Size};
assert.equal(c.opsLinePrice_(dr4Line,dr4),dr4.price,'DR-4 free-size combination must follow the catalog bodySizes/dressLengths model');
}
const ab={id:'TEST-ABAYA',name:'Test Abaya',category:'abaya',kind:'abaya',price:1750,prices:{'Full Set':1750,'Abaya Only':1550},bodySizes:['42'],lengths:['52'],custom:[{length:59,lengthExtra:250,width:49,widthExtra:250},{length:60,lengthExtra:250,width:50,widthExtra:250}]};
assert.equal(c.opsLinePrice_({qty:1,size:'Body 42 · Length 52',productType:'FullSet'},ab),ab.prices['Full Set']);
assert.throws(()=>c.opsLinePrice_({qty:1,size:'52',productType:'Full Set'},ab),/INVALID_SIZE/);
assert.throws(()=>c.opsLinePrice_({qty:1,size:'Body 99 · Length 52',productType:'Full Set'},ab),/INVALID_SIZE/);
assert.throws(()=>c.opsLinePrice_({qty:1.5,size:'Body 42 · Length 52',productType:'Full Set'},ab),/INVALID_QTY/);
const custom={qty:1,size:'Custom (L59.5/W49.5)',productType:'Full Set'};
assert.equal(c.opsLinePrice_(custom,ab),ab.prices['Full Set']+500);
for(const size of ['Custom (L1..2/W45)','Custom (L0/W45)','Custom (Lbad/W45)']) assert.throws(()=>c.opsLinePrice_({qty:1,size,productType:'Full Set'},ab),/INVALID_CUSTOM_SIZE/);
// Owner's own measurements (e.g. Pant Crotch Depth) ride on the size text as " · Name: value".
const abm={...ab,measures:[{name:'Pant Crotch Depth',values:['10','11','12']},{name:'Hip (inch)',values:['40']}]};
assert.equal(c.opsLinePrice_({qty:1,size:'Body 42 · Length 52 · Pant Crotch Depth: 11',productType:'Full Set'},abm),ab.prices['Full Set']);
assert.equal(c.opsLinePrice_({qty:1,size:'Body 42 · Length 52 · Pant Crotch Depth: 12 · Hip (inch): 40',productType:'Full Set'},abm),ab.prices['Full Set']);
assert.equal(c.opsLinePrice_({qty:1,size:'Body 42 · Length 52',productType:'Full Set'},abm),ab.prices['Full Set'],'missing own measurement is allowed');
assert.throws(()=>c.opsLinePrice_({qty:1,size:'Body 42 · Length 52 · Pant Crotch Depth: 99',productType:'Full Set'},abm),/INVALID_SIZE/);
assert.equal(c.opsLinePrice_({qty:1,size:'Custom (L59.5/W49.5) · Pant Crotch Depth: 10',productType:'Full Set'},abm),ab.prices['Full Set']+500);
const simple={id:'TEST-SIMPLE',name:'S',category:'tops-kurti',kind:'simple',price:900,sizes:['M','L'],measures:[{name:'Pant Crotch Depth',values:['10','11']}]};
assert.equal(c.opsLinePrice_({qty:1,size:'M · Pant Crotch Depth: 10'},simple),900,'simple product: exact size still matches after the measurement is taken off');
assert.throws(()=>c.opsVerifiedPricing_([{id:'NO-SUCH-ID',qty:1,size:'38'}],0,''),/UNKNOWN_PRODUCT/);
assert.throws(()=>c.opsVerifiedPricing_([],0,''),/STRUCTURED/);
assert.throws(()=>c.opsVerifiedPricing_([{id:catalog.products[0].id,qty:1,size:'Body '+catalog.products[0].bodySizes[0]+' · Length '+catalog.products[0].lengths[0],productType:Object.keys(catalog.products[0].prices)[0]}],0,'INVALID'),/INVALID_COUPON/);
let ret={kind:'return',stage:'requested',condition:'unknown',productId:'OLD-PRODUCT',originalSize:'52',qty:1,note:'পণ্য ও অর্ডার মিলিয়ে দেখা হয়েছে'};
assert.equal(c.opsReturn_(ret,null).stage,'requested');
assert.throws(()=>c.opsReturn_({...ret,stage:'closed'},null),/TRANSITION/);
assert.throws(()=>c.opsReturn_({...ret,stage:'inspected'}, {...ret,stage:'received'}),/INSPECTION/);
assert.throws(()=>c.opsReturn_({...ret,kind:'exchange',stage:'approved'},ret),/REPLACEMENT/);
let rows=[],locked=0,creates=0;
c.param_=(e,k)=>e.parameter[k]??'';c.verifyAdminSession_=t=>t?{ok:true,isOwner:t==='owner',email:'owner@example.invalid'}:{ok:false,error:'NO_TOKEN'};
c.requireOwnerAdmin_=v=>v.isOwner?null:{ok:false,error:'OWNER_ONLY'};
c.LockService={getScriptLock:()=>({waitLock(){locked++;},releaseLock(){locked--;}})};
c.opsGetOrder_=()=>({status:'Delivered',qty:2});
c.opsLatest_=()=>{const m={};rows.forEach(r=>m[r.id]=JSON.parse(JSON.stringify(r)));return m;};
c.opsAppend_=r=>{assert.equal(locked,1);rows.push(JSON.parse(JSON.stringify(r)));creates++;};
function req(type,payload,token='owner'){return c.opsHandle_(type,{parameter:{Token:token,Payload:JSON.stringify(payload)}});}
assert.equal(req('AdminOperationsList',{},'').error,'NO_TOKEN');
assert.equal(req('AdminOperationsSave',{},'staff').error,'OWNER_ONLY');
let p={kind:'finance',orderId:'EXAMPLE-1',revision:0,data:money};
assert(req('AdminOperationsSave',p).ok);assert.equal(rows.length,1);
assert.equal(req('AdminOperationsSave',p).error,'REVISION_CONFLICT');assert.equal(rows.length,1);
assert(req('AdminOperationsSave',{...p,revision:1,data:{...money,packagingCost:60}}).ok);assert.equal(rows.length,2);assert.equal(rows[0].data.packagingCost,50);
p={kind:'return',id:'return:12345678-abcd',orderId:'EXAMPLE-1',revision:0,data:ret};
assert(req('AdminOperationsSave',p).ok);
assert.equal(req('AdminOperationsSave',p).error,'REVISION_CONFLICT');
assert.equal(req('AdminOperationsSave',{...p,id:'return:87654321-abcd',data:{...ret,qty:2}}).error,'RETURN_QTY_EXCEEDS_ORDER');
assert.equal(locked,0);assert.equal(creates,3);
// The generated validation JSON must match the live site's exact catalog sources.
const crypto=require('node:crypto');let stale=false,cached=null;
const live={CacheService:{getScriptCache:()=>({get:()=>null,put:(key,value,ttl)=>{cached={key,value,ttl};}})},UrlFetchApp:{fetch:()=>({getResponseCode:()=>200,getContentText:()=>JSON.stringify(catalog)}),fetchAll:requests=>requests.map((r,i)=>({getResponseCode:()=>200,getContentText:()=>fs.readFileSync(path.join(root,catalog.sources[i]),'utf8')+(stale&&i===0?' ':'')}))},Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(algorithm,text)=>Array.from(crypto.createHash(algorithm).update(text).digest())}};
vm.createContext(live);vm.runInContext(source,live);
assert.equal(live.opsCatalog_().products.length,catalog.products.length);assert.equal(cached.ttl,60);
stale=true;assert.throws(()=>live.opsCatalog_(),/CATALOG_OUTDATED/);
// A later return invalidates an older finalized financial calculation.
const orderRow=Array(46).fill('');orderRow[8]='EXAMPLE-1';orderRow[9]='Delivered';
c.admGetSheet_=()=>({});c.admReadAll_=()=>[orderRow];
rows.forEach((r,i)=>r.sequence=i);
assert.equal(req('AdminOperationsList',{}).records.find(r=>r.kind==='finance').result.profit,null);
assert(req('AdminOperationsSave',{kind:'finance',orderId:'EXAMPLE-1',revision:2,data:money}).ok);
rows.forEach((r,i)=>r.sequence=i);
assert.equal(req('AdminOperationsList',{}).records.find(r=>r.kind==='finance').result.profit,250);
orderRow[9]='Returned';assert.equal(req('AdminOperationsList',{}).records.find(r=>r.kind==='finance').result.profit,null);
// Reviews expose a boolean badge only after delivered order + phone + Product ID match.
c.normalizePhone_=s=>String(s||'').replace(/\D/g,'');
const reviewRow=Array(46).fill('');reviewRow[2]='01000000000';reviewRow[8]='TEST-ORDER';reviewRow[9]='Delivered';reviewRow[32]=JSON.stringify([{id:'TEST-PRODUCT'}]);
c.admReadAll_=()=>[reviewRow];let reviewRows=[];c.getReviewsSheet_=()=>({getDataRange:()=>({getValues:()=>reviewRows})});
const reviewEvent={parameter:{OrderID:'TEST-ORDER',Phone:'01000000000'}};
assert.equal(c.opsReviewVerification_(reviewEvent,'TEST-PRODUCT').verified,true);
assert.throws(()=>c.opsReviewVerification_({parameter:{OrderID:'TEST-ORDER',Phone:'01000000001'}},'TEST-PRODUCT'),/VERIFICATION_FAILED/);
assert.throws(()=>c.opsReviewVerification_(reviewEvent,'OTHER-PRODUCT'),/VERIFICATION_FAILED/);
reviewRow[9]='Shipped';assert.throws(()=>c.opsReviewVerification_(reviewEvent,'TEST-PRODUCT'),/VERIFICATION_FAILED/);reviewRow[9]='Delivered';
const existingReview=Array(10).fill('');existingReview[1]='TEST-PRODUCT';existingReview[9]='TEST-ORDER';reviewRows=[existingReview];
assert.throws(()=>c.opsReviewVerification_(reviewEvent,'TEST-PRODUCT'),/ALREADY_EXISTS/);
assert.equal(c.opsReviewVerification_({parameter:{}},'TEST-PRODUCT').verified,false);
// Restock messages must match both product and exact normalized size, never an unrelated size.
const waiting=[['TEST-PRODUCT','Test','mail@example.invalid','yes',null,'','38'],['TEST-PRODUCT','Test','other@example.invalid','yes',null,'','40'],['TEST-PRODUCT','Test','01000000000','',null,'','38']];
let emails=[];c.MailApp={sendEmail:msg=>emails.push(msg)};
c.SpreadsheetApp={getActiveSpreadsheet:()=>({getSheetByName:()=>({getLastRow:()=>4,getRange:(row,col,count)=>({getValues:()=>waiting,setValue:value=>{waiting[row-2][col-1]=value;}})})})};
c.opsNotifyVariant_('TEST-PRODUCT','38',1);assert.equal(emails.length,1);assert.equal(waiting[1][5],'');assert.equal(waiting[2][5],'pending-whatsapp');
c.opsNotifyVariant_('TEST-PRODUCT','38',1);assert.equal(emails.length,1,'restock retries do not resend successful emails');
// Product-page cart and stock keys must use the same complete size as the server.
const browserElements={};function browserElement(id){return{id:id||'',innerHTML:'',children:[],querySelectorAll(){return[];},querySelector(){return null;},appendChild(child){this.children.push(child);if(child.id)browserElements[child.id]=child;}};}
const browser={window:{addEventListener(){},location:{protocol:'https:',origin:'https://example.invalid'},SITE_LINKS:{}},document:{readyState:'loading',addEventListener(){},getElementById(id){return browserElements[id]||(browserElements[id]=browserElement(id));},createElement(){return browserElement('');}},console};
vm.createContext(browser);
for(const file of catalog.sources)vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),browser);
const pageSource=fs.readFileSync(path.join(root,'product-page.js'),'utf8').replace('if (document.readyState === "loading") {','window.__opsTest={state:state,selectedVariant:selectedVariant,renderSizeOptions:renderSizeOptions,buildGallery:buildGallery,getProductColorVariants:getProductColorVariants,applyColorVariant:applyColorVariant,selectRelatedProducts:selectRelatedProducts,renderRelated:renderRelated,normalizeCatalogAfterRefresh:normalizeCatalogAfterRefresh,didRefreshedCatalogChange:didRefreshedCatalogChange}; if (document.readyState === "loading") {');
vm.runInContext(pageSource,browser);
const pd=browser.window.__opsTest;
// The owner's panel may give TP-6 a new ID when it is edited, so find it by ID or SKU, or by its variation SKUs.
const twoPieceList=browser.window.CATEGORY_PRODUCTS['premium-two-piece'];
const liveTwoPiece=twoPieceList.find(p=>p.id==='TP-6'||p.sku==='TP-6'||(p.formerIds||[]).includes('TP-6'))||twoPieceList.find(p=>Array.isArray(p.variations)&&p.variations.some(v=>/^TP-6-/.test(String(v&&v.sku||''))));
// Deleted, hidden or left with fewer than two photos by the owner: the same rules are checked on a fixed copy, so the website can still be published.
const twoPieceUsable=liveTwoPiece&&!liveTwoPiece.status&&new Set([liveTwoPiece.image,...(liveTwoPiece.images||[])].filter(Boolean)).size>=2&&(liveTwoPiece.colorVariants||[]).filter(v=>v&&v.image).length>=2;
const titleAbayaTwoPiece=twoPieceUsable?liveTwoPiece:{id:'TP-6',name:'Popcorn Two-Piece Abaya Style Set',category:'premium-two-piece',price:1000,image:'https://images.muslimabaya.com/images/uploads/fixture-a.webp',images:['https://images.muslimabaya.com/images/uploads/fixture-b.webp'],color:'black-pink',colorLabel:'Black, Pink',colorVariants:[{color:'black',colorLabel:'Black',image:'https://images.muslimabaya.com/images/uploads/fixture-a.webp'},{color:'pink',colorLabel:'Pink',image:'https://images.muslimabaya.com/images/uploads/fixture-b.webp'}],bodySizes:['48'],dressLengths:['46'],palazzoLengths:['40']};
assert.equal(browser.window.isAbayaProduct(titleAbayaTwoPiece,'premium-two-piece'),false);
assert.equal(browser.window.isTwoPieceProduct(titleAbayaTwoPiece,'premium-two-piece'),true);
const normalizedTp6=browser.window.maCatalog.normalizeProductEntry(titleAbayaTwoPiece,'premium-two-piece',0);
const tp6Gallery=pd.buildGallery(normalizedTp6,browser.window.CATEGORY_PRODUCTS['premium-two-piece']);
const tp6Colors=pd.getProductColorVariants(normalizedTp6);
// TP-6 is real catalog data the owner edits from the panel (photos and colors come and go), so check the
// rules, not today's counts: the gallery holds the primary photo and every uploaded photo, and every color has a photo.
const tp6Expected=[...new Set([normalizedTp6.image,...(normalizedTp6.images||[])].filter(Boolean))];
assert(tp6Expected.length>=2,'TP-6 still has a primary photo and gallery photos');
for(const img of tp6Expected)assert(tp6Gallery.includes(img),'TP-6 gallery includes '+img);
assert.equal(tp6Gallery[0],normalizedTp6.image,'TP-6 gallery starts with its primary photo');
assert.equal(new Set(tp6Gallery).size,tp6Gallery.length,'TP-6 gallery has no duplicate photos');
const tp6ColorsWithImages=tp6Colors.filter(color=>color.image);
assert(tp6Colors.length>=2,'TP-6 still offers several colors');
// The owner may delete a color's photo. This runs in the website build, so that must never stop a deployment:
// a color keeps exactly the photo saved for it, and no photo is used that is not saved on the product.
for(const row of (normalizedTp6.colorVariants||[]).filter(v=>v&&v.image&&tp6Expected.includes(v.image)))assert(tp6Colors.some(color=>color.color===row.color&&color.image===row.image),row.colorLabel+' keeps its own photo');
for(const color of tp6ColorsWithImages){assert(!color.image.startsWith('blob:'),color.colorLabel+' has a durable image');assert(tp6Gallery.includes(color.image),color.colorLabel+' image is present in the gallery');if(!/^https?:\/\//.test(color.image))assert(fs.existsSync(path.join(root,color.image)),color.colorLabel+' image asset exists');else assert(/^https:\/\/images\.muslimabaya\.com\//.test(color.image),color.colorLabel+' image is on the site image host');pd.state.galleryImages=tp6Gallery.slice();pd.state.activeImage=0;assert.equal(pd.applyColorVariant(color),true);assert.equal(pd.state.selectedColor,color.color);assert.equal(pd.state.galleryImages[pd.state.activeImage],color.image);}
const customColorProduct=browser.window.maCatalog.normalizeProductEntry({id:'CUSTOM-COLOR',name:'Custom color test',image:'/images/uploads/custom-black.webp',images:['/images/uploads/custom-plum.webp'],colorLabel:'Black, Deep Plum',colorVariants:[{color:'black',colorLabel:'Black',image:'/images/uploads/custom-black.webp'},{color:'deep-plum',colorLabel:'Deep Plum',image:'/images/uploads/custom-plum.webp'}]},'test',0);
const customColorRows=pd.getProductColorVariants(customColorProduct);
assert.equal(customColorRows.length,2,'arbitrary future color labels remain separate variants');
pd.state.galleryImages=[customColorProduct.image].concat(Array.from(customColorProduct.images));pd.state.activeImage=0;
assert.equal(pd.applyColorVariant(customColorRows[1]),true,'selecting a custom color switches to its mapped photo');
assert.equal(pd.state.galleryImages[pd.state.activeImage],'/images/uploads/custom-plum.webp');
const staleBlob=browser.window.maCatalog.normalizeProductEntry({id:'TEST-BLOB',name:'Test image',image:'images/main.webp',images:['blob:https://example.invalid/photo','images/gallery.webp'],colorVariants:[{color:'x',colorLabel:'X',image:'blob:https://example.invalid/color'}]},'test',0);
assert.deepEqual(Array.from(staleBlob.images),['/images/gallery.webp']);
assert.equal(staleBlob.colorVariants[0].image,'');
const relatedRows=[normalizedTp6,{id:'RELATED-1',name:'Rose Abaya',image:'images/uploads/rose.webp',price:990},{id:'RELATED-1-DUP',name:'Rose Abaya',image:'images/uploads/rose.webp'},{id:'RELATED-2',name:'Modest Dress',image:'images/uploads/modest.webp'},{id:'IMAGE-VIEW',name:'Image View',image:'images/uploads/view.webp',isImageView:true},{id:'DRAFT',name:'Draft Item',image:'images/uploads/draft.webp',status:'draft'},{id:'TRASH',name:'Trash Item',image:'images/uploads/trash.webp',status:'trash'},{id:null,name:'Missing ID',image:'images/uploads/no-id.webp'},{id:'NO-NAME',name:'',image:'images/uploads/no-name.webp'},{id:'NO-IMAGE',name:'Missing Photo'},{id:'BACK',name:'Rose Abaya - Back',image:'images/uploads/rose-back.webp'}];
assert.deepEqual(Array.from(pd.selectRelatedProducts(relatedRows,normalizedTp6),p=>p.id),['RELATED-1','RELATED-2']);
pd.state.product=normalizedTp6;pd.state.category='premium-two-piece';browser.window.CATALOG_SECTIONS=[];pd.renderRelated(relatedRows);
const relatedHtml=browserElements.pdRelatedRow.innerHTML;
assert(relatedHtml.includes("href='/product/RELATED-1'"));assert(relatedHtml.includes("href='/product/RELATED-2'"));assert(!relatedHtml.includes('product.html?id='));
for(const name of ['Image View','Draft Item','Trash Item','Missing ID','Missing Photo','Rose Abaya - Back'])assert(!relatedHtml.includes(name),'related row excludes '+name);
const originalCatalog=browser.window.CATEGORY_PRODUCTS;
browser.window.CATEGORY_PRODUCTS={test:[{id:'VISIBLE',name:'Visible',image:'images/visible.webp'},{id:'VIEW',name:'Photo only',image:'images/view.webp',isImageView:true},{id:'DRAFT',name:'Draft',image:'images/draft.webp',status:'draft'},{id:'TRASH',name:'Trash',image:'images/trash.webp',status:'trash'}]};
pd.normalizeCatalogAfterRefresh();
assert.deepEqual(Array.from(browser.window.CATEGORY_PRODUCTS.test,p=>p.id),['VISIBLE']);
browser.window.CATEGORY_PRODUCTS=originalCatalog;pd.normalizeCatalogAfterRefresh();
const oldRelatedList=JSON.stringify([{id:'SAME',name:'Unchanged product'}]);
assert.equal(pd.didRefreshedCatalogChange(JSON.stringify({id:'SAME'}),oldRelatedList,{id:'SAME'},[{id:'SAME',name:'Unchanged product'},{id:'NEW',name:'New related'}]),true);
assert.equal(pd.didRefreshedCatalogChange(JSON.stringify({id:'SAME'}),oldRelatedList,{id:'SAME'},[{id:'SAME',name:'Unchanged product'}]),false);
pd.state.category='abaya';pd.state.product={id:'TEST-ABAYA',category:'abaya',bodySizes:['42','44'],lengthSizes:['52']};pd.state.selectedBody='44';pd.state.selectedSize='52';
assert.equal(pd.selectedVariant(),'Body 44 · Length 52');
pd.state.category='premium-two-piece';pd.state.product={id:'TEST-TWO',category:'premium-two-piece',bodySizes:['38'],dressLengths:['40'],sleeveSizes:['21'],palazzoLengths:['38']};pd.state.selectedSize='38';pd.state.selectedDressLength='40';pd.state.selectedSleeveLength='21';pd.state.selectedPalazzoLength='38';
assert.equal(pd.selectedVariant(),'Body 38 · Length 40 · Sleeve 21 · Palazzo 38');
// Fixed copy, used when the owner has deleted this product.
const drFixture={id:'DR-01',name:'Two-Piece Set',category:'premium-two-piece',price:1450,image:'https://images.muslimabaya.com/images/uploads/fixture-a.webp',bodySizes:['52'],dressLengths:['44'],sleeveSizes:['19'],palazzoLengths:['40']};
const drSource=browser.window.CATEGORY_PRODUCTS['premium-two-piece'].find(p=>p.id==='DR-01'||(p.formerIds||[]).includes('DR-01'))||drFixture;
const drNormalized=browser.window.maCatalog.normalizeProductEntry(drSource,'premium-two-piece',0);
assert.deepEqual(Array.from(drNormalized.sleeveSizes),['19']);
pd.state.product=drNormalized;pd.state.category='premium-two-piece';pd.state.selectedSize='52';pd.state.selectedDressLength='44';pd.state.selectedSleeveLength='19';pd.state.selectedPalazzoLength='40';
browser.window.SITE_LINKS={};
pd.renderSizeOptions();
for(const [id,label,value] of [['pdSizeGroup','Body Size','52'],['pdDressOptions','Dress Length (inches)','44'],['pdSleeveOptions','Sleeve Length (inches)','19'],['pdPalazzoOptions','Palazzo Length (inches)','40']]){assert(browserElements[id].innerHTML.includes(label),id+' label');assert(browserElements[id].innerHTML.includes(value),id+' value');}
const drVariant=pd.selectedVariant();
assert.equal(drVariant,'Body 52 · Length 44 · Sleeve 19 · Palazzo 40');
const dr01=catalog.products.find(p=>p.id==='DR-01'||(p.formerIds||[]).includes('DR-01'))||drFixture;
assert.equal(c.opsLinePrice_({qty:1,size:drVariant},dr01),dr01.price);
pd.state.category='tops-kurti';pd.state.product={id:'TEST-KURTI'};pd.state.selectedSize='38';assert.equal(pd.selectedVariant(),'38');
for(const file of ['apps-script/Code.gs','apps-script/AdminOrders.gs','apps-script/Operations.gs','admin-operations.js','product-page.js','custom-size-modal.js','category-renderer.js','reviews-widget.js'])new vm.Script(fs.readFileSync(path.join(root,file),'utf8'),{filename:file});
for(const file of ['admin-operations.html','help.html','product.html'])for(const m of fs.readFileSync(path.join(root,file),'utf8').matchAll(/<script(?:\s([^>]*))?>([\s\S]*?)<\/script\b[^>]*>/gi)){if(/application\/ld\+json/.test(m[1]||'')){JSON.parse(m[2]);}else new vm.Script(m[2]);}
const retiredGuideRedirects=fs.readFileSync(path.join(root,'_redirects'),'utf8');
assert.match(retiredGuideRedirects,/^\/shopping-guide\s+\/help\s+301$/m);
assert.match(retiredGuideRedirects,/^\/shopping-guide\.html\s+\/help\s+301$/m);
assert.equal(fs.existsSync(path.join(root,'shopping-guide.html')),false);
assert.doesNotMatch(fs.readFileSync(path.join(root,'site-header-config.js'),'utf8'),/shopping-guide/);
assert.doesNotMatch(fs.readFileSync(path.join(root,'help.html'),'utf8'),/shopping-guide/);
assert.doesNotMatch(fs.readFileSync(path.join(root,'sitemap.xml'),'utf8'),/shopping-guide/);
for(const file of fs.readdirSync(path.join(root,'product')).filter(f=>f.endsWith('.html')))assert.doesNotMatch(fs.readFileSync(path.join(root,'product',file),'utf8'),/shopping-guide/);
console.log('PASS: '+catalog.products.length+' catalog products, price/type/size/custom validation, incomplete money, profit and settlement, owner auth, append-only revisions, duplicate retries, return lifecycle, quantity limits, syntax and JSON-LD.');

const backend=fs.readFileSync(path.join(root,'apps-script/Code.gs'),'utf8');
const backupFunction=backend.slice(backend.indexOf('function runSafetyBackupNow() {'),backend.indexOf('function runSafetyBackupNowFromMenu()'));
let published=null,released=0,copies=0,badCopy=false;
const sourceTabs=[{getName:()=> 'Online Order',getLastRow:()=>53,getLastColumn:()=>40},{getName:()=> 'StockVariants',getLastRow:()=>4,getLastColumn:()=>10}];
const backupCopy={getId:()=> 'new-backup',getUrl:()=> 'https://docs.google.com/spreadsheets/d/new-backup',getSheetByName:name=>badCopy?null:sourceTabs.find(s=>s.getName()===name)};
const bc={console:{log:()=>{}},Date,JSON,Math,Error,LockService:{getUserLock:()=>({tryLock:()=>true,releaseLock:()=>released++})},SpreadsheetApp:{getActiveSpreadsheet:()=>({getId:()=> 'source',getSheets:()=>sourceTabs,getSheetByName:name=>sourceTabs.find(s=>s.getName()===name)||null,copy:()=>{copies++;return backupCopy;}})},Utilities:{formatDate:()=> '2026-10-16 07-20-00',sleep:()=>{}},PropertiesService:{getScriptProperties:()=>({setProperties:p=>{published=p;}})}};
vm.createContext(bc);vm.runInContext(backupFunction,bc);
assert.equal(bc.runSafetyBackupNow().totalRows,55);assert.equal(copies,1);assert.equal(published.SAFETY_BACKUP_SPREADSHEET_ID,'new-backup');assert.ok(published.OPS_LAST_BACKUP_AT);assert.equal(released,1);
published=null;badCopy=true;assert.throws(()=>bc.runSafetyBackupNow(),/BACKUP_VERIFICATION_FAILED/);assert.equal(published,null);assert.equal(released,2);
console.log('PASS: native backup copy, all-tab verification, last-good pointer preservation and lock release.');
