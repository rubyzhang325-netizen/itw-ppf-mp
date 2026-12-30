const { test } = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const links = require('../utils/catalog-links')

test('CloudBase catalog navigation uses configured IDs and respects visibility', async t => {
  const user = { role: 'certified' }
  global.wx = { cloud: {}, getStorageSync: () => user }
  const apps = {
    a: { _id: 'a', name: '来源', applicationCategory:'s', accessLevel: 'certified', targetApplication: { _id: 'b' }, targetProduct: 'p' },
    b: { _id: 'b', name: '目标应用', accessLevel: 'certified', targetApplication: 'b', targetProduct: 'hidden' }
  }
  const products = {
    p: { _id: 'p', name: '目标产品', brand:'Plexus',series:'结构胶', accessScope: 'member', '@targetApplication': { v1: { record: { _id: 'a' } } } },
    hidden: { _id: 'hidden', name: '隐藏产品', accessScope: 'member', visible: false }
  }
  const model = rows => ({
    async get({ filter, select }) {
      assert.equal(select.description, undefined)
      return { data: rows[filter.where._id.$eq] }
    },
    async list({ pageNumber }) {
      assert.equal(pageNumber, 1)
      return { data: { records: Object.values(rows) } }
    }
  })
  const load = Module._load
  t.mock.method(Module, '_load', function (name, ...args) {
    if (name === '@cloudbase/wx-cloud-client-sdk') {
      return { init: () => ({ models: {
        applications: model(apps), product: model(products),
        industries:model([{_id:'e',code:'electronics',name:'电子'}]),
        application_categories:model([{_id:'s',code:'electronics_phone',name:'智能手机',industry:'e'}])
      } }) }
    }
    return load.call(this, name, ...args)
  })
  const page = { data: {}, setData(values) { Object.assign(this.data, values) } }

  await links.showSources(page, 'app')
  assert.deepEqual(page.data.cloudSources.map(item => item.id), ['a', 'b'])
  await links.showDetail(page, 'app', 'a')
  assert.equal(page.data.cloudItem.ind.id,'electronics')
  assert.equal(page.data.cloudItem.sub.name,'智能手机')
  assert.deepEqual(page.data.cloudItem.links.map(item => item.url), [
    '/pages/app-detail/app-detail?cloud=1&id=b',
    '/pages/product-detail/product-detail?cloud=1&id=p'
  ])
  apps.a.attachmentImages = ['https://test/phone.png', {value:'https://test/rail.png'}]
  apps.a.attachmentFiles = [{name:'应用单页.pdf',fileID:'cloud://test/guide.pdf'}, 'https://test/diagram.JPG?sign=abc']
  apps.a.attachmentVideos = ['cloud://test/movie.mp4', {fileID:'cloud://test/movie.mp4',originalName:'应用介绍-新能源动力电池.mp4'}, {value:'https://test/other.mp4'}, 'javascript:void(0)']
  global.wx.cloud.getTempFileURL = async ({fileList}) => {
    assert.deepEqual(fileList, ['cloud://test/movie.mp4','cloud://test/guide.pdf'])
    return {fileList:[{fileID:fileList[0],tempFileURL:'https://test/movie.mp4'}]}
  }
  await links.showDetail(page, 'app', 'a')
  assert.deepEqual(page.data.cloudItem.videos.map(v=>v.src), ['https://test/movie.mp4','https://test/other.mp4'])
  assert.deepEqual(page.data.cloudItem.images, ['https://test/phone.png','https://test/rail.png'])
  assert.deepEqual(page.data.cloudItem.videos.map(v=>v.title),['应用介绍-新能源动力电池.mp4','other.mp4'])
  assert.deepEqual(page.data.cloudItem.documents.map(f=>f.title),['应用单页.pdf','diagram.JPG'])
  assert.deepEqual(page.data.cloudItem.documents.map(f=>f.type),['pdf','jpg'])
  assert.equal(page.data.cloudItem.documents[0].fileID,'cloud://test/guide.pdf')
  global.wx.cloud.getTempFileURL = async () => { throw new Error('offline') }
  await links.showDetail(page, 'app', 'a')
  assert.equal(page.data.cloudItem.videoError, true)
  assert.deepEqual(page.data.cloudItem.unavailableVideos,['应用介绍-新能源动力电池.mp4'])
  assert.deepEqual(page.data.cloudItem.videos.map(v=>v.src), ['https://test/other.mp4'])
  assert.equal(page.data.cloudItem.links.length,2)
  delete apps.a.attachmentVideos
  // The primary is last in the catalog and repeated among extra product codes.
  products.p.code = 'MAIN'
  products.p.sort = 100
  products.hidden.code = 'HIDDEN'
  products.second = { _id:'second', name:'其他产品', code:'S', sort:2, accessScope:'member' }
  products.first = { _id:'first', name:'附加产品', code:'F', sort:1, accessScope:'member' }
  products.private = { _id:'private', name:'内部产品', code:'PRIVATE', accessScope:'staff' }
  apps.a.relatedProductCodes = 'S; MAIN； F，S;PRIVATE;HIDDEN'
  const productIds = () => page.data.cloudItem.links.filter(i=>i.label==='产品').map(i=>i.id)
  await links.showDetail(page, 'app', 'a')
  assert.deepEqual(productIds(), ['p','first','second'])
  apps.a.targetProduct = 'second'
  await links.showDetail(page, 'app', 'a')
  assert.deepEqual(productIds(), ['second','first','p'])
  apps.a.targetProduct = null
  await links.showDetail(page, 'app', 'a')
  assert.deepEqual(productIds(), ['first','second','p'])
  await links.showDetail(page, 'product', 'p')
  assert.equal(page.data.cloudItem.brandName,'Plexus')
  assert.equal(page.data.cloudItem.series,'结构胶')
  assert.deepEqual((await links.brandProducts('Plexus')).map(p=>p.id),['p'])
  assert.deepEqual(page.data.cloudItem.links.map(item => item.id), ['a'])
  await links.showDetail(page, 'app', 'b')
  assert.deepEqual(page.data.cloudItem.links, [])
  await links.showDetail(page, 'app', 'missing')
  assert.equal(page.data.cloudItem, null)
  assert.match(page.data.cloudError, /不存在/)
  user.role = 'member'
  await links.showDetail(page, 'app', 'a')
  assert.equal(page.data.cloudItem, null)
  assert.ok(page.data.lock)
})

