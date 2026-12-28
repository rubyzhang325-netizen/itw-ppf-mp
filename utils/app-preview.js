// 公开摘要单独配置，不截取受限正文作为游客预览。
function summary(app, context='') {
 const plain=String(app.publicSummary||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim()
 return plain ? plain.slice(0,120)+(plain.length>120?'…':'') : (context ? context+'相关应用。' : '')+'浏览应用概览，认证后查看完整方案和相关资料。'
}
function gate(user,access='certified') {
 if(user.role==='guest')return {title:'想了解这个应用的解决方案？',text:'注册会员，继续探索应用库。完整方案、视频和文档需完成身份认证后查看。',button:'注册会员',role:'member'}
 if(access==='staff')return {title:'此资料仅供 ITW PPF 员工查看',text:'请使用员工身份完成验证。',button:'员工身份验证',role:'staff'}
 if(user.certStatus==='pending')return {title:'认证申请审核中',text:'审核期间可继续浏览公开概览，通过后即可查看完整方案和资料。',button:'查看认证状态',page:'member'}
 return {title:'认证后查看完整应用方案',text:'你已注册会员。完成身份认证后，可查看此应用的详细方案、视频和文档。',button:'申请身份认证',role:'certified'}
}

// 仅应用库使用这个视图。知识库、咨询表单和本地应用仍按原有 ID 关联。
const industryIds = {
  transportation: 'traffic', electronics: 'electronics', automotive: 'auto',
  heavy_industry: 'heavy', fluids: 'fluid', wind_energy: 'wind', marine: 'marine'
}
function libraryOrder(local, catalog) {
  if (!catalog) {
    const defaults = {
      traffic: ['汽车电子', '新能源动力电池', '乘用车'],
      electronics: ['笔记本电脑/台式机', '智能穿戴', '智能手机']
    }
    return local.map(ind => {
      const names = defaults[ind.id] || []
      const rank = sub => names.includes(sub.name) ? names.indexOf(sub.name) : names.length
      return { ...ind, subs: ind.subs.slice().sort((a,b) => rank(a) - rank(b)) }
    })
  }
  const ordered = rows => rows.filter(r => r.visible !== false)
    .sort((a,b) => (Number(a.sort) || 0) - (Number(b.sort) || 0))
  const categories = ordered(catalog.categories)
  return ordered(catalog.industries).map(row => {
    const id = industryIds[row.code] || row.code || row._id
    const original = local.find(i => i.id === id || i._cloudId === row._id)
    const subs = categories.filter(c => c.industryId ? c.industryId === row._id :
      (c.code || '').startsWith(id + '_') || original?.subs.some(s => s._cloudId === c._id))
      .map(c => {
        // 网页中的应用按分类对象引用筛选，小程序本地应用按原始分类 ID 筛选。
        const existing = original?.subs.find(s => s._cloudId === c._id) ||
          original?.subs.find(s => s.id === c.code || s.name === c.name)
        return existing || { id: c.code || c._id, name: c.name, desc: c.description || '' }
      })
    return { id, name: row.name || original?.name || id, subs }
  })
}

// 用户在加载期间已手动选择时，继续显示同一分类。普通入口始终取排序后的第一项。
function position(industries, industryId, category) {
  const ind = Math.max(0, industries.findIndex(i => i.id === industryId))
  const subs = industries[ind]?.subs || []
  const sub = category && industries[ind]?.id === industryId ?
    Math.max(0, subs.findIndex(s => s.id === category.id || s.name === category.name)) : 0
  return { ind, sub }
}
module.exports={summary,gate,industryIds,libraryOrder,position}
