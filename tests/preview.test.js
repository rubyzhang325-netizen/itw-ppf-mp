// Offline renderer tests: no browser, external SDK, network or live backend writes.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
function loadPreview(search='', extras={}){
 const elements=new Map(),events={}
 const element=()=>({innerHTML:'',textContent:'',scrollTop:0,classList:{toggle(){},add(){}},style:{},appendChild(){}})
 const document={createElement:element,getElementById:id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id)},querySelector:s=>s==='.status'?element():null,querySelectorAll:()=>[],addEventListener:(name,fn)=>{(events[name]||=[]).push(fn)},documentElement:element()}
 const context=vm.createContext({document,console,URLSearchParams,location:{search},setInterval(){},setTimeout(){},clearTimeout(){},matchMedia:()=>({matches:false}),...extras});context.window=context
 const html=fs.readFileSync(require('node:path').join(__dirname,'../preview.html'),'utf8')
 const scripts=[...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(([,attrs,body])=>{
  const local=attrs?.match(/src="(utils\/(?:detail-path|attachment-names|home-backgrounds|display-content|knowledge|catalog)\.js)(?:\?[^"]*)?"/)
  return local ? fs.readFileSync(require('node:path').join(__dirname,'..',local[1]),'utf8') : body
 })
 for(let code of scripts){code=code.replace('  syncCatalog();\n})();','  window.testAPI={PAGES,S,APPS,PRODUCTS,INDUSTRIES,go,frame,marketSingleHtml,marketMultiHtml,saveDraft,restoreDraft,syncCatalog,syncDisplay,syncHomeModules,syncIndustriesFromCloudBase,syncProductsFromCloudBase};\n})();');vm.runInContext(code,context)}
 return {context,api:context.testAPI,elements,events}
}
test('all preview page render functions execute across four roles',()=>{
 const {api}=loadPreview();const failures=[]
 for(const role of ['guest','member','certified','staff']){api.S.user={role};for(const [name,P]of Object.entries(api.PAGES)){try{const f=api.frame(name,{});const html=P.render.call(P,f.ps,f.q);assert.equal(typeof html,'string')}catch(e){failures.push(role+'/'+name+': '+e.message)}}}
 assert.deepEqual(failures,[])
})
test('all consultation tabs render two selectors and preserve original application field',()=>{
 const {api}=loadPreview();const P=api.PAGES.inquiry
 for(let tab=0;tab<3;tab++){const html=P.render({tab,prov:'',city:'',marketId:'traffic',segmentId:'traffic:1'},{});assert.match(html,/name="marketId"/);assert.match(html,/name="segmentId"/);assert.match(html,/value="traffic:1" selected/);if(tab!==1)assert.match(html,/name="app"/)}
 assert.match(api.marketMultiHtml(['traffic:0','fluid:0']),/交通／乘用车/)
 assert.match(api.marketMultiHtml(['traffic:0','fluid:0']),/流体／轨道交通/)
})
test('preview displays all associated videos and no duplicate product consultation card',()=>{
 const {api}=loadPreview();api.S.user={role:'certified'}
 const a=api.APPS[0];a.resources=[{kind:'video',resourceFileUrl:['https://test/a.mp4','https://test/b.mp4']},{kind:'video',resourceFileUrl:['https://test/c.mp4']}]
 const html=api.PAGES['app-detail'].render({}, {id:a.id});assert.equal((html.match(/<video /g)||[]).length,3)
 const p=api.PAGES['product-detail'].render({}, {id:api.PRODUCTS[0].id});assert(!p.includes('data-go="inquiry"'));assert(!p.includes('<video'))
 api.S.user={role:'guest'};assert(!api.PAGES['app-detail'].render({}, {id:a.id}).includes('<video'))
})
test('draft restore retains checkboxes, inputs and changed market',()=>{
 const {api,context}=loadPreview();let els=[{name:'name',value:'张三',type:'text'},{name:'agree',checked:true,type:'checkbox'},{name:'marketId',value:'traffic',type:'select-one'}];const form={id:'inqform',elements:els};context.document.querySelector=()=>form
 const f={ps:{}};api.saveDraft(f);els[0].value='';els[1].checked=false;els[2].value='fluid';api.restoreDraft(f)
 assert.equal(els[0].value,'张三');assert.equal(els[1].checked,true);assert.equal(els[2].value,'fluid')
})
test('search rendering covers industry aliases and body text without runtime errors',()=>{
 const {api}=loadPreview();api.S.user={role:'member'};const html=api.PAGES.search.results({kw:'新能源汽车动力电池'});assert.match(html,/产品/);assert(!html.includes('没有找到'))
})
test('cloud resource loading reads every page and keeps all video URLs',async()=>{
 const {api,context}=loadPreview();const calls=[]
 const industry={_id:'industry1',code:'transportation',name:'交通'}
 const category={_id:'cat1',industry:'industry1',code:'traffic-passenger',name:'乘用车'}
 const application={_id:'app1',code:'live-app',applicationCategory:'cat1',name:'云应用',videoFile:['https://test/main1.mp4','https://test/main2.mp4']}
 const resources=Array.from({length:101},(_,i)=>({_id:'resource'+i,application:'app1',title:'视频'+i,resourceKind:'video',resourceFile:['https://test/'+i+'a.mp4','https://test/'+i+'b.mp4']}))
 const model=(name,rows)=>({list:async({pageNumber,pageSize})=>{calls.push([name,pageNumber]);return {data:{records:rows.slice((pageNumber-1)*pageSize,pageNumber*pageSize)}}}})
 context.cloudbase={init:()=>({models:{industries:model('industries',[industry]),application_categories:model('categories',[category]),applications:model('applications',[application]),application_videos:model('resources',resources)}})}
 await api.syncIndustriesFromCloudBase()
 assert(calls.some(([name,page])=>name==='resources'&&page===2))
 assert.equal(api.APPS.length,1);assert.equal(api.APPS[0].resources.length,101)
 api.S.user={role:'certified'};const html=api.PAGES['app-detail'].render({},{id:'live-app'})
 assert.equal((html.match(/<video /g)||[]).length,204)
})
test('old inline consultation position now renders additional video area including empty state',()=>{
 const {api}=loadPreview();api.S.user={role:'member'};const p=api.PRODUCTS[0]
 const empty=api.PAGES['product-detail'].render({},{id:p.id});assert.match(empty,/更多视频资料/);assert.match(empty,/暂无更多视频资料/);assert(!empty.includes('data-go="inquiry"'))
 p.additionalVideos=[{title:'施工演示',src:'https://test/a.mp4'},{title:'维护说明',src:'https://test/b.mp4'}]
 const html=api.PAGES['product-detail'].render({},{id:p.id});assert.equal((html.match(/<video /g)||[]).length,2);assert.match(html,/施工演示/);assertNativePlayer(html);assert(!html.includes('暂无更多视频资料'))
})
test('guest application list and detail use inline teaser without full-screen mask or restricted data',()=>{
 const {api,elements}=loadPreview();api.S.user={role:'guest'};const a=api.APPS[0]
 a.publicSummary='公开预览摘要';a.desc='受限完整正文';a.resources=[{kind:'video',resourceFileUrl:'https://test/private.mp4'},{kind:'article',title:'内部推文',externalUrl:'https://test/private-article'}]
 api.go('apps');assert.match(elements.get('overlay').innerHTML,/library-mask/);assert(!elements.get('body').innerHTML.includes('class="blurred"'));assert.match(elements.get('body').innerHTML,/查看概览/)
 api.go('app-detail',{id:a.id});const html=elements.get('body').innerHTML
 assert.match(html,/公开预览摘要/);assert.match(html,/注册会员/);assert.match(html,/class="preview-fade"><p>公开预览摘要/);assert(!html.includes('<i></i>')); assert(!html.includes('受限完整正文'));assert(!html.includes('https://test/private'));assert(!elements.get('overlay').innerHTML.includes('class="mask"'));assert(!elements.get('overlay').innerHTML.includes('class="abar"'))
})
test('member teaser distinguishes certification and pending status; certified role still gets full detail',()=>{
 const {api}=loadPreview();const a=api.APPS[0];a.desc='完整方案正文'
 api.S.user={role:'member'};assert.match(api.PAGES['app-detail'].render({},{id:a.id}),/申请身份认证/)
 api.S.user.certStatus='pending';assert.match(api.PAGES['app-detail'].render({},{id:a.id}),/查看认证状态/)
 api.S.user={role:'certified'};const full=api.PAGES['app-detail'].render({},{id:a.id});assert.match(full,/完整方案正文/);assert(!full.includes('class="preview-gate"'))
})

test('both library entry gates reveal sharp content and retain registration action',()=>{
 const {api,elements}=loadPreview();
 for(const page of ['apps','products']){
 api.S.user={role:'guest'};api.go(page);
 assert.match(elements.get('body').innerHTML,/class="library-peek"/);
 assert.match(elements.get('overlay').innerHTML,/library-mask/);
 assert.match(elements.get('overlay').innerHTML,/data-act="lockgo"/);
 assert(!elements.get('body').innerHTML.includes('class="blurred"'));
 api.S.user={role:'member'};api.go(page);
 assert(!elements.get('overlay').innerHTML.includes('library-mask'));
 }
})

test('home product and application modules reach centered preview gate',async()=>{
 const {api,events,elements}=loadPreview();api.S.user={role:'guest'}
 for(const k of ['apps','products']){api.go('index');const target={dataset:{act:'module',k}};await events.click[0]({target:{closest:()=>target}});assert.equal(api.S.stack.at(-1).page,k);assert.match(elements.get('overlay').innerHTML,/library-mask/);assert.equal(api.S.lock,null)}
})
test('web application resources exclude hidden and staff-only articles and files',()=>{
 const {api}=loadPreview();api.S.user={role:'certified'};const a=api.APPS[0]
 a.articles=['旧推文'];a.resources=[{kind:'article',title:'隐藏推文',visible:false,externalUrl:'https://test/hidden'},{kind:'document',title:'隐藏文档',visible:false,resourceFileUrl:'https://test/hidden.pdf'},{kind:'article',title:'员工推文',access:'staff',externalUrl:'https://test/staff'},{kind:'article',title:'有效推文',externalUrl:'https://test/public'}]
 const html=api.PAGES['app-detail'].render({},{id:a.id});assert.match(html,/有效推文/);for(const value of ['隐藏推文','隐藏文档','员工推文','旧推文','https://test/hidden','https://test/staff'])assert(!html.includes(value))
})

