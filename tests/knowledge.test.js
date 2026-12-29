const test=require('node:test')
const assert=require('node:assert/strict')
const {read}=require('../cloudfunctions/getKnowledge')
const kb=require('../utils/knowledge')
const industries=[{id:'i',name:'电子',subs:[{id:'s',name:'手机'},{id:'t',name:'平板'}]}]
function database(role){
  const rows={
    industries:[{_id:'i',name:'电子'}],
    application_categories:[{_id:'s',name:'手机',industry:{_id:'i'}}],
    users:[{role,openid:'ok'}],
    kb_resources:['demo','draft','certified','staff',''].map(audience=>({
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
test('updated video key, old videos and pictures use distinct routes; draft rows stay private',async()=>{
  const backend=database('member'),db=backend.database(),collection=db.collection
  const rows=['video','sop','vr','manual','sheet','ach','other'].map(kind=>({
    _id:kind,kind,title:kind,industry:'i',audience:'demo',file:'cloud://test/product.'+(['video','sop','vr'].includes(kind)?'mp4':'pdf')
  }))
  const pic={_id:'p',title:'公司介绍背景图',kind:'picture',cover:'cloud://test/banner(1).jpg',audience:'demo',body:'not exposed'}
  rows.push(pic,{...pic,_id:'q',title:'产品培训背景图',audience:'draft'},{...pic,_id:'x',title:'未知背景'})
  db.collection=name=>{
    const table=collection(name)
    if(name==='kb_resources') table.get=()=>({data:rows})
    return table
  }
  const result=await read({...backend,database:()=>db},{})
  assert.doesNotMatch(JSON.stringify(result),/not exposed|未知背景|产品培训/)
  const data=kb.normalize(result.industries,result.resources)
  assert.deepEqual(data.backgrounds,{'公司介绍':'https://test/banner(1).jpg'})
  assert.deepEqual(data.VIDEOS.map(x=>x.kind),['视频','视频','视频'])
  assert.deepEqual(data.DOCS.map(x=>x.kind),['手册','单页','ACH','其他文档'])
  assert.equal(data.COMPANY.length,0)
  assert.ok(require('../utils/search').search(data,'公司介绍').every(g=>!g.count))
  const page={data:{certified:true},setData(v){Object.assign(this.data,v)}}
  global.wx={cloud:{callFunction:async()=>({result})}}
  await kb.showBackgrounds(page)
  assert.deepEqual(page.data.backgrounds,data.backgrounds)
  result.resources=[]
  await kb.showBackgrounds(page)
  assert.deepEqual(page.data.backgrounds,{})
})
