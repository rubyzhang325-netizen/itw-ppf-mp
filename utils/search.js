// 仅索引页面文字和资源名称，不递归读取附件、链接、云存储 ID 或外部网页。
function text(value) {
 if(Array.isArray(value))return value.map(text).join(' ')
 return typeof value==='string' || typeof value==='number' ? String(value) : ''
}
function normalize(value) {
 return text(value).replace(/<[^>]*>/g,' ').toLowerCase()
  .replace(/新能源汽车动力电池|新能源动力电池/g,'新能源电池').replace(/\s+/g,' ').trim()
}
function matches(keyword,values) {
 const q=normalize(keyword), hay=normalize(values)
 return !!q && q.split(' ').every(t=>hay.includes(t))
}

const visible = item => item && item.visible!==false
const allowed = () => true
function productKeys(p) {
 return [p.name,p.code,p.recordCode,(p.skus||[]).map(s=>s.code)]
}
function productText(p,brand={},can=allowed) {
 const titles=[p.videos,p.additionalVideos,p.resources].flat().filter(r=>visible(r)&&can(r.access)).map(r=>r.title)
 return [productKeys(p),p.brandName,p.brandCn,brand.name,brand.cn,brand.intro,p.series,
  p.intro,p.usage,p.description,p.content,p.markets,p.fields,p.applicationFields,
  (p.skus||[]).map(s=>s.size),p.isNew?'新品':'',titles]
}
function context(data,x) {
 const ind=x.ind||(data.INDUSTRIES||[]).find(i=>i.id===x.industryId)
 const sub=x.sub||ind?.subs?.find(s=>s.id===x.subId)
 return [ind?.name,sub?.name].filter(Boolean).join(' > ')
}
function appResources(a,can) {
 if(!can(a.access))return []
 const rows=a.resources||[]
 const articles=rows.some(r=>r.kind==='article')?[]:(a.articles||[]).map(r=>
   typeof r==='string'?{kind:'article',title:r}:{...r,kind:'article'})
 const uploads=(files,kind)=>(files||[]).filter(visible).map(f=>({kind,title:f.name||f.title,access:f.access}))
 return rows.concat(articles,uploads(a.videos,'video'),uploads(a.attachmentVideos,'video'),
  uploads(a.attachmentFiles,'document')).filter(r=>visible(r)&&can(r.access))
}

// 两个搜索入口使用同一份关联。只遍历直接关系，不能经由共同产品把其他应用也带进来。
function catalogMatches(data,keyword,can=allowed) {
 const q=normalize(keyword)
 if(!q)return {products:[],apps:[]}
 const terms=q.split(' ')
 const hit=hay=>terms.every(t=>hay.includes(t))
 const brands=new Map((data.BRANDS||[]).map(b=>[b.id,b]))
 const byId=new Map(), byCode=new Map(), byApp=new Map()
 function index(map,key,row){
  if(!key)return
  if(!map.has(key))map.set(key,[])
  map.get(key).push(row)
 }
 const products=(data.PRODUCTS||[]).filter(visible).map(p=>{
  const open=can(p.access), keys=normalize(productKeys(p))
  const hay=open?normalize(productText(p,brands.get(p.brand),can)):keys
  const row={item:p,hay,primary:hit(keys),direct:hit(hay),linked:false}
  if(open && p.cloudId){
   index(byId,p.cloudId,row)
   index(byCode,normalize(p.recordCode||p.id),row)
   index(byApp,p.targetApplication,row)
  }
  return row
 })
 // 当数字或型号能直接定位产品时，正文顺带提及该型号的其他产品不扩展关联。
 const modelMatch=/\d/.test(q) && products.some(p=>p.primary && can(p.item.access))
 const applications=(data.APPS||[]).filter(visible)
 const appNames=new Map(applications.filter(a=>a.cloudId && can(a.access)).map(a=>[a.cloudId,a.name]))
 const apps=applications.map(a=>{
  const sub=context(data,a), resources=appResources(a,can)
  const details=can(a.access)?[a.desc,a.description,a.summary,a.content,
   resources.map(r=>[r.title,r.summary,r.content])]:[]
  const hay=normalize([sub,a.sub?.desc,a.name,a.publicSummary,details])
  const row={item:a,sub,resources,hay,primary:hit(normalize(a.name)),direct:hit(hay),linked:false}
  if(!can(a.access))return row
  // 相关应用名称出现在本页，但不传递对方的其他关联。
  if(a.targetApplication && hit(normalize(appNames.get(a.targetApplication))))row.linked=true
  const neighbours=new Set([...(byId.get(a.targetProduct)||[]),...(byApp.get(a.cloudId)||[])])
  for(const code of a.relatedProductCodes||[]){
   for(const p of byCode.get(normalize(code))||[])neighbours.add(p)
  }
  for(const p of neighbours){
   const combined=!row.direct && !p.direct && terms.length>1 && terms.every(t=>hay.includes(t)||p.hay.includes(t))
   if(row.direct || combined){
    p.linked=true
    if(row.primary && p.item.cloudId===a.targetProduct)p.mainLink=true
   }
   if((p.direct && (!modelMatch || p.primary)) || combined)row.linked=true
  }
  return row
 })
 // 直接命中名称或型号优先。同一记录通过多种方式命中也只出现一次。
 const rank=r=>r.primary?0:r.mainLink?1:r.direct?2:3
 const ordered=rows=>rows.filter(r=>r.direct||r.linked).sort((a,b)=>rank(a)-rank(b))
 return {products:ordered(products).map(r=>r.item),apps:ordered(apps)}
}

function search(data,keyword,can=allowed) {
 const groups=['产品','应用方案','推文','视频','文档','知识库'].map(name=>({name,list:[]}))
 const level={public:0,registered:1,certified:2,staff:3}
 const stricter=(a,b)=>(level[a||'public']||0)>=(level[b||'public']||0)?a||'public':b
 const push=(type,item,title,sub,page,id,access)=>groups[type].list.push({title,sub,page,id:id||item.id,access:access||item.access||'public'})
 const add=(type,item,values,...args)=>{if(visible(item)&&can(item.access)&&matches(keyword,values))push(type,item,...args)}
 const {products,apps}=catalogMatches(data,keyword,can)
 for(const p of products)push(0,p,p.name,[p.brandName,p.series].filter(Boolean).join(' > '),'product-detail')
 for(const {item:a,sub,resources} of apps){
  push(1,a,a.name,sub,'app-detail')
  for(const r of resources){
   const type=r.kind==='article'?2:r.kind==='video'?3:['document','doc','pdf','single_page','ach'].includes(r.kind)?4:null
   if(type!==null && r.title)add(type,r,[sub,r.title,r.summary,r.content],r.title,sub,'app-detail',a.id,stricter(a.access,r.access))
  }
 }
 for(const v of data.VIDEOS||[])add(3,v,[context(data,v),v.title,v.kind,v.caption,v.desc,v.summary,v.content],v.title,context(data,v),'kb-video')
 for(const d of data.DOCS||[])add(4,d,[context(data,d),d.title,d.docType,d.caption,d.summary,d.description,d.content],d.title,context(data,d),'kb-doc')
 for(const c of data.COMPANY||[])add(5,c,['公司介绍',c.title,c.summary,c.content],c.title,'公司介绍','kb-article')
 for(const f of data.FAQ||[])add(5,f,[f.category,f.q,f.a],f.q,f.category,'faq')
 return groups.map(g=>({...g,count:g.list.length}))
}
module.exports={search,matches,productText,catalogMatches}