test('application attachments resolve, render, and reflect removals on refresh', async () => {
 const {api, context}=loadPreview();
 const app={
  _id:'app1',code:'live-app',name:'应用附件验收',applicationCategory:'cat1',
  attachmentImages:['cloud://test/image1.jpg',{fileID:'cloud://test/image2.jpg'}],
  attachmentVideos:[{value:['cloud://test/video1.mp4','cloud://test/video2.mp4']},'cloud://test/inaccessible.mp4'],
  attachmentFiles:['cloud://test/file1.pdf','cloud://test/file2.xlsx']
 };
 const model=records=>({list:async()=>({data:{records}})});
 context.cloudbase={init:()=>({
  models:{
   industries:model([{_id:'i1',code:'transportation',name:'交通'}]),
   application_categories:model([{_id:'cat1',code:'traffic-passenger',industry:'i1',name:'乘用车'}]),
   applications:model([app]),
   application_articles:model([]), application_videos:model([]),
   application_documents:model([]), application_ach:model([])
  },
  callFunction:async()=>({result:{ok:true,modules:[]}}),
  getTempFileURL:async({fileList})=>({fileList:fileList
   .filter(fileId=>!fileId.endsWith('inaccessible.mp4'))
   .map(fileID=>({fileID,tempFileURL:fileID.replace('cloud://test/','https://example.test/')}))})
 })};
 assert.equal(await api.syncIndustriesFromCloudBase(),true);
 api.S.user={role:'certified'};
 const render=()=>api.PAGES['app-detail'].render({},{id:'live-app'});
 assert.match(render(),/应用图片（2）/);
 assert.match(render(),/应用视频（3）/);
 assert.match(render(),/应用文件（2）/);
 assert.match(render(),/video2\.mp4/);
 assert.match(render(),/file2\.xlsx/);
 assert.match(render(),/视频 3暂无法访问/);
 api.S.user={role:'guest'};
 assert.doesNotMatch(render(),/image1\.jpg|video1\.mp4|file1\.pdf/);
 api.S.user={role:'certified'};
 app.attachmentFiles.shift();
 assert.equal(await api.syncIndustriesFromCloudBase(),true);
 assert.match(render(),/应用文件（1）/);
 assert.doesNotMatch(render(),/file1\.pdf/);
});

test('CloudBase links resolve by record ID and refresh when the target is removed', async () => {
 const {api,context}=loadPreview();
 const app={_id:'app1',code:'wearables',name:'智能穿戴设备密封与防护解决方案',
  applicationCategory:'cat1',targetProduct:{_id:'product1'},
  relatedProductCodes:' MA422-code\n MA422-code，unknown-code '};
 const smart={...app,_id:'app2',code:'smart-wearable',targetProduct:{_id:'product2'},relatedProductCodes:''};
 const laptop={...app,_id:'app3',code:'laptop',targetProduct:undefined,relatedProductCodes:'MA422-code'};
 const product={_id:'product1',code:'epoxy-code',name:'5-minute epoxy',brand:'Devcon',
  accessScope:'registered'};
 const ma422={...product,_id:'product2',code:'MA422-code',name:'MA422'};
 const model=records=>({list:async()=>({data:{records}})});
 context.cloudbase={init:()=>({
  models:{
   industries:model([{_id:'i1',code:'transportation',name:'交通'}]),
   application_categories:model([{_id:'cat1',industry:'i1',name:'乘用车'}]),
   applications:model([app,smart,laptop]), product:model([product,ma422]),
   application_articles:model([]),application_videos:model([]),
   application_documents:model([]),application_ach:model([])
  },
  callFunction:async()=>({result:{ok:true,modules:[]}})
 })};
 api.S.user={role:'certified'};
 await Promise.all([api.syncIndustriesFromCloudBase(),api.syncProductsFromCloudBase()]);
 const renderApp=()=>api.PAGES['app-detail'].render({},{id:'wearables'});
 assert.match(renderApp(),/data-go="product-detail" data-q="\{&quot;id&quot;:&quot;epoxy-code&quot;\}">5-minute epoxy/);
 assert.equal((renderApp().match(/>MA422<\/button>/g)||[]).length,1);
 const renderMa422=()=>api.PAGES['product-detail'].render({},{id:'MA422-code'});
 for(const id of ['wearables','smart-wearable','laptop']){
  assert.ok(renderMa422().includes(`&quot;id&quot;:&quot;${id}&quot;`));
 }
 const renderProduct=()=>api.PAGES['product-detail'].render({},{id:'epoxy-code'});
 assert.match(renderProduct(),/data-go="app-detail" data-q="\{&quot;id&quot;:&quot;wearables&quot;\}"/);
 api.S.user={role:'guest'};
 assert.doesNotMatch(renderApp(),/5-minute epoxy/);
 assert.doesNotMatch(renderProduct(),/data-go="app-detail"/);
 api.S.user={role:'certified'};
 product.targetApplication={_id:'app1'};
 await api.syncProductsFromCloudBase();
 assert.equal((renderProduct().match(/data-go="app-detail"/g)||[]).length,1);
 delete product.targetApplication;
 await api.syncProductsFromCloudBase();
 delete app.targetProduct;
 delete app.relatedProductCodes;
 await api.syncIndustriesFromCloudBase();
 assert.doesNotMatch(renderApp(),/5-minute epoxy/);
 assert.doesNotMatch(renderProduct(),/data-go="app-detail"/);
 assert.doesNotMatch(renderMa422(),/&quot;id&quot;:&quot;wearables&quot;/);
});

test('demo search: HA1460 opens 电子油泵, secondary codes and reverse links also match once',async()=>{
 const {api,context,elements,events}=loadPreview('?demo=1&role=certified&q=1460')
 const app={_id:'pump-id',code:'pump',name:'电子油泵',applicationCategory:'cat',
  targetProduct:{_id:'main'},relatedProductCodes:'ITW-P-0004; ITW-P-0001；ITW-P-0005'}
 const products=[
  {_id:'main',name:'HA1460',code:'ITW-P-0014'},
  {_id:'side',name:'5-Minute Epoxy',code:'ITW-P-0001'},
  {_id:'rev',name:'BY-20',code:'ITW-P-0020',targetApplication:{_id:'pump-id'}},
  {_id:'hidden',name:'Hidden-22',code:'ITW-P-0004',visible:false},
  {_id:'other',name:'Other',code:'ITW-P-0055',description:'1460'}
 ]
 const apps=[app,{...app,_id:'x',code:'x',name:'未关联应用',targetProduct:'other',relatedProductCodes:''},
   {...app,_id:'y',code:'y',name:'隐藏的应用',visible:false}]
 const list=records=>({list:async()=>({data:{records}})})
 context.cloudbase={init:()=>({models:{
  industries:list([{_id:'road',code:'transportation',name:'交通'}]),
  application_categories:list([{_id:'cat',industry:'road',name:'汽车电子'}]),
  applications:list(apps),product:list(products),application_articles:list([]),
  application_videos:list([]),application_documents:list([]),application_ach:list([])
 },callFunction:async()=>({result:{ok:true,modules:[]}})})}
 assert.equal(api.S.stack.at(-1).ps.kw,'1460')
 assert.equal(await api.syncCatalog(),true)
 const search=kw=>api.PAGES.search.results({kw})
 assert.match(elements.get('sresult').innerHTML,/HA1460.*应用方案.*电子油泵/)
 for(const kw of ['1460','ha1460','5-Minute','itw-p-0001','by-20','电子油泵']){
  const html=search(kw)
  assert.equal((html.match(/data-page="app-detail" data-id="pump"/g)||[]).length,1,kw)
  assert.doesNotMatch(html,/未关联应用|隐藏的应用/)
 }
 assert.doesNotMatch(search('Hidden-22'),/电子油泵/)
 app.relatedProductCodes+='，ITW-P-0014'
 products[0].targetApplication='pump-id'
 await api.syncCatalog()
 assert.equal(search('1460').split('电子油泵').length,2)
 const target={dataset:{act:'search-result',page:'app-detail',id:'pump',access:'certified'}}
 await events.click[0]({target:{closest:()=>target}})
 assert.match(elements.get('body').innerHTML,/电子油泵[\s\S]*相关产品[\s\S]*HA1460/)
 apps.length=0
 await api.syncCatalog()
 assert.doesNotMatch(search('1460'),/电子油泵/)
})

test('sample is opt-in and clearly labelled, only offered on a failed demo sync',async()=>{
 const {api,elements}=loadPreview('?demo=1&role=certified&check=links&q=1460')
 await api.syncCatalog()
 assert.match(elements.get('sresult').innerHTML,/用样例测试搜索/)
 assert.doesNotMatch(elements.get('sresult').innerHTML,/电子油泵/)
 const sample=loadPreview('?demo=1&role=certified&check=links&sample=1&q=1460')
 assert.match(sample.elements.get('body').innerHTML,/非实时数据[\s\S]*HA1460[\s\S]*电子油泵/)
 assert.match(sample.api.PAGES.search.results({kw:'epoxy'}),/电子油泵/)
 assert.doesNotMatch(sample.api.PAGES.search.results({kw:'不相关型号'}),/电子油泵/)
 sample.api.go('app-detail',{id:'pump'})
 assert.match(sample.elements.get('body').innerHTML,/非实时数据[\s\S]*相关产品[\s\S]*HA1460/)
})

