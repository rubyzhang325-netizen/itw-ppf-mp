// Shared by the WeChat client and the public preview. Do not persist temporary links.
;(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory()
  else root.itwKnowledge = factory()
})(typeof window === 'object' ? window : this, function () {
  const labels = {company:'公司介绍',video:'视频',sop:'视频',vr:'视频',manual:'手册',sheet:'单页',ach:'ACH',other:'其他文档'}
  const empty = () => ({COMPANY:[],VIDEOS:[],DOCS:[],industries:[],backgrounds:{}})
  const https = value => typeof value==='string' && /^https:\/\/[a-z0-9.-]+(?::\d+)?\/[^\s"'<>\\]*$/i.test(value) ? value : ''
  const escape = s => s.replace(/[<>"']/g, c=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
  function article(raw) {
    // Rebuild a small set of formatting tags. Never pass through attributes or embeds.
    return String(raw || '').split(/(<[^>]*>)/g).map(token=>{
      if (/^<\/?(?:p|div|h[1-6]|b|strong|em|u|i|ol|ul|li|blockquote|span|br|hr)\b/i.test(token))
        return token.match(/^<\/?[a-z0-9]+/i)[0].toLowerCase()+'>'
      if (/^<img\b/i.test(token)) {
        const m=token.match(/\ssrc\s*=\s*["']([^'"]+)["']/i)
        const src=m&&https(m[1].replace(/&amp;/g,'&'))
        if(src) return '<img style="max-width:100%;height:auto" src="'+src.replace(/&/g,'&amp;')+'">'
      }
      return /^<[^>]*>$/.test(token) ? '' : escape(token).replace(/\r?\n/g,'<br>')
    }).join('')
  }
  function normalize(industries, rows) {
    const data=empty(), ids=new Set()
    data.industries=industries
    for(const row of rows.sort((a,b)=>a.sort-b.sort)){
      if(row.kind==='picture'){
        const slot=String(row.title||'').replace(/\s+/g,'').replace(/背景图(?:片)?$/,'')
        const src=https(row.cover)
        if(src && ['公司介绍','产品培训','视频类','文档类'].includes(slot) && !data.backgrounds[slot]) data.backgrounds[slot]=src
        continue
      }
      if(!/^[a-z0-9_-]+$/i.test(row.id||'') || ids.has(row.id) || !row.title || !Object.prototype.hasOwnProperty.call(labels,row.kind)) continue
      const ind=industries.find(i=>i.id===row.industryId)
      const sub=ind && ind.subs.find(s=>s.id===row.subId)
      const group=row.kind==='company'?'COMPANY':['video','sop','vr'].includes(row.kind)?'VIDEOS':'DOCS'
      if(group!=='COMPANY' && (!ind || (row.subId && !sub))) continue
      const html=article(row.body)
      const content=html.replace(/<[^>]+>|&nbsp;/g,' ').replace(/\s+/g,' ').trim()
      const file=https(row.file), ext=(file.split(/[?#]/)[0].match(/\.([a-z0-9]{2,5})$/i)||[])[1]||''
      const kind=labels[row.kind]
      ids.add(row.id)
      data[group].push({id:row.id,title:row.title,kind,docType:kind,ind,sub,allSubs:!sub,
        html,content,summary:content.slice(0,70),file,ext:ext.toLowerCase(),cover:https(row.cover),access:'certified'})
    }
    return data
  }
  async function load(client,web=false) {
    let industries
    const rows=[]
    for(let page=0;;page++){
      const response=await client.callFunction({name:'getKnowledge',data:{page},...(web?{parse:true}:{})})
      let result=response.result || response.data || response
      if(typeof result==='string') result=JSON.parse(result)
      if(!result.ok || !Array.isArray(result.resources) || !Array.isArray(result.industries)) throw Error('资料暂时无法加载')
      industries=industries||result.industries
      rows.push(...result.resources)
      if(!result.more) return normalize(industries,rows)
      if(page>10000) throw Error('资料分页异常')
    }
  }
  function list(data,type,selection={}) {
    const rows=type==='doc'?data.DOCS:data.VIDEOS
    const industries=[]
    for(const ind of data.industries){
      const here=rows.filter(x=>x.ind.id===ind.id)
      if(!here.length) continue
      const subs=ind.subs.filter(s=>here.some(x=>x.allSubs || x.sub.id===s.id))
      industries.push({...ind,subs:subs.length?subs:[{id:'',name:'行业通用'}]})
    }
    const ind=Math.max(0,industries.findIndex(i=>i.id===selection.industryId))
    const current=industries[ind]
    const sub=current?Math.max(0,current.subs.findIndex(s=>s.id===selection.subId)):0
    const industryId=current && current.id, subId=current && current.subs[sub].id
    const items=rows.filter(x=>x.ind.id===industryId && (x.allSubs || x.sub.id===subId))
    return {industries,ind,sub,items,industryId,subId}
  }
  // Refresh images when re-entering a page. Never persist a signed URL in favorites or device storage.
  async function showBackgrounds(page) {
    const request=page.coverRequest={}
    page.setData({backgrounds:{}})
    if (!wx.cloud?.callFunction || !page.data.certified) return
    try {
      const {backgrounds}=await load(wx.cloud)
      if(request===page.coverRequest && page.data.certified) page.setData({backgrounds})
    } catch (_) { /* Keep the default gradient if images are not available. */ }
  }
  return {empty,normalize,load,list,showBackgrounds}
})
