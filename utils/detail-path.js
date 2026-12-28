// Targets use catalog identifiers, never the visual position of a tab.
function detailPath(page, item = {}) {
  const path = [{ label:'首页', page:'index', q:{} }]
  const add = (label, page, q = {}) => { if (label) path.push({ label, page, q }) }
  const {ind, sub, brandName, brand, series} = item
  const industryId = ind && ind.id
  const category = sub && {id:sub.id, name:sub.name}
  if (page === 'app-detail') {
    add('应用库', 'apps')
    if (industryId) {
      add(ind.name, 'apps', {industryId})
      if (category) add(category.name, 'apps', {industryId, category})
    }
  } else if (page === 'product-detail') {
    add('产品库', 'products')
    if (brandName) {
      add(brandName, 'products', {brand, brandName})
      add(series, 'products', {brand, brandName, series})
    }
  } else {
    add('专属知识库', 'kb')
    if (page === 'kb-article') add('公司介绍', 'kb-company')
    if (['kb-list','kb-video','kb-doc'].includes(page)) add('产品培训', 'kb-training')
    if (page === 'kb-video' || page === 'kb-doc') {
      const type = page === 'kb-video' ? 'video' : 'doc'
      add(type === 'doc' ? '文档' : '视频', 'kb-list', { type })
      if (industryId) add(category && !item.allSubs ? category.name : ind.name, 'kb-list',
        { type, industryId, category: item.allSubs ? null : category })
    }
  }
  return path
}

if (typeof module !== 'undefined' && module.exports) module.exports = detailPath
else window.itwDetailPath = detailPath