test('primary product leads only its application, with stable ordering and access checks',()=>{
 const {api,elements}=loadPreview('?demo=1&role=certified&check=links&app=电子油泵&sample=1')
 const app=api.APPS[0]
 const names=html=>[...html.matchAll(/data-go="product-detail"[^>]*>([^<]+)<\/button>/g)].map(m=>m[1])
 const render=()=>names(api.PAGES['app-detail'].render({},{id:app.id}))
 const before=Array.from(api.PRODUCTS,p=>p.name)
 assert.equal(api.S.stack.at(-1).page,'app-detail')
 assert.deepEqual(names(elements.get('body').innerHTML),['HA1460','5-Minute Epoxy','Tru-Bond UH7000','AO420'])
 app.relatedProductCodes.push('ha','ha')
 assert.deepEqual(render(),['HA1460',...before.slice(0,3)])
 app.targetProduct='ao'
 assert.deepEqual(render(),['AO420','5-Minute Epoxy','Tru-Bond UH7000','HA1460'])
 api.PRODUCTS[2].access='staff'
 assert.deepEqual(render(),['5-Minute Epoxy','Tru-Bond UH7000','HA1460'])
 api.PRODUCTS[2].access='registered'
 app.targetProduct=null
 assert.deepEqual(render(),before)
 assert.deepEqual(Array.from(api.PRODUCTS,p=>p.name),before)
})

test('a direct demo opens only the matching CloudBase application after both queries succeed',async()=>{
 const {api,context,elements}=loadPreview('?demo=1&role=certified&check=links&app=电子油泵')
 const list=records=>({list:async()=>({data:{records}})})
 const pump={_id:'app',code:'pump',name:'电子油泵',applicationCategory:'cat',targetProduct:{_id:'main'},relatedProductCodes:'A;B;C'}
 const products=['A','B','C'].map(code=>({_id:'id-'+code,name:'Product-'+code,code,sort:1}))
 products.push({_id:'main',name:'HA1460',code:'M',sort:999})
 context.cloudbase={init:()=>({models:{
  industries:list([{_id:'road',code:'transportation',name:'交通'}]),
  application_categories:list([{_id:'cat',industry:'road',name:'汽车电子'}]),
  applications:list([{...pump,_id:'wrong',name:'其他应用',code:'other'},pump]),product:list(products),
  application_articles:list([]),application_videos:list([]),application_documents:list([]),application_ach:list([])
 },callFunction:async()=>({result:{ok:true,modules:[]}})})}
 await api.syncCatalog()
 assert.equal(api.S.stack.at(-1).q.id,'pump')
 assert.match(elements.get('body').innerHTML,/相关产品[\s\S]*HA1460[\s\S]*Product-A[\s\S]*Product-B[\s\S]*Product-C/)
 pump.targetProduct={_id:'id-C'}
 await api.syncCatalog()
 assert.match(elements.get('body').innerHTML,/相关产品[\s\S]*Product-C[\s\S]*Product-A[\s\S]*Product-B/)
 assert.doesNotMatch(elements.get('body').innerHTML,/HA1460/)
})

test('apps entry selects the first category, retains detail context and resets on fresh entry',async()=>{
 const {api,elements,events}=loadPreview('?demo=1&role=certified&tab=apps')
 const html=()=>elements.get('body').innerHTML
 const click=dataset=>events.click[0]({target:{closest:()=>({dataset})}})
 assert.match(html(),/交通 · 汽车电子/)
 assert.equal(api.INDUSTRIES[0].subs[0].name,'乘用车')
 await click({act:'ind',i:'1'})
 await click({act:'sub',i:'1'})
 assert.match(html(),/电子 · 智能穿戴/)
 api.go('app-detail',{id:api.APPS[0].id})
 await click({act:'back'})
 assert.match(html(),/电子 · 智能穿戴/)
 await click({tab:'index'})
 await click({act:'module',k:'apps'})
 assert.match(html(),/交通 · 汽车电子/)
 await click({act:'ind',i:'1'})
 await click({tab:'apps'})
 assert.match(html(),/交通 · 汽车电子/)
 api.go('apps',{ind:1})
 assert.match(html(),/电子 · 笔记本电脑/)
})

test('apps navigation follows both cloud sort fields and visibility without moving a manual choice',async()=>{
 const {api,context,elements,events}=loadPreview('?demo=1&role=certified&tab=apps')
 const model=records=>({list:async()=>({data:{records}})})
 const industries=[{_id:'r',code:'transportation',name:'交通',sort:20},{_id:'e',code:'electronics',name:'电子',sort:10},{_id:'h',code:'marine',name:'隐藏行业',sort:1,visible:false}]
 const categories=[
  {_id:'w',industry:'e',name:'智能穿戴',sort:20},
  {_id:'s',industry:{_id:'e'},name:'智能手机',sort:10},
  {_id:'n',industry:'e',name:'隐藏分类',sort:1,visible:false},
  {_id:'p',industry:'r',name:'乘用车',sort:30},
  {_id:'a',industry:'r',name:'汽车电子',sort:10}]
 context.cloudbase={init:()=>({models:{
  industries:model(industries),application_categories:model(categories),
  applications:model([{_id:'x',name:'手机应用',code:'phone',applicationCategory:'s'}]),
  application_articles:model([]),application_videos:model([]),application_documents:model([]),application_ach:model([])
 }})}
 const html=()=>elements.get('body').innerHTML
 assert.equal(await api.syncIndustriesFromCloudBase(),true)
 assert.match(html(),/电子 · 智能手机/)
 assert.match(html(),/手机应用/)
 assert.doesNotMatch(html(),/隐藏行业|隐藏分类/)
 api.go('apps',{ind:0})
 assert.match(html(),/交通 · 汽车电子/)
 api.go('apps')
 industries[0].sort=1
 categories[0].sort=5
 const pending=api.syncIndustriesFromCloudBase()
 await events.click[0]({target:{closest:()=>({dataset:{act:'sub',i:'1'}})}})
 await pending
 assert.match(html(),/电子 · 智能穿戴/)
 api.go('apps')
 assert.match(html(),/交通 · 汽车电子/)
 categories.length=0
 await api.syncIndustriesFromCloudBase()
 assert.match(html(),/暂无可显示的分类/)
 industries.length=0
 await api.syncIndustriesFromCloudBase()
 assert.match(html(),/暂无可显示的行业/)
})

function assertNativePlayer(html) {
 const players=html.match(/<video\b[^>]*>/g)||[]
 assert.ok(players.length)
 for(const player of players){
  assert.match(player,/\bcontrols\b/)
  assert.match(player,/\bplaysinline\b/)
  assert.doesNotMatch(player,/\s(?:muted|autoplay)(?:[\s=>])/)
 }
 assert.doesNotMatch(html,/sound-controls|video-sound|<button[^>]*>(?:有声播放|打开声音|静音|原片无音轨)<\/button>/)
}

test('video playback uses native sound controls and still pauses the previous clip',()=>{
 const {api,events,elements,context}=loadPreview('?demo=1&role=certified&check=audio')
 assert.equal(api.S.stack.at(-1).page,'audio-check')
 const html=elements.get('body').innerHTML
 assert.match(html,/demo\/audio-check\.mp4/)
 assertNativePlayer(html)
 const video={tagName:'VIDEO',matches:s=>s==='.app-video.video-fit',muted:true,volume:0.3,paused:false}
 const other={paused:false,pause(){this.paused=true}}
 context.document.querySelectorAll=()=>[video,other]
 events.playing[0]({target:video})
 assert.equal(other.paused,true)
 assert.equal(video.muted,true)
 assert.equal(video.volume,0.3)
 video.muted=false
 events.playing[0]({target:video})
 assert.equal(video.muted,false)
})

test('audio demo uses the live pump attachment, handles failure and respects access',async()=>{
 const {api,context,elements}=loadPreview('?demo=1&role=certified&check=audio')
 const model=records=>({list:async()=>({data:{records}})})
 const app={_id:'a',name:'电子油泵',code:'pump',applicationCategory:'cat',attachmentVideos:['cloud://test/real.mp4']}
 const models={industries:model([{_id:'road',code:'transportation',name:'交通'}]),
  application_categories:model([{_id:'cat',industry:'road',name:'汽车电子'}]),
  applications:model([app]),product:model([]),application_articles:model([]),application_videos:model([]),
  application_documents:model([]),application_ach:model([])}
 context.cloudbase={init:()=>({models,callFunction:async()=>({result:{ok:true,modules:[]}}),
  getTempFileURL:async({fileList})=>({fileList:fileList.map(fileID=>({fileID,tempFileURL:'https://test/real.mp4'}))})})}
 assert.equal(await api.syncCatalog(),true)
 const html=()=>elements.get('audio-cloud').innerHTML
 assert.match(html(),/real\.mp4/)
 assertNativePlayer(html())
 const normal=api.PAGES['app-detail'].render({},{id:'pump'})
 assertNativePlayer(normal)
 assert.doesNotMatch(normal,/audio-check\.mp4/)
 api.S.user={role:'guest'}
 await api.syncCatalog()
 assert.doesNotMatch(html(),/real\.mp4/)
 api.S.user={role:'certified'}
 models.applications={list:async()=>({error:new Error('offline')})}
 assert.equal(await api.syncCatalog(),false)
 assert.match(html(),/云端原片未加载/)
 assert.doesNotMatch(html(),/real\.mp4/)
 assert.match(elements.get('body').innerHTML,/audio-check\.mp4/)
})

