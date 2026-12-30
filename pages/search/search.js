const auth = require('../../utils/auth')
const mock = require('../../utils/mock')
const engine = require('../../utils/search')
const catalog = require('../../utils/catalog-links')
const knowledge=require('../../utils/knowledge')
const LIMIT=20
Page({
 data:{keyword:'',groups:[],total:0,hots:['Devcon','得复康','新能源电池','风能','手册'],lock:null},
 onInput(e){this.search(e.detail.value.trim())},
 useHot(e){this.search(e.currentTarget.dataset.k)},
 async onShow(){
  const request=this.request={}
  this.catalog=null
  this.library=knowledge.empty()
  if(auth.can('certified') && wx.cloud?.callFunction) knowledge.load(wx.cloud).then(data=>{
   if(this.request!==request || !auth.can('certified'))return
   this.library=data
   if(this.data.keyword)this.search(this.data.keyword)
  }).catch(()=>{
   if(this.request===request && this.data.keyword) wx.showToast({title:'知识库暂不可用',icon:'none'})
  })
  if(this.data.keyword)this.search(this.data.keyword)
  try {
   const records=await catalog.searchCatalog()
   if(this.request!==request)return
   this.catalog=records
   if(this.data.keyword)this.search(this.data.keyword)
  } catch(error) {
   if(this.request===request)wx.showToast({title:'云端关联暂不可用，仅搜索本地内容',icon:'none'})
  }
 },
 onHide(){this.request=null;this.library=null;this.results=[];this.setData({groups:[],total:0})},
 onUnload(){this.request=null},
 search(keyword){
  const groups=keyword?engine.search({...mock,...(auth.can('certified') && this.library || knowledge.empty())},keyword,auth.can):[]
  if(keyword && this.catalog){
   const cloud=engine.search(this.catalog,keyword,auth.can)
   for(const [i,type] of ['product','app'].entries()){
    const rows=cloud[i].list.map(r=>({...r,url:catalog.route(type,r.id)}))
    const names=new Set(rows.map(r=>r.title))
    groups[i].list=rows.concat(groups[i].list.filter(r=>!names.has(r.title)))
    groups[i].count=groups[i].list.length
   }
  }
  this.results=groups
  this.setData({keyword,total:groups.reduce((n,g)=>n+g.count,0),groups:groups.map(g=>this.group(g,LIMIT))})
 },
 group(g,n){return {...g,more:g.count>n,list:g.list.slice(0,n).map((r,i)=>({...r,key:g.name+i,locked:!auth.can(r.access),url:r.url||'/pages/'+r.page+'/'+r.page+'?id='+encodeURIComponent(r.id)}))}},
 more(e){const i=Number(e.currentTarget.dataset.i);const groups=this.data.groups.slice();groups[i]=this.group(this.results[i],groups[i].list.length+LIMIT);this.setData({groups})},
 open(e){const {i,j}=e.currentTarget.dataset;const r=this.data.groups[i].list[j];if(r.page!=='app-detail'&&!auth.can(r.access))return this.setData({lock:auth.lockFor(r.access)});wx.navigateTo({url:r.url})},
 closeLock(){this.setData({lock:null})}
})
