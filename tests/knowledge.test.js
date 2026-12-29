const test=require('node:test')
const assert=require('node:assert/strict')
const {read}=require('../cloudfunctions/getKnowledge')
const kb=require('../utils/knowledge')
const industries=[{id:'i',name:'电子',subs:[{id:'s',name:'手机'},{id:'t',name:'平板'}]}]
function database(role,resources){
  const rows={
    industries:[{_id:'i',name:'电子'}],
    application_categories:[{_id:'s',name:'手机',industry:{_id:'i'}}],
    users:[{role,openid:'ok'}],
    kb_resources:resources || ['demo','draft','certified','staff',''].map(audience=>({
      _id:'r'+audience,title:'手册',kind:'manual',file:[{fileID:'cloud://test/'+audience+'.pdf'}],industry:'i',audience
    })).concat([
      {_id:'mismatch',title:'其他行业',kind:'sheet',industry:'i',category:'z',file:'cloud://test/other.pdf',audience:'demo'},
      {_id:'company',title:'公司简介',kind:'company',body:'<p>ITW</p>',audience:'demo'}
    ])
  }
  const db={command:{in:values=>values},collection(name){return {
    where(){return this},orderBy(){return this},skip(){return this},limit(){return this},get(){return {data:rows[name]}}
  }}}
  return {database:()=>db,getTempFileURL:({fileList})=>({fileList:fileList.map(fileID=>({fileID,tempFileURL:fileID.replace('cloud://','https://')}))})}
}
test('only explicit public rows reach web even when role or openid is submitted',async()=>{
  const id={APPID:'wxaa42ca0347bd2f04',OPENID:'ok'}
  const web=await read(database('staff'),{},{...id,role:'staff'})
  assert.deepEqual(web.resources.map(r=>r.id),['rdemo','company'])
  assert.equal(web.resources[0].file,'https://test/demo.pdf')
  assert.deepEqual(web.industries[0].subs,[{id:'s',name:'手机'}])
  for (const [role,expected] of [['member',2],['certified',3],['staff',4]]){
    assert.equal((await read(database(role),id)).resources.length,expected)
    assert.equal((await read(database(role),{...id,APPID:'different'})).resources.length,2)
  }
})
test('unassigned training files share one general directory per media type, never an industry or company list',async()=>{
  const rows=['video','sop','vr','manual','sheet','ach','other','picture'].map(kind=>({
    _id:kind,kind,title:kind,audience:'demo',industry:null,category:[],
    file:'cloud://test/'+kind+(['video','sop','vr'].includes(kind)?'.mp4':kind==='picture'?'.jpg':'.pdf')
  }))
  rows.push({_id:'co',title:'公司简介',kind:'company',audience:'demo'},
    {...rows[3],_id:'phone',category:{_id:'s'}},{...rows[4],_id:'electronics',industry:'i'})
  const result=await read(database('member',rows),{})
  const data=kb.normalize(result.industries,result.resources)
  assert.deepEqual(data.COMPANY.map(x=>x.id),['co'])
  assert.deepEqual(data.industries.map(x=>x.name),['电子','通用资料'])
  assert.equal(result.industries.length,1)
  const selection={industryId:'kb-general'}
  const docs=kb.list(data,'doc',selection)
  assert.deepEqual(docs.items.map(x=>x.id),['manual','sheet','ach','other','picture'])
  assert.equal(docs.industries[docs.ind].subs[docs.sub].name,'全部')
  assert.equal(docs.items[0].caption,'手册')
  assert.deepEqual(kb.list(data,'video',selection).items.map(x=>x.id),['video','sop','vr'])
  const normal=kb.list(data,'doc',{industryId:'i',subId:'s'})
  assert.deepEqual(normal.items.map(x=>x.id),['phone','electronics'])
  assert.equal(normal.items[1].caption,'单页 · 行业通用')
  const path=require('../utils/detail-path')('kb-doc',docs.items[0])
  assert.equal(path.at(-1).label,'通用资料')
  assert.equal(path.at(-1).q.industryId,'kb-general')
  global.wx={getStorageSync:()=>({role:'certified'}),cloud:{callFunction:async()=>({result})}}
  const page=require('../utils/knowledge-page')('list')
  page.setData=d=>Object.assign(page.data,d)
  page.onLoad({type:'doc'})
  await page.onShow()
  page.onNav({detail:{indIndex:docs.ind,subIndex:0}})
  assert.deepEqual(page.data.items.map(x=>x.id),docs.items.map(x=>x.id))
  assert.equal(page.data.items[0].caption,'手册')
  page.onHide()
  await page.onShow()
  assert.equal(page.data.industries[page.data.indIndex].name,'通用资料')
})
test('blank selections do not expose drafts, hidden items, missing files or invalid references',async()=>{
  const base={kind:'manual',title:'手册',file:'cloud://test/doc.pdf',audience:'demo'}
  const rows=[{audience:'draft'},{audience:''},{audience:'staff'},{audience:'certified'},
    {visible:false},{file:''},{industry:'missing'},{category:'missing'},{industry:'i',category:'different'}]
    .map((record,i)=>({...base,...record,_id:'doc'+i}))
  const result=await read(database('staff',rows),{},{role:'staff'})
  assert.deepEqual(result.resources,[])
  assert.deepEqual(kb.list(kb.normalize(result.industries,result.resources),'doc').industries,[])
  const native=await read(database('certified',rows),{APPID:'wxaa42ca0347bd2f04',OPENID:'ok'})
  assert.deepEqual(native.resources.map(x=>x.id),['doc3'])
  const general=kb.normalize(native.industries,native.resources)
  assert.equal(kb.list(general,'doc').industries[0].name,'通用资料')
  assert.deepEqual(kb.list(general,'video').industries,[])
})
test('combine pages, keep general documents in every subcategory, exclude unsafe HTML and duplicate rows',async()=>{
  const docs=[{id:'g',title:'手册',kind:'manual',industryId:'i',sort:2,body:'<p>正文</p><img src="javascript:bad()"><img src="https://site/logo.jpg" onerror="bad()">'},{id:'x',title:'单页',kind:'sheet',subId:'t',industryId:'i',sort:1}]
  const data=await kb.load({callFunction:({data:{page}})=>({result:{ok:true,industries,resources:page?docs:docs.slice(0,1),more:!page}})})
  assert.deepEqual(kb.list(data,'doc').items.map(r=>r.id),['g'])
  const items=kb.list(data,'doc',{industryId:'i',subId:'t'}).items
  assert.deepEqual(items.map(r=>r.id),['x','g'])
  assert.match(items[1].html,/logo.jpg/)
  assert.doesNotMatch(items[1].html,/onerror|bad\(|javascript/)
})
test('native documents load by ID, respect the member gate and open a real download',async()=>{
  const records=[{id:'book',title:'手册',kind:'manual',industryId:'i',file:'https://test/manual.pdf'}]
  let role='member',opened,calls=0
  global.wx={getStorageSync:()=>({role}),cloud:{callFunction:async()=>{calls++;return {result:{ok:true,industries,resources:records}}}},
    showLoading(){},hideLoading(){},downloadFile({url,success,complete}){
      assert.equal(url,records[0].file)
      success({statusCode:200,tempFilePath:'temp.pdf'});complete()
    },openDocument(opts){opened=opts}}
  const page=require('../utils/knowledge-page')('doc')
  page.setData=d=>Object.assign(page.data,d)
  page.onLoad({id:'book'})
  await page.onShow()
  assert.equal(calls,0)
  role='certified'
  await page.onShow()
  page.openFile()
  assert.equal(opened.filePath,'temp.pdf')
  assert.equal(opened.fileType,'pdf')
  assert.doesNotMatch(JSON.stringify(page.data.favItem),/https:/)
  page.onHide()
  assert.equal(page.data.record,null)
  page.onLoad({id:'missing'})
  await page.onShow()
  assert.equal(page.data.record,null)
})
test('pictures with a cover or file are documents, videos stay separate and drafts stay private',async()=>{
  const backend=database('member'),db=backend.database(),collection=db.collection
  const rows=['video','sop','vr','manual','sheet','ach','other'].map(kind=>({
    _id:kind,kind,title:kind,industry:'i',audience:'demo',file:'cloud://test/product.'+(['video','sop','vr'].includes(kind)?'mp4':'pdf')
  }))
  const pic={_id:'p',title:'培训配图',kind:'picture',industry:'i',category:'s',cover:'cloud://test/banner(1).jpg',audience:'demo'}
  rows.push(pic,{...pic,_id:'q',title:'草稿',audience:'draft'},{_id:'x',kind:'picture',title:'通用图',file:'cloud://test/diagram.png',audience:'demo'},
    {...pic,_id:'private',title:'内部图',audience:'staff'},{...pic,_id:'bad',title:'错误分类',category:'z'})
  db.collection=name=>{
    const table=collection(name)
    if(name==='kb_resources') table.get=()=>({data:rows})
    return table
  }
  const result=await read({...backend,database:()=>db},{})
  assert.doesNotMatch(JSON.stringify(result),/草稿|内部图|错误分类/)
  const data=kb.normalize(result.industries,result.resources)
  assert.deepEqual(data.VIDEOS.map(x=>x.kind),['视频','视频','视频'])
  assert.deepEqual(data.DOCS.map(x=>x.kind),['手册','单页','ACH','其他文档','图片','图片'])
  assert.equal(data.COMPANY.length,0)
  const images=kb.list(data,'doc',{industryId:'i',subId:'s'}).items.filter(x=>x.picture)
  assert.deepEqual(images.map(x=>x.file),['https://test/banner(1).jpg'])
  const general=kb.list(data,'doc',{industryId:'kb-general'})
  assert.equal(general.industries[general.ind].name,'通用资料')
  assert.deepEqual(general.items.map(x=>x.cover),['https://test/diagram.png'])
  assert.deepEqual(kb.list(data,'video').industries.map(i=>i.id),['i'])
  let shown
  global.wx={getStorageSync:()=>({role:'certified'}),cloud:{callFunction:async()=>({result})},previewImage(opts){shown=opts.urls}}
  const page=require('../utils/knowledge-page')('doc')
  page.setData=d=>Object.assign(page.data,d)
  page.onLoad({id:'p'})
  await page.onShow()
  page.openFile()
  assert.deepEqual(shown,['https://test/banner(1).jpg'])
})

test('cached previews can read empty card slots before and after loading training pictures',()=>{
  const rows=[{id:'p',kind:'picture',title:'公司介绍',cover:'https://test/cover.jpg'}]
  const data=kb.normalize([],rows)
  for(const state of [kb.empty(),data]){
    assert.equal(state.backgrounds['公司介绍'],undefined)
    assert.equal(state.backgrounds['产品培训'],undefined)
  }
  assert.equal(data.DOCS[0].id,'p')
})