test('image and document taps stay inside the app, including JPG document attachments',async()=>{
 const {api,context,events}=loadPreview('?demo=1&role=certified')
 const app=api.APPS[0]
 app.mainImageUrl='https://test/cover.jpg'
 app.attachmentImages=[{index:1,url:'https://test/thumb.webp'}]
 app.attachmentFiles=[{index:1,url:'https://test/data.pdf?sign=x'},{index:2,url:'https://test/part.JPG?sign=y'}]
 app.resources=[{kind:'document',access:'certified',title:'手册',resourceFileUrl:'https://test/doc.pdf'}]
 const render=()=>api.PAGES['app-detail'].render({},{id:app.id})
 const html=render()
 assert.equal((html.match(/data-act="preview"/g)||[]).length,5)
 assert.doesNotMatch(html,/data-act="resource" data-url="https:\/\/test\//)
 let selected
 context.open=()=>assert.fail('must not navigate to attachment')
 context.ITWAttachment={open:el=>{selected=el.dataset.url}}
 await events.click[0]({target:{closest:()=>({dataset:{act:'preview',url:app.attachmentFiles[0].url}})}})
 assert.equal(selected,app.attachmentFiles[0].url)
 api.S.user={role:'guest'}
 assert.doesNotMatch(render(),/data-act="preview"|thumb.webp|part.JPG|data.pdf|doc.pdf/)
})

test('attachment demo uses live wearable files, labels fallback and does not expose attachments to guests',async()=>{
 const {api,elements,context}=loadPreview('?demo=1&role=certified&check=preview')
 assert.equal(api.S.stack.at(-1).page,'attachment-check')
 const list=records=>({list:async()=>({data:{records}})})
 const app={_id:'w',code:'wearable',name:'智能穿戴设备密封与防护解决方案(test)',applicationCategory:'cat',attachmentImages:['https://test/phone.png'],attachmentFiles:['https://test/guide.pdf']}
 const models={industries:list([{_id:'e',code:'electronics',name:'电子'}]),application_categories:list([{_id:'cat',industry:'e',name:'智能手机'}]),
  applications:list([app]),product:list([]),application_articles:list([]),application_videos:list([]),application_documents:list([]),application_ach:list([])}
 context.cloudbase={init:()=>({models,callFunction:async()=>({result:{ok:true,modules:[]}})})}
 assert.equal(await api.syncCatalog(),true)
 const html=()=>elements.get('attachment-demo').innerHTML
 assert.match(html(),/phone.png/)
 assert.match(html(),/guide.pdf/)
 assert.doesNotMatch(html(),/本地示例/)
 models.applications={list:async()=>({error:new Error('offline')})}
 assert.equal(await api.syncCatalog(),false)
 assert.match(html(),/本地示例/)
 assert.match(html(),/attachment-check\.pdf/)
 assert.doesNotMatch(html(),/guide.pdf/)
 api.S.user={role:'guest'}
 assert.doesNotMatch(api.PAGES['attachment-check'].render(),/data-act="preview"/)
})

test('detail path jumps to exact application category, industry default, library or home',async()=>{
 const {api,events,elements}=loadPreview('?demo=1&role=certified&check=back')
 const html=()=>elements.get('body').innerHTML
 const tap=i=>events.click[0]({target:{closest:()=>({dataset:{act:'parent',i:String(i)}})}})
 await api.syncCatalog()
 assert.match(html(),/本地导航示例/)
 const {page,q}=api.S.stack.at(-1)
 assert.equal(page,'app-detail')
 assert.match(elements.get('nav').innerHTML,/返回到/)
 await tap(3)
 assert.match(html(),/电子 · 智能手机/)
 api.go(page,q)
 await tap(2)
 assert.match(html(),/电子 · 笔记本电脑\/台式机/)
 api.go(page,q)
 await tap(1)
 assert.match(html(),/交通 · 汽车电子/)
 api.go(page,q)
 await tap(0)
 assert.deepEqual(Array.from(api.S.stack,f=>f.page),['index'])
})

test('cloud category path follows record after reordering and history returns to original search',async()=>{
 const {api,events,context,elements}=loadPreview('?demo=1&role=certified&check=back')
 const model=records=>({list:async()=>({data:{records}})})
 context.cloudbase={init:()=>({models:{
  industries:model([{_id:'e',code:'electronics',name:'电子'}]),
  application_categories:model([{_id:'w',industry:'e',name:'智能穿戴',sort:10},{_id:'s',industry:'e',name:'智能手机',sort:20}]),
  applications:model([{_id:'x',name:'智能穿戴方案',code:'wearable_sealing_protection',applicationCategory:'s'}]),
  product:model([{_id:'p',name:'MA422',brand:'Plexus',series:'结构胶'}]),
  application_articles:model([]),application_videos:model([]),application_documents:model([]),application_ach:model([])
 }})}
 await api.syncCatalog()
 const {page,q}=api.S.stack.at(-1)
 assert.equal(q.id,'wearable_sealing_protection')
 assert.doesNotMatch(elements.get('body').innerHTML,/本地导航示例/)
 api.go('product-detail',{id:api.PRODUCTS[0].id})
 assert.match(elements.get('nav').innerHTML,/智能穿戴方案/)
 await events.change[0]({target:{closest:()=>true,value:'1'}})
 assert.deepEqual(Array.from(api.S.stack,f=>f.page),['index','search'])
 assert.equal(api.S.stack[1].ps.kw,'智能穿戴方案')
 api.go(page,q)
 await events.click[0]({target:{closest:()=>({dataset:{act:'parent',i:'3'}})}})
 assert.match(elements.get('body').innerHTML,/电子 · 智能手机/)
 assert.match(elements.get('body').innerHTML,/智能穿戴方案/)
})

test('product series breadcrumb and knowledge ancestors skip intermediate screens',async()=>{
 const {api,events}=loadPreview('?demo=1&role=certified')
 const tap=i=>events.click[0]({target:{closest:()=>({dataset:{act:'parent',i:String(i)}})}})
 const p=api.PRODUCTS.find(p=>p.series && api.PRODUCTS.find(x=>x.brand===p.brand && x.series).series!==p.series)
 api.go('product-detail',{id:p.id})
 await tap(3)
 const active=api.S.stack.at(-1)
 assert.equal(active.page,'products')
 assert.ok(active.ps.cat>0)
 assert.ok(api.PAGES.products.list(active.ps).list.includes(p))
 api.go('kb')
 api.go('kb-training')
 api.go('kb-list',{type:'doc'})
 api.go('kb-doc',{id:'traffic-2-d1'})
 await tap(2)
 assert.equal(api.S.stack.at(-1).page,'kb-training')
 await tap(1)
 assert.equal(api.S.stack.at(-1).page,'kb')
})

test('uploaded names appear on the original application and demo, including multiple files in reversed URL order',async()=>{
 const {api,context,elements}=loadPreview('?demo=1&role=certified&check=names')
 const list=records=>({list:async()=>({data:{records}})})
 const app={_id:'b',code:'battery',name:'新能源动力电池',applicationCategory:'cat',
   attachmentVideos:[{fileID:'cloud://test/movie.mp4',name:'应用介绍-新能源动力电池.mp4'}],
   attachmentFiles:JSON.stringify([{fileId:'cloud://test/1.pdf',originalName:'方形电池-CTP液冷板.pdf'},
    {value:'cloud://test/'+encodeURIComponent('电池箱体 A.pdf')},'https://test/doc.pdf?sign=private',
    {fileName:'图纸 <A> & "B".jpg',url:'https://test/drawing.jpg'}])}
 const models={industries:list([{_id:'t',code:'transportation',name:'交通'}]),
   application_categories:list([{_id:'cat',industry:'t',name:'新能源动力电池'}]),
   applications:list([app]),product:list([]),application_articles:list([]),application_videos:list([]),application_documents:list([]),application_ach:list([])}
 context.cloudbase={init:()=>({models,callFunction:async()=>({result:{ok:true,modules:[]}}),
   getTempFileURL:async({fileList})=>({fileList:fileList.reverse().map(fileID=>({fileID,tempFileURL:'https://test/'+fileID.split('/').pop()+'?sign=temporary'}))})})}
 assert.equal(await api.syncCatalog(),true)
 const demo=()=>elements.get('attachment-demo').innerHTML
 const detail=()=>api.PAGES['app-detail'].render({},{id:'battery'})
 for(const html of [demo(),detail()]){
   assert.match(html,/>应用介绍-新能源动力电池\.mp4<\/span>/)
   assert.match(html,/应用文件（4）/)
   assert.match(html,/data-name="方形电池-CTP液冷板.pdf" data-url="https:\/\/test\/1\.pdf\?sign=temporary"/)
   assert.match(html,/>电池箱体 A.pdf</)
   assert.match(html,/>doc.pdf</)
   assert.match(html,/>图纸 &lt;A&gt; &amp; &quot;B&quot;.jpg</)
   assert.doesNotMatch(html,/应用视频 1|应用文件 1|本地示例/)
 }
 app.attachmentFiles=[{name:'新版.pdf',fileID:'cloud://test/1.pdf'}]
 await api.syncCatalog()
 assert.match(demo(),/>新版.pdf</)
 assert.doesNotMatch(detail(),/CTP液冷板/)
 api.S.user={role:'guest'}
 await api.syncCatalog()
 assert.doesNotMatch(demo()+detail(),/新版.pdf|介绍-新能源动力电池/)
})
test('file name demonstration makes the offline example explicit',async()=>{
 const {api,elements}=loadPreview('?demo=1&role=certified&check=names')
 await api.syncCatalog()
 const html=elements.get('attachment-demo').innerHTML
 assert.match(html,/本地示例/)
 assert.match(html,/>ITW-有声播放测试.mp4</)
 assert.match(html,/>ITW-应用附件预览示例.pdf</)
})

test('dealer demo starts with the application, retains all fields and returns home',async()=>{
 const {api,elements,events}=loadPreview('?demo=1&role=certified&check=dealer')
 assert.equal(api.S.stack.at(-1).page,'dealer')
 const html=elements.get('body').innerHTML
 assert.doesNotMatch(html,/经销商政策|支持政策与考核要求/)
 assert.match(html,/成为经销商申请<\/div>\s*<form id="dealerform"/)
 for(const field of ['name','phone','company','title','industrySelections','brandsProducts','resources']){
  assert.ok(html.includes('name="'+field+'"'))
 }
 assert.match(html,/提交申请/)
 await events.click[0]({target:{closest:()=>({dataset:{act:'back'}})}})
 assert.equal(api.S.stack.at(-1).page,'index')
 assert.equal(loadPreview('?check=dealer').api.S.stack.at(-1).page,'index')
})
test('native and legacy mobile dealer pages omit the policy and retain the submit control',()=>{
 for(const path of ['pages/dealer/dealer.wxml','itw-mobile-demo.html']){
  const page=fs.readFileSync(require('node:path').join(__dirname,'..',path),'utf8')
  assert.doesNotMatch(page,/经销商政策|支持政策与考核要求/)
  assert.match(page,/成为经销商申请[\s\S]*提交申请/)
 }
})

function assertCustomerView(html){
 assert.doesNotMatch(html,/CloudBase|(?:home|banner|brand)-check|已配置图片|已匹配|沿用原资料|新增示例|后台用控件|后台联动测试|产品库解释/)
}
test('customer links and old review links keep navigation without diagnostics',()=>{
 for (const role of ['guest','certified']){
  for(const route of ['', '&check=home&v=7b4560d', '&check=banners&v=cfe89b3','&check=brands&v=cfe89b3','&tab=products']){
   const {api,elements}=loadPreview('?demo=1&role='+role+route)
   const products=/brands|products/.test(route)
   assert.equal(api.S.user.role,role)
   assert.equal(api.S.stack[0].page,products?'products':'index')
   const html=elements.get('body').innerHTML
   assertCustomerView(html)
   if(!products){
    assert.match(html,/class="mods"/)
    assert.equal(html.includes('去注册'),role==='guest')
   }else if(role==='certified') assert.match(html,/Devcon/)
  }
 }
})
test('application home tile has no preview or registration badge for any role',()=>{
 const {api}=loadPreview('?demo=1&role=certified&v=981f9cd')
 for(const role of ['guest','member','certified','staff']){
  api.S.user={role}
  const html=api.PAGES.index.render()
  const tile=key=>html.split('data-k="'+key+'">')[1].split('data-act="module"')[0]
  assert.match(tile('apps'),/应用库.*按行业查找应用方案/)
  assert.doesNotMatch(tile('apps'),/mbadge|可预览|注册/)
  assert.equal(tile('products').includes('mbadge'),role==='guest')
  assert.match(tile('mall'),/外部商城/)
 }
})

test('home replaces only known staging labels and retains updated content',async()=>{
 const {api,context,elements}=loadPreview('?demo=1&role=certified')
 const modules=[{key:'products',name:'产品库',sub:'产品库解释'},{key:'event',name:'活动专题',sub:'后台用控件搭建的页面'},{key:'inquiry',name:'需求咨询',sub:'后台联动测试'}]
 context.cloudbase={init:()=>({callFunction:async()=>({result:{ok:true,modules:modules.map(m=>({...m,backgroundImageFile:''}))}})})}
 assert(await api.syncHomeModules())
 const body=elements.get('body')
 assertCustomerView(body.innerHTML)
 assert.match(body.innerHTML,/品牌 · 系列 · 规格/)
 modules[0].sub='查找热门产品'
 assert(await api.syncHomeModules())
 assert.match(body.innerHTML,/查找热门产品/)
})
test('home reads live uploads independently of product queries, then clears a removed photo',async()=>{
 const {api,context,elements}=loadPreview('?demo=1&role=certified&check=home')
 let file='cloud://bucket/photo.jpg'
 const client={
  callFunction:async({name})=>{
   assert.equal(name,'getHomeModules')
   return {result:JSON.stringify({ok:true,modules:[
    {key:'apps',name:'应用库',backgroundImageFile:file && [{fileID:file}],sort:1},
    {key:'products',name:'产品库',backgroundImageFile:'',sort:2},
    {key:'hidden',name:'隐藏',backgroundImageFile:'cloud://bucket/hidden',visible:false}
   ]})}
  },
  getTempFileURL:async({fileList})=>{
   assert.deepEqual([...fileList],[file])
   return {fileList:[{fileID:file,tempFileURL:'https://test/a.jpg?t=1&x=2'}]}
  }
 }
 context.cloudbase={init:()=>client}
 assert(await api.syncHomeModules())
 const body=elements.get('body')
 assert.match(body.innerHTML,/https:\/\/test\/a.jpg\?t=1&amp;x=2/)
 assert.equal(body.innerHTML.match(/class="module-bg"/g).length,1)
 assert(!body.innerHTML.includes('隐藏'))
 assertCustomerView(elements.get('body').innerHTML)
 file=''
 assert(await api.syncHomeModules())
 assert(!body.innerHTML.includes('module-bg'))
 assertCustomerView(elements.get('body').innerHTML)
})
test('home falls back to the live model and reports a failed read accurately',async()=>{
 const {api,context,elements}=loadPreview('?demo=1&check=home')
 const client={models:{home_modules:{list:async()=>({data:{records:[{name:'应用库',key:'apps',backgroundImageFile:'https://test/b.jpg'}]}})}}}
 context.cloudbase={init:()=>client}
 assert(await api.syncHomeModules())
 assertCustomerView(elements.get('body').innerHTML)
 assert.match(elements.get('body').innerHTML,/https:\/\/test\/b.jpg/)
 client.models={}
 assert.equal(await api.syncHomeModules(),false)
 assert(elements.get('body').innerHTML.includes('https://test/b.jpg'))
 assertCustomerView(elements.get('body').innerHTML)
})
test('image resolver handles legacy URLs, file arrays, partial failures and native cloud IDs',async()=>{
 const {resolve,source}=require('../utils/home-backgrounds')
 assert.equal(source('javascript:alert(1)'),'')
 const a='cloud://test/a', b='cloud://test/b'
 const list=[{backgroundImageFile:JSON.stringify([{fileId:a}]),backgroundImage:'https://test/old'},
  {backgroundImageFile:{value:[a]}},{backgroundImageFile:b},{backgroundImage:'https://test/old'}]
 const result=await resolve(list,async({fileList})=>{
  assert.deepEqual(fileList,[a,b])
  return {data:{fileList:[{fileID:b,status:-1},{fileID:a,download_url:'https://test/new'}]}}
 })
 assert.deepEqual(result.map(i=>i.backgroundImage),['https://test/new','https://test/new','','https://test/old'])
 assert(result[2].imageConfigured)
 assert.equal((await resolve(list,async()=>{throw Error('offline')},true))[0].backgroundImage,a)
})
test('mini program uses the same upload field and preserves the access level',async()=>{
 const cms=require('../utils/cms')
 global.wx={cloud:{callFunction:async()=>({result:{ok:true,modules:[
  {key:'products',name:'产品库',access:'public',backgroundImageFile:'cloud://test/photo'}
 ]}}),getTempFileURL:async()=>({fileList:[{fileID:'cloud://test/photo',tempFileURL:'https://test/photo'}]})}}
 try{
  const [m]=await cms.loadHomeModules()
  assert.equal(m.backgroundImage,'https://test/photo')
  assert.equal(m.access,'registered')
 }finally{delete global.wx}
})

test('banner check reads only published slides in order, handles photos, clears the last slide', async()=>{
 const {api,context,elements}=loadPreview('?demo=1&role=certified&check=banners')
 let rows=[{title:'后面',sort:20},{title:'隐藏',visible:false},{title:'第一<图>',sort:1,linkUrl:'产品库',image:[{fileID:'cloud://file'}]}]
 context.cloudbase={init:()=>({callFunction:async({name,data})=>{
  assert.equal(name,'getHomeModules');assert.equal(data.content,'banners')
  return {result:{ok:true,banners:rows}}
 },getTempFileURL:async()=>({fileList:[{fileID:'cloud://file',tempFileURL:'https://test/banner.png'}]})})}
 assert(await api.syncDisplay('banners'))
 const body=elements.get('body'),html=body.innerHTML
 assertCustomerView(html);assert.equal((html.match(/class="slide[ "]/g)||[]).length,2);assert.match(html,/https:\/\/test\/banner.png/)
 assert(html.indexOf('第一&lt;图&gt;')<html.indexOf('后面'));assert(!html.includes('隐藏'))
 assert.match(html,/data-act="banner" data-i="0"/)
 rows=[];assert(await api.syncDisplay('banners'));assert(!body.innerHTML.includes('class="banner"'))
})
test('brand cards omit product counts while product searches still show totals',()=>{
 const {api}=loadPreview('?demo=1&role=certified&tab=products')
 const products=api.PAGES.products
 const state=products.init({brandName:"Wynn's"})
 const card=products.results(state)
 assert.match(card,/data-act="bintro"[^]*?赢驰/)
 assert.doesNotMatch(card,/\d+\s*个产品/)
 assert.match(products.results({...state,kw:'MA422'}),/共 [1-9]\d* 个产品/)
 const read=path=>fs.readFileSync(require('node:path').join(__dirname,'..',path),'utf8')
 const native=read('pages/products/products.wxml')
 assert.doesNotMatch(native.split('class="card brand-card"')[1],/brand\.count|个产品/)
 assert.match(native,/共 {{total}} 个产品/)
 const mobile=read('itw-mobile-demo.html')
 assert.doesNotMatch(mobile.split('data-act="bintro"')[1].split('class="g2"')[0],/b\.count|个产品/)
})
test('brand matching keeps product identity and series, unmapped names have no stale profile',async()=>{
 const {context,api,elements}=loadPreview('?demo=1&role=certified&check=brands')
 context.cloudbase={init:()=>({callFunction:async({data})=>{
  assert.equal(data.content,'brands')
  return {result:{ok:true,brands:[{name:' DevCon ',intro:'云端中文介绍',logo:'https://test/logo.png'}]}}
 }})}
 assert(await api.syncDisplay('brands'))
 const html=elements.get('body').innerHTML
 assertCustomerView(html);assert.match(html,/Devcon/);assert.match(html,/云端中文介绍/);assert.match(html,/https:\/\/test\/logo.png/)
 const detail=api.PAGES['product-detail'].render({}, {id:api.PRODUCTS.find(p=>p.brand==='devcon').id})
 assert.match(detail,/class="detail-brand-logo"[^>]+https:\/\/test\/logo.png/)
 const p=api.PAGES.products
 const other=p.results({...api.S.stack[0].ps,brand:1})
 assert(!other.includes('云端中文介绍'));assert(!other.includes('https://test/logo.png'))
})
test('native banner and brand data support cloud IDs and safe links',async()=>{
 const d=require('../utils/display-content')
 assert.equal(d.destination('javascript:alert(1)'),null)
 assert.equal(d.destination('产品库').url,'/pages/products/products')
 assert.equal(d.destination('应用库').type,'tab')
 assert.equal(d.destination('成为经销商').type,'page')
 assert.equal(d.destination('活动专题').id,'event2026')
 assert.equal(d.destination('https://mp.weixin.qq.com/s/test').type,'article')
 const profiles=await d.load({callFunction:async()=>({result:{ok:true,brands:[{name:'Wynn’s',logo:'cloud://abc',intro:'新介绍'}]}})},'brands')
 const b=d.profile({id:'wynns',name:"Wynn's",logo:'local',count:5},profiles)
 assert.equal(b.logo,'cloud://abc');assert.equal(b.intro,'新介绍');assert.equal(b.count,5)
})

