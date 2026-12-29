// Only the platform supplies the identity. The web demo may request public examples only.
const appId = 'wxaa42ca0347bd2f04'
const kinds = ['company','video','picture','sop','vr','manual','sheet','ach','other']
function value(x) {
  if (Array.isArray(x)) return value(x[0])
  if (x && typeof x === 'object') return value(x._id || x.fileID || x.fileId || x.value || x.url || x.src || x.key)
  if (typeof x !== 'string') return ''
  if (/^\s*[\[{]/.test(x)) { try { return value(JSON.parse(x)) } catch (_) { return '' } }
  return x.trim()
}
function ref(x,key) { return value(x[key]) || value(x['@'+key]?.v1?.record) }
const active = r => r.visible !== false
const byOrder = (a,b) => (Number(a.sort)||0) - (Number(b.sort)||0)
async function read(cloud, client, request={}) {
  const db = cloud.database()
  const audience = ['demo']
  if (client.APPID === appId && client.OPENID) {
    const members = await db.collection('users').where({openid:client.OPENID}).limit(2).get()
    const user = members.data.length===1 && members.data[0]
    if (user && active(user) && user.disabled!==true && ['certified','staff'].includes(value(user.role))) {
      audience.push('certified')
      if (value(user.role)==='staff') audience.push('staff')
    }
  }
  const fetchAll = async name => {
    const all = []
    for (let skip=0; ; skip+=100) {
      const {data} = await db.collection(name).orderBy('_id','asc').skip(skip).limit(100).get()
      all.push(...data.filter(active))
      if (data.length<100) return all.sort(byOrder)
    }
  }
  const page = Number.isSafeInteger(request.page) && request.page>0 ? request.page : 0
  const size = 12
  const [inds,cats,result] = await Promise.all([
    fetchAll('industries'),fetchAll('application_categories'),
    db.collection('kb_resources').where({audience:db.command.in(audience)})
      .orderBy('_id','asc').skip(page*size).limit(size+1).get()
  ])
  const industries = inds.map(i=>({id:i._id,name:i.name,subs:cats.filter(c=>ref(c,'industry')===i._id).map(c=>({id:c._id,name:c.name}))}))
  const resources = []
  for (const row of result.data.slice(0,size)) {
    const kind=value(row.kind), scope=value(row.audience), title=value(row.title)
    if (!active(row)||!audience.includes(scope)||!kinds.includes(kind)||!title) continue
    // Backgrounds use the existing picture category and cover upload. They carry no article or training data.
    if (kind==='picture') {
      const slot = title.replace(/\s+/g,'').replace(/背景图(?:片)?$/,'')
      const cover = value(row.cover)
      if (cover && ['公司介绍','产品培训','视频类','文档类'].includes(slot)) {
        resources.push({id:row._id,title:slot,kind,cover,body:'',file:'',sort:Number(row.sort)||0})
      }
      continue
    }
    const subId=ref(row,'category'), industryId=ref(row,'industry')
    const ind=industries.find(i=>i.id===industryId || (!industryId&&i.subs.some(c=>c.id===subId)))
    if (kind!=='company' && (!ind || (subId&&!ind.subs.some(c=>c.id===subId)))) continue
    const body=typeof row.body==='string'?row.body:''
    const file=value(row.file),cover=value(row.cover)
    if (kind!=='company' && !file) continue
    resources.push({id:row._id,title,kind,body,file,cover,industryId:ind?.id||'',subId,sort:Number(row.sort)||0})
  }
  const files = new Set()
  for (const r of resources) {
    for (const url of [r.file,r.cover,...(r.body.match(/cloud:\/\/[^"'<>\s]+/g)||[])]) {
      if (url.startsWith('cloud://')) files.add(url)
    }
  }
  const links = new Map(), ids=Array.from(files)
  for (let i=0;i<ids.length;i+=50) {
    const result=await cloud.getTempFileURL({fileList:ids.slice(i,i+50)})
    for (const f of result.fileList||[]) if (f.tempFileURL) links.set(f.fileID,f.tempFileURL)
  }
  const url = id=>/^https:\/\//i.test(id)?id:links.get(id)||''
  for (const r of resources) {
    r.file=url(r.file)
    r.cover=url(r.cover)
    r.body=r.body.replace(/cloud:\/\/[^"'<>\s]+/g,url)
  }
  return {ok:true,industries,resources,more:result.data.length>size}
}
exports.read = read
exports.main = async event=>{
  const cloud = require('wx-server-sdk')
  cloud.init({env:cloud.DYNAMIC_CURRENT_ENV})
  try { return await read(cloud,cloud.getWXContext()||{},event||{}) }
  catch (error) {
    console.error('knowledge',error.errCode || error.code || error.name)
    return {ok:false,message:'资料暂时无法加载，请稍后重试'}
  }
}