test('relation IDs are normalized without substituting another catalog item', () => {
  assert.equal(links.relationId({ targetApplication: [{ _id: 'a' }] }, 'targetApplication'), 'a')
  assert.equal(links.relationId({}, 'targetApplication'), '')
  assert.match(links.route('product', 'a&b'), /id=a%26b$/)
})

test('native search refreshes after loading cloud relations and opens cloud details',async t=>{
 const user={role:'certified'}
 let page, url
 global.Page=p=>{page=p}
 global.wx={getStorageSync:()=>user,navigateTo:r=>{url=r.url}}
 t.mock.method(links,'searchCatalog',async()=>({
  PRODUCTS:[{name:'HA1460',id:'p',cloudId:'p',access:'registered',recordCode:'ITW-P-0001'}],
  APPS:[{name:'电子油泵',id:'pump',cloudId:'pump',targetProduct:'p',access:'certified',relatedProductCodes:['ITW-P-0001']}]
 }))
 require('../pages/search/search')
 page.setData=data=>Object.assign(page.data,data)
 const ready=page.onShow()
 page.search('1460')
 await ready
 const matched=page.data.groups[1].list.filter(r=>r.title==='电子油泵')
 assert.equal(matched.length,1)
 page.open({currentTarget:{dataset:{i:1,j:page.data.groups[1].list.indexOf(matched[0])}}})
 assert.equal(url,'/pages/app-detail/app-detail?cloud=1&id=pump')
 page.search('电子油泵')
 const products=page.data.groups[0].list
 assert.equal(products.filter(r=>r.title==='HA1460').length,1)
 page.open({currentTarget:{dataset:{i:0,j:products.findIndex(r=>r.title==='HA1460')}}})
 assert.equal(url,'/pages/product-detail/product-detail?cloud=1&id=p')
})

test('native CloudBase photos, image files and PDF open in viewers and respect membership',async()=>{
 let page,photo,doc,downloads=0
 const user={role:'certified'}
 global.Page=p=>{page=p}
 global.wx={getStorageSync:()=>user,previewImage:p=>{photo=p},showLoading(){},hideLoading(){},
  showToast:()=>assert.fail('unexpected error'),openDocument:p=>{doc=p},cloud:{downloadFile:async({fileID})=>{
    downloads++;assert.equal(fileID,'cloud://test/doc.pdf');return {tempFilePath:'wxfile://tmp'}
  }}}
 require('../pages/app-detail/app-detail')
 const images=['https://test/a.png','https://test/b.png']
 page.data={cloudMode:true,cloudItem:{access:'certified',images}}
 const tap=dataset=>({currentTarget:{dataset}})
 page.previewImage(tap({url:images[1],group:'images'}))
 assert.equal(photo.current,images[1]);assert.deepEqual(photo.urls,images)
 await page.openDocument(tap({url:'https://test/pic.JPG?sign=123'}))
 assert.equal(photo.current,'https://test/pic.JPG?sign=123')
 const pdf=tap({fileId:'cloud://test/doc.pdf',type:'pdf'})
 await page.openDocument(pdf)
 assert.deepEqual(doc,{filePath:'wxfile://tmp',fileType:'pdf',showMenu:false})
 user.role='guest'
 await page.openDocument(pdf)
 assert.equal(downloads,1)
})

test('attachment names follow explicit metadata, safe path and signed response filenames',()=>{
  const {collect,label,fromURL}=require('../utils/attachment-names')
  const fileID='cloud://test/00000000000000000000000000000000.pdf'
  const files=collect([fileID,JSON.stringify({value:[{fileID,fileName:'产品手册.pdf'}]}),
    {url:'https://test/upload/%E5%9B%BE%20A.JPG?sign=secret'},
    {cloudPath:'old/path',tempFileURL:'https://test/signed',name:'上传名称.mp4'},
    'javascript:example','https://test/other/1731544401298_文档.pdf'])
  assert.deepEqual(files.map(f=>label(f)),['产品手册.pdf','图 A.JPG','上传名称.mp4','文档.pdf'])
  assert.equal(fromURL(fileID),'')
  assert.equal(label({id:fileID},'https://test/download?sign=secret&response-content-disposition=attachment%3B%20filename%3D%22hello.pdf%22'),'hello.pdf')
  assert.equal(label({id:fileID},'https://test/download?sign=secret',{fileName:'源文件.pdf'}),'源文件.pdf')
})