test('home advances, wraps, pauses, restarts on manual input and stops on other pages', async()=>{
 const clocks=new Map()
 let id=0
 const {api,events,context,elements}=loadPreview('?demo=1&role=certified',{
  matchMedia:()=>({matches:true}),PointerEvent:class {},
  setTimeout(fn,ms){if(ms===4000)clocks.set(++id,fn);return id},
  clearTimeout(k){clocks.delete(k)}
 })
 const tick=()=>{assert.equal(clocks.size,1);const [[k,fn]]=clocks;clocks.delete(k);fn()}
 const track={style:{}}, active=[]
 context.document.querySelector=sel=>sel==='.banner .slides'?track:sel==='.status'?{classList:{toggle(){}}}:null
 context.document.querySelectorAll=sel=>sel==='.dots button'?[0,1,2].map(i=>({setAttribute:(_,v)=>{active[i]=v}})):[]
 const tap=async(act,i)=>{
  const btn={dataset:{act,i},setAttribute(){},classList:{toggle(){}}}
  await events.click[0]({target:{closest:()=>btn}})
 }
 assert.match(elements.get('body').innerHTML,/切换到第3张/)
 tick();assert.equal(api.S.banner,1);assert.equal(track.style.transform,'translateX(-100%)')
 assert.deepEqual(active,['false','true','false'])
 await tap('banner-select',2);assert.equal(api.S.banner,2)
 tick();assert.equal(api.S.banner,0)
 await tap('banner-pause');assert.equal(clocks.size,0)
 const point=x=>({clientX:x,clientY:20,pointerId:3,button:0,target:{closest:()=>true}})
 events.pointerdown.at(-1)(point(130));events.pointerup.at(-1)(point(55))
 assert.equal(api.S.banner,1);assert.equal(clocks.size,0)
 let prevented=false
 events.click.at(-1)({target:{closest:()=>true},preventDefault(){prevented=true},stopImmediatePropagation(){}})
 assert(prevented)
 events.pointerdown.at(-1)(point(55)); events.pointerup.at(-1)(point(140))
 assert.equal(api.S.banner,0)
 await tap('banner-pause')
 context.document.hidden=true;events.visibilitychange.forEach(fn=>fn());assert.equal(clocks.size,0)
 context.document.hidden=false;events.visibilitychange.forEach(fn=>fn());tick();assert.equal(api.S.banner,1)
 api.go('apps');assert.equal(clocks.size,0)
 api.go('index');tick();assert.equal(api.S.banner,2)
})
test('touch-only browsers handle a swipe without treating a vertical scroll as a slide',()=>{
 const {api,events}=loadPreview('?demo=1&role=guest')
 const start=()=>events.touchstart[0]({touches:[{clientX:130,clientY:20}],target:{closest:()=>true}})
 start();events.touchend[0]({changedTouches:[{clientX:72,clientY:160}]});assert.equal(api.S.banner,0)
 start();events.touchend[0]({changedTouches:[{clientX:68,clientY:24}]});assert.equal(api.S.banner,1)
 start();events.touchcancel[0]();events.touchend[0]({changedTouches:[{clientX:68,clientY:24}]});assert.equal(api.S.banner,1)
})
test('profiles work in both load orders, including a cleared profile and a brand without products',async()=>{
 for(const productsFirst of [false,true]){
  const {api,context,elements}=loadPreview('?demo=1&role=certified&tab=products')
  const rows=[{name:'Rain·X',intro:'雨敌介绍',logo:'https://test/rain.png'},{name:'ITW',intro:'来自品牌资料',logo:'https://test/itw.png'}]
  const records=[{name:'雨刷',_id:'r1',brand:'Rain-x',series:'玻璃'}]
  context.cloudbase={init:()=>({callFunction:async()=>({result:{ok:true,brands:rows}}),
   models:{product:{list:async()=>({data:{records}})}}})}
  const products=()=>api.syncProductsFromCloudBase(),profiles=()=>api.syncDisplay('brands')
  for (const sync of productsFirst?[products,profiles]:[profiles,products])assert(await sync())
  const screen=()=>elements.get('body').innerHTML
  assert.equal((screen().match(/data-act="brand"/g)||[]).length,2)
  assert.match(screen(),/雨敌介绍/);assert.match(screen(),/rain.png/)
  assert.match(screen(),/雨刷/)
  const state=api.S.stack[0].ps
  state.brand=1
  await profiles();assert.match(screen(),/来自品牌资料/);assert.match(screen(),/itw.png/)
  rows[1].intro='更新后';rows[1].logo='https://test/new.png'
  await profiles();assert.match(screen(),/更新后/);assert.match(screen(),/new.png/)
  rows[1].intro='';rows[1].logo=''
  await profiles();assert.doesNotMatch(screen(),/更新后|new.png|itw.png|待补充/)
 }
})
test('every catalog brand takes CMS text and images, and clears without reviving bundled copy',async()=>{
 const display=require('../utils/display-content')
 const catalog=require('../utils/catalog').BRANDS
 const rows=catalog.map(b=>({name:b.name,intro:b.id+' fresh',logo:'https://test/'+b.id+'.png'}))
 rows.push({name:'ITW',intro:'ITW fresh',logo:'https://test/itw.png'})
 const profiles=await display.load({callFunction:async()=>({result:{ok:true,brands:rows}})},'brands')
 const directory=display.directory(catalog,profiles)
 assert.equal(directory.length,28)
 for(const b of directory){
  const matched=display.profile(b,profiles)
  assert.equal(matched.intro, (b.name==='ITW'?'ITW':b.id)+' fresh')
  assert.equal(matched.logo,'https://test/'+(b.name==='ITW'?'itw':b.id)+'.png')
  const empty=display.profile({...b,intro:'已删除',logo:'local'},new Map())
  assert.equal(empty.intro,'');assert.equal(empty.logo,'')
 }
 assert.equal(display.key('EPOCAST'),display.key('Epocast'))
 assert.equal(display.key('Rain·X'),display.key('Rain-x'))
 assert.equal(display.key('Wynn’s'),display.key("Wynn's"))
})
test('a brand-only refresh succeeds even when the product request fails',async()=>{
 const {api,context,elements,events}=loadPreview('?demo=1&role=certified&tab=products')
 context.cloudbase={init:()=>({
  callFunction:async()=>({result:{ok:true,brands:[{name:'Devcon',intro:'品牌更新成功'}]}}),
  models:{product:{list:async()=>{throw Error('unavailable')}}}
 })}
 context.document.createElement=()=>({remove(){}})
 const notices=[]
 context.document.getElementById('screen').appendChild=el=>notices.push(el.textContent)
 const target={dataset:{act:'sync'}}
 await events.click[0]({target:{closest:()=>target}})
 assert.equal(notices.at(-1),'品牌资料已更新，产品信息暂未更新')
 assert.match(elements.get('body').innerHTML,/品牌更新成功/)
 assert(api.PRODUCTS.length)
})
test('native carousel buttons and swiper changes share the same current slide',t=>{
 const before=global.Page
 let page
 t.after(()=>{global.Page=before;delete require.cache[require.resolve('../pages/index/index')]})
 global.Page=config=>{page={...config,setData(update){Object.assign(this.data,update)}}}
 require('../pages/index/index')
 page.data.banners=[{},{},{}]
 page.selectSlide({currentTarget:{dataset:{i:'2'}}})
 assert.equal(page.data.bannerIndex,2)
 page.onSlideChange({detail:{current:1}})
 assert.equal(page.data.bannerIndex,1)
 page.togglePlayback();assert.equal(page.data.paused,true)
 page.selectSlide({currentTarget:{dataset:{i:'0'}}})
 assert.equal(page.data.bannerIndex,0)
 page.togglePlayback();assert.equal(page.data.paused,false)
})

test('application sections follow the usable links independently and keep uploaded files after refresh',async()=>{
 const {api,context,elements}=loadPreview('?demo=1&role=certified&tab=apps&app=wearable_sealing_protection')
 const list=records=>({list:async()=>({data:{records}})})
 const articles=[],documents=[]
 const app={_id:'a',name:'穿戴密封',code:'wearable_sealing_protection',applicationCategory:'s',
  attachmentFiles:['https://test/guide.pdf','https://test/handbook.pdf']}
 const models={
  industries:list([{_id:'e',code:'electronics',name:'电子'}]),
  application_categories:list([{_id:'s',industry:'e',name:'智能手机'}]),
  applications:list([{...app,_id:'b',name:'其他应用',code:'other'},app]),
  application_articles:list(articles),application_documents:list(documents),
  application_videos:list([]),application_ach:list([]),product:list([])
 }
 context.cloudbase={init:()=>({models,callFunction:async()=>({result:{ok:true,modules:[]}})})}
 const refresh=async()=>{await api.syncCatalog();return elements.get('body').innerHTML}
 const empty=await refresh()
 assert.equal(api.S.stack.at(-1).q.id,app.code)
 assert.match(empty,/穿戴密封[\s\S]*应用文件（2）[\s\S]*guide.pdf[\s\S]*handbook.pdf/)
 assert.doesNotMatch(empty,/相关推文|相关资料|待添加|待上传|其他应用/)
 articles.push({_id:'t',application:'a',title:'文章标题',externalUrl:'https://test/article'})
 let html=await refresh()
 assert.match(html,/相关推文[\s\S]*https:\/\/test\/article[\s\S]*文章标题/)
 assert.doesNotMatch(html,/相关资料|待添加|推文封面/)
 documents.push({_id:'d',application:'a',title:'文件标题',resourceFile:['https://test/a.pdf']})
 html=await refresh()
 assert.match(html,/相关推文[\s\S]*相关资料[\s\S]*data-act="preview"[^>]*https:\/\/test\/a.pdf/)
 articles[0].visible=false
 documents[0].resourceFile=[]
 documents[0].externalUrl='https://test/external.pdf'
 html=await refresh()
 assert.match(html,/相关资料[\s\S]*external.pdf/)
 assert.doesNotMatch(html,/相关推文|文章标题/)
 documents.splice(0)
 html=await refresh()
 assert.doesNotMatch(html,/相关推文|相关资料|待添加|文件标题|external.pdf/)
 assert.match(html,/应用文件（2）/)
})
test('empty and staff-only resources do not leave sections, disabled links or stale sample documents',()=>{
 const {api}=loadPreview('?demo=1&role=certified')
 const a=api.APPS[0],render=()=>api.PAGES['app-detail'].render({},{id:a.id})
 a.resources=[
  {kind:'article',title:'无地址',externalUrl:'  '},
  {kind:'article',title:'内部',access:'staff',externalUrl:'https://test/staff'},
  {kind:'document',title:'空文档',resourceFileUrl:[]},
  {kind:'ach',title:'无效地址',externalUrl:'javascript:bad'},
  {kind:'pdf',title:'下架',visible:false,url:'https://test/hidden.pdf'},
  {kind:'ach',title:'内部文件',access:'staff',url:'https://test/private.pdf'}
 ]
 assert.doesNotMatch(render(),/相关资料|相关推文|kb-doc|空文档|无地址|下架|内部|无效地址|待添加|待上传/)
 api.S.user.role='staff'
 assert.match(render(),/相关推文[\s\S]*内部[\s\S]*相关资料[\s\S]*内部文件/)
 api.S.user.role='guest'
 assert.doesNotMatch(render(),/class="st">相关(?:资料|推文)|内部文件|private\.pdf|https:\/\/test\/staff/)
})
test('the customer application example shares the renderer and keeps related product navigation',()=>{
 const {api,elements}=loadPreview('?demo=1&role=certified&example=pump')
 const html=elements.get('body').innerHTML
 assert.match(html,/电子油泵[\s\S]*相关产品[\s\S]*HA1460/)
 assert.doesNotMatch(html,/相关资料|相关推文|待添加|待上传|样例|非实时|云端|测试内容/)
 assert.equal(api.S.stack.at(-1).page,'app-detail')
})
test('native detail and mobile demo use the same card rules including legacy documents',()=>{
 const media=require('../utils/resources'),can=level=>level!=='staff'
 const lookup=id=>id==='one'?{id}:null
 const app={singlePageDocId:'one',achDocId:'missing',articles:[{title:'缺链接'},{title:'推文',url:'https://test/post'}]}
 const related=media.related(app,can,lookup)
 assert.equal(related.showSinglePage,true);assert.equal(related.showAch,false)
 assert.deepEqual(related.articles.map(a=>a.title),['推文'])
 const read=file=>fs.readFileSync(require('node:path').join(__dirname,'..',file),'utf8')
 for(const file of ['preview.html','itw-mobile-demo.html']){
  const source=read(file)
  assert(source.includes(read('utils/resources.js')))
  assert.doesNotMatch(source,/相关资料待添加|相关推文待添加|文件待上传/)
  assert.match(source,/articleHtml \? `<div class="st">相关推文/)
  assert.match(source,/fileHtml \? `<div class="st">相关资料/)
 }
 const native=read('pages/app-detail/app-detail.wxml')
 assert.match(native,/wx:if="{{articles.length}}">\s*<view class="section-title">相关推文/)
 assert.match(native,/wx:if="{{documents.length \|\| showSinglePage \|\| showAch}}">\s*<view class="section-title">相关资料/)
})

test('knowledge demo opens the published company article and training files without sample fallback',async()=>{
 const industries=[{id:'i',name:'电子',subs:[{id:'s',name:'智能手机'}]}]
 const resources=[
  {id:'a',title:'ITW 公司简介',kind:'company',body:'<p onclick="evil()">工艺与服务</p>',cover:'https://cdn.example.com/cover.jpg'},
  {id:'b',title:'操作说明',kind:'manual',industryId:'i',file:'https://cdn.example.com/read.pdf?x=2'},
  {id:'c',title:'产品演示',kind:'sop',industryId:'i',subId:'s',file:'https://cdn.example.com/test.mp4'}]
 const calls=[]
 const cloudbase={init:()=>({callFunction:async opts=>{
  calls.push(opts.name)
  return {result:JSON.stringify({ok:true,industries,resources})}
 }})}
 const {api,elements,events}=loadPreview('?demo=1&role=certified&tab=kb&type=company',{cloudbase,console:{warn(){},error(){},log(){}}})
 await new Promise(resolve=>setImmediate(resolve))
 const body=()=>elements.get('body').innerHTML
 assert.match(body(),/ITW 公司简介/)
 assert.match(body(),/cover.jpg/)
 assert.deepEqual(calls,['getKnowledge'])
 const checkBackArrow=()=>{
  const nav=elements.get('nav').innerHTML
  assert.doesNotMatch(nav,/返回到|<select/)
  assert.match(nav,/data-act="back"/)
 }
 const back=()=>events.click[0]({target:{closest:()=>({dataset:{act:'back'}})}})
 api.go('kb-article',{id:'a'})
 checkBackArrow()
 assert.match(body(),/<p>工艺与服务<\/p>/)
 assert.doesNotMatch(body(),/onclick|evil/)
 await back()
 assert.equal(api.S.stack.at(-1).page,'kb-company')
 assert.match(body(),/kb-company-list/)
 await back()
 api.go('kb-training')
 checkBackArrow()
 api.go('kb-list',{type:'doc'})
 checkBackArrow()
 assert.match(body(),/操作说明/)
 assert.match(body(),/智能手机/)
 api.go('kb-doc',{id:'b'})
 checkBackArrow()
 assert.match(body(),/data-act="preview".*read.pdf/)
 await back()
 assert.equal(api.S.stack.at(-1).q.type,'doc')
 await back()
 api.go('kb-list',{type:'video'})
 checkBackArrow()
 api.go('kb-video',{id:'c'})
 checkBackArrow()
 assert.match(body(),/<video[^>]+test.mp4[^>]+controls/)
 assertNativePlayer(body())
 assert.doesNotMatch(body(),/video-caption|>视频<\/div>/)
 await back()
 assert.equal(api.S.stack.at(-1).q.type,'video')
 api.go('search')
 await api.syncCatalog()
 const found=api.PAGES.search.results({kw:'工艺与服务'})
 assert.match(found,/ITW 公司简介/)
 assert.doesNotMatch(found,/数据未完整|正在读取|无法搜索/)
 api.go('kb-article',{id:'a'})
 resources.splice(0,1)
 await events.click[0]({target:{closest:()=>({dataset:{act:'sync'}})}})
 assert.doesNotMatch(body(),/ITW 公司简介/)
 assert.match(body(),/下架/)
})

test('training deep links select general documents or videos and keep industry content separate',async()=>{
 const resources=[
  {id:'fluid',kind:'sheet',title:'行业单页',industryId:'i',subId:'s',file:'https://test/guide.pdf'},
  {id:'general',kind:'manual',title:'公司通用手册',file:'https://test/book.pdf'},
  {id:'general-video',kind:'video',title:'通用培训视频',file:'https://test/movie.mp4'}
 ]
 const industries=[{id:'i',name:'流体',subs:[{id:'s',name:'工业维修与保养'}]}]
 const cloudbase={init:()=>({callFunction:async()=>({result:{ok:true,industries,resources}})})}
 for(const type of ['doc','video']){
  const {api,elements,events}=loadPreview('?demo=1&role=certified&tab=kb&type='+type+'&industryId=kb-general',{cloudbase})
  await new Promise(resolve=>setImmediate(resolve))
  const body=()=>elements.get('body').innerHTML
  assert.match(body(),/通用资料.*全部/s)
  assert.doesNotMatch(body(),/行业通用|行业单页/)
  if(type==='doc'){
   assert.match(body(),/公司通用手册/)
   assert.doesNotMatch(body(),/通用培训视频/)
   api.go('kb-doc',{id:'general'})
   assert.match(body(),/通用资料.*book.pdf/s)
   await events.click[0]({target:{closest:()=>({dataset:{act:'back'}})}})
   await events.click[0]({target:{closest:()=>({dataset:{act:'ind',i:'0'}})}})
   assert.match(body(),/工业维修与保养.*行业单页/s)
   assert.doesNotMatch(body(),/公司通用手册/)
  } else {
   assert.match(body(),/通用培训视频/)
   assert.doesNotMatch(body(),/公司通用手册|流体/)
   api.go('kb-video',{id:'general-video'})
   assert.match(body(),/通用资料.*<video[^>]+movie.mp4/s)
  }
 }
})

test('library cards use centered titles and pictures open as documents alongside Word files',async()=>{
 const resources=[
  {id:'p',kind:'picture',title:'培训配图',industryId:'i',subId:'s',cover:'https://test/photo.jpg'},
  {id:'w',kind:'sheet',title:'培训文字test',industryId:'i',subId:'s',file:'https://test/training.docx'}
 ]
 const industries=[{id:'i',name:'电子',subs:[{id:'s',name:'智能手机'}]}]
 const cloudbase={init:()=>({callFunction:async()=>({result:{ok:true,industries,resources}})})}
 const {api,elements}=loadPreview('?demo=1&role=certified&tab=kb',{cloudbase})
 await new Promise(resolve=>setImmediate(resolve))
 const body=()=>elements.get('body').innerHTML
 assert.match(body(),/kb-rose.*kb-title">公司介绍.*kb-slate.*kb-title">产品培训/s)
 assert.doesNotMatch(body(),/kb-cover|photo.jpg/)
 api.go('kb-training')
 assert.match(body(),/视频类.*文档类/s)
 assert.doesNotMatch(body(),/kb-caption|SOP|VR视频|单页|手册|ACH|其他文档|photo.jpg/)
 api.go('kb-list',{type:'doc'})
 assert.match(body(),/智能手机.*培训配图.*培训文字test/s)
 api.go('kb-doc',{id:'p'})
 assert.match(body(),/data-act="preview" data-kind="image".*photo.jpg.*查看大图/s)
 api.go('kb-doc',{id:'w'})
 assert.match(body(),/training.docx.*打开文档/s)
})

test('live catalog photos follow the record through search, details, refresh, replacement and removal', async()=>{
 const {api,context}=loadPreview('?demo=1&role=certified&v=981f9cd&tab=products')
 const rows=[
  {_id:'x',code:'same',brand:'Other',name:'No image',series:'Tools'},
  {_id:'orange',code:'same',brand:'Chockfast',name:'Orange',series:'垫块',productImages:JSON.stringify([{fileId:'cloud://test/Orange 1.png'}])},
  {_id:'guard',code:'unique',brand:'Devcon',name:'High Load',series:'涂层',skuInfo:'11490｜30lb',productImages:'cloud://test/guard'},
  {_id:'hidden',visible:false,name:'隐藏',productImages:'cloud://test/hidden'},
  {_id:'private',accessScope:'staff',name:'内部',brand:'Devcon',productImages:'https://test/private.jpg'}
 ]
 const calls=[]
 const client={models:{product:{list:async({select})=>{
  assert.equal(select.productImages,true)
  return {data:{records:rows}}
 }}},getTempFileURL:async({fileList})=>{
  calls.push([...fileList])
  return {fileList:[...fileList].reverse().map(fileID=>({fileID,tempFileURL:'https://test/'+(fileID.endsWith('guard')?'guard':'orange')+'.jpg?a=1&b=2'}))}
 }}
 context.cloudbase={init:()=>client}
 const list=kw=>api.PAGES.products.results({...api.PAGES.products.init({brandName:'Chockfast'}),kw})
 const detail=id=>api.PAGES['product-detail'].render({},{id})
 assert.ok(await api.syncProductsFromCloudBase())
 assert.deepEqual(calls,[['cloud://test/Orange 1.png','cloud://test/guard']])
 assert.match(list(''),/product-photo" src="https:\/\/test\/orange.jpg\?a=1&amp;b=2/)
 assert.match(list('Orange'),/data-q="\{&quot;id&quot;:&quot;orange&quot;\}"/)
 assert.match(list('11490'),/product-photo" src="https:\/\/test\/guard.jpg/)
 assert.match(detail('orange'),/product-hero.*data-act="preview".*orange.jpg/)
 assert.doesNotMatch(detail('x')+detail('private')+list('内部'),/product-photo|cloud:\/\/|图片待 ITW|private.jpg/)
 assert.match(detail('unique'),/guard.jpg.*\n[^]*11490/)
 api.S.user.role='guest'
 assert.doesNotMatch(detail('orange')+list('Orange'),/orange.jpg/)
 api.S.user.role='certified'
 rows[1].productImages={url:'https://test/new photo.jpg'}
 rows[2].productImages=[]
 assert.ok(await api.syncProductsFromCloudBase())
 assert.match(detail('orange'),/new%20photo.jpg/)
 assert.doesNotMatch(detail('unique')+list('11490'),/guard.jpg|product-photo/)
})

test('product photo lookup tolerates missing files and partial batches without mixing products',async()=>{
 const {productPhotos}=require('../utils/home-backgrounds')
 const records=Array.from({length:51},(_,i)=>({productImages:{fileID:'cloud://test/'+i}}))
 records[0].productImages.url='https://test/backup'
 records.push({productImages:'javascript:alert(1)'},{productImage:'https://test/old'},{productImages:[]})
 const photos=await productPhotos(records,async({fileList})=>{
  if(fileList.length===50) throw Error('unavailable')
  return {data:{fileList:[{file_id:fileList[0],download_url:'https://test/50'}]}}
 })
 assert.equal(photos[0],'https://test/backup')
 assert.equal(photos[1],'')
 assert.deepEqual(photos.slice(50),['https://test/50','','https://test/old',''])
})

test('product transport recovery replaces incomplete model pages, obeys read denials and refreshes photos',async()=>{
 const {api,context}=loadPreview('?demo=1&role=certified&tab=products')
 let failure='Failed to fetch',reads=0,skip=0
 const first=Array.from({length:100},(_,i)=>({_id:'partial'+i,name:'旧批次',brand:'旧品牌'}))
 const products=Array.from({length:101},(_,i)=>({_id:'prod'+i,name:'同名产品',brand:'品牌',visible:true}))
 products[100].productImages='https://test/new.png'
 const db={collection(name){
  assert.equal(name,'product')
  return {where(v){assert.equal(v.visible,true);return this},field(v){assert(v.productImages);return this},
   orderBy(){return this},skip(n){skip=n;return this},limit(){return this},
   get(){reads++;return {data:products.slice(skip,skip+100)}}}
 }}
 context.cloudbase={init:()=>({database:()=>db,models:{product:{list:async({pageNumber})=>{
   if(pageNumber===1)return {data:{records:first}}
   throw Error(failure)
 }}}})}
 assert.ok(await api.syncProductsFromCloudBase())
 assert.equal(reads,2)
 assert.equal(api.PRODUCTS.length,101)
 assert.match(api.PAGES['product-detail'].render({},{id:'prod100'}),/new.png/)
 products[100].productImages=''
 assert.ok(await api.syncProductsFromCloudBase())
 assert.doesNotMatch(api.PAGES['product-detail'].render({},{id:'prod100'}),/new.png/)
 failure='Permission denied'
 assert.ok(!await api.syncProductsFromCloudBase())
 assert.equal(reads,4)
 assert.equal(api.PRODUCTS.length,101)
})

test('the original customer URL matches the same links in global and product search, once per record',async()=>{
 const {api,events,elements}=loadPreview('?demo=1&role=certified&v=981f9cd')
 const pump={id:'pump',cloudId:'a',name:'电子油泵',ind:{name:'交通'},sub:{name:'汽车电子'},
  desc:'控制器防护',access:'certified',targetProduct:'primary',relatedProductCodes:['M','s','H','PRIVATE'],
  attachmentFiles:[{name:'灌封说明书.pdf',url:'https://example.org/privateAddress'}],
  attachmentVideos:[{name:'油泵演示.mp4'}],resources:[{kind:'article',title:'壳体实录'},
   {kind:'ach',title:'员工专有手册',access:'staff'},{kind:'document',title:'撤回说明',visible:false}]}
 const product=(id,name,recordCode,extra={})=>({id,cloudId:id,name,recordCode,access:'registered',brandName:'Plexus',
  series:'灌封胶',skus:[],markets:[],fields:[],...extra})
 api.PRODUCTS.splice(0,api.PRODUCTS.length,
  product('side','其他胶','S'),product('reverse','反向关联','R',{targetApplication:'a'}),
  product('primary','HA1460','M',{targetApplication:'a',skus:[{code:'014957',size:'50ml',img:'secretPath'}],
    fields:['仪表板'],usage:'双管混合',intro:'耐盐雾',videos:[{title:'操作演示'}]}),
  product('hidden','下架产品','H',{visible:false}),product('private','内部产品','PRIVATE',{access:'staff'}),
  product('unrelated','同品牌无关产品','Z'))
 api.APPS.splice(0,api.APPS.length,pump,{...pump,id:'bridge',cloudId:'b',name:'另一个应用',targetProduct:'primary',
  relatedProductCodes:['Z'],desc:'',resources:[],attachmentFiles:[],attachmentVideos:[]})
 const search=kw=>api.PAGES.search.results({kw})
 const list=kw=>api.PAGES.products.results({kw,brand:0,cat:0})
 for(const kw of ['电子油泵','控制器防护','灌封说明书','油泵演示','壳体实录']){
  for(const html of [search(kw),list(kw)]){
   assert.equal(html.split('HA1460').length,2,kw)
   assert.match(html,/其他胶/)
   assert.match(html,/反向关联/)
   assert.doesNotMatch(html,/另一个应用|同品牌无关产品|下架产品|内部产品/)
  }
 }
 assert.match(search('电子油泵'),/HA1460.*其他胶.*应用方案.*电子油泵/)
 assert.match(search('电子油泵 1460'),/HA1460.*电子油泵/)
 assert.doesNotMatch(search('电子油泵 1460'),/其他胶|反向关联|另一个应用/)
 for(const kw of ['014957','1460','50ml','仪表板','双管混合','耐盐雾','操作演示'])
  assert.match(search(kw),/HA1460.*电子油泵/)
 for(const kw of ['员工专有手册','撤回说明','secretPath','privateAddress'])
  assert.doesNotMatch(search(kw),/data-page=/)
 api.go('search')
 const target={dataset:{act:'search-result',page:'product-detail',id:'primary',access:'registered'}}
 await events.click[0]({target:{closest:()=>target}})
 assert.match(elements.get('body').innerHTML,/HA1460[\s\S]*相关应用[\s\S]*电子油泵/)
 api.S.user.role='guest'
 assert.doesNotMatch(search('控制器防护')+search('灌封说明书'),/data-page=/)
 assert.doesNotMatch(search('电子油泵'),/HA1460/)
 api.S.user.role='certified'
 pump.visible=false
 assert.doesNotMatch(list('电子油泵')+search('电子油泵'),/HA1460/)
})

test('live application transport recovery respects model permissions and refreshes removed links',async()=>{
 const {api,context}=loadPreview('?demo=1&role=certified&v=981f9cd')
 const data={
  industries:[{_id:'i',code:'transportation',name:'交通'}],
  application_categories:[{_id:'c',industry:'i',name:'汽车电子'}],
  applications:[{_id:'x',applicationCategory:'c',code:'eop',name:'电子油泵',targetProduct:'m'}],
  product:[{_id:'m',name:'HA1460',code:'HA',brand:'Plexus'}],
  application_articles:[],application_videos:[],application_documents:[],application_ach:[]
 }
 const calls=[]
 let deny=false
 const db={collection(name){
  calls.push(name)
  return {where(v){assert.equal(v.visible,true);return this},field(v){assert(v._id);return this},
   orderBy(){return this},skip(){return this},limit(){return this},get:async()=>({data:data[name]})}
 }}
 const models=Object.fromEntries(Object.keys(data).map(name=>[name,{list:async()=>{
  if(deny && name==='applications')throw Object.assign(Error('Failed to fetch'),{status:403})
  throw Error('Failed to fetch')
 }}]))
 context.cloudbase={init:()=>({models,database:()=>db})}
 const search=()=>api.PAGES.search.results({kw:'电子油泵'})
 await api.syncCatalog()
 assert.match(search(),/HA1460.*电子油泵/)
 data.applications[0].targetProduct=''
 await api.syncCatalog()
 assert.doesNotMatch(search(),/HA1460/)
 data.applications[0].relatedProductCodes='HA'
 await api.syncCatalog()
 assert.match(search(),/HA1460.*电子油泵/)
 deny=true
 assert.equal(await api.syncIndustriesFromCloudBase(),false)
 assert.equal(calls.filter(n=>n==='applications').length,3)
})
