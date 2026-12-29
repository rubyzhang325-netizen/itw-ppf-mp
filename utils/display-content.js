// 首页轮播和品牌资料分别加载，避免任一项故障影响原有目录。
;(function (root) {
  const native = typeof module !== 'undefined' && !!module.exports
  const images = native ? require('./home-backgrounds') : root.itwHomeImages
  const clean = value => typeof value === 'string' ? value.trim() : ''
  const key = name => clean(name).toLowerCase().replace(/[\s'’·.\-‐‑–—]/g, '')
  function destination(value) {
    const url = clean(value)
    if (url === '产品库' || url === '应用库') {
      const page = url === '产品库' ? 'products' : 'apps'
      return { type: 'tab', url: '/pages/' + page + '/' + page }
    }
    if (url === '成为经销商') return {type:'page', url:'/pages/dealer/dealer'}
    if (url === '活动专题') return {type:'custom', id:'event2026'}
    if (/^https:\/\/[a-z0-9.-]+(?:[/?#][^\s"<>]*)?$/i.test(url)) {
      return { type: /^https:\/\/mp\.weixin\.qq\.com\//i.test(url) ? 'article' : 'web', url }
    }
    return null
  }

  async function load(client, content) {
    const result = await client.callFunction({name:'getHomeModules',data:{content},...(native ? {} : {parse:true})})
    const raw = result.result ?? result.data ?? result
    const payload = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!payload?.ok || !Array.isArray(payload[content])) throw new Error('无法获取 ' + content)
    const banners = content === 'banners'
    const records = payload[content].filter(b => b && b.visible !== false).map(b => ({
      ...b, backgroundImageFile:banners ? b.image : b.logo
    }))
    const resolved = await images.resolve(records, options => client.getTempFileURL(options), native)
    if (banners) {
      return resolved.map(b => ({
        id:b.id || b._id, title:clean(b.title), sub:clean(b.sub), image:b.backgroundImage,
        imageConfigured:b.imageConfigured, sort:Number(b.sort) || 0, link:destination(b.linkUrl),
        tag: b.linkUrl === '活动专题' ? '活动专题' : destination(b.linkUrl)?.type === 'article' ? '公众号推文' : ''
      })).filter(b => b.title || b.sub || b.image).sort((a,b) => a.sort - b.sort)
    }
    return new Map(resolved.filter(b => key(b.name)).map(b => [key(b.name), {
      intro:clean(b.intro),logo:b.backgroundImage,imageConfigured:b.imageConfigured
    }]))
  }

  function profile(brand, profiles) {
    const match = profiles?.get(key(brand.name)) || profiles?.get(key(brand.id))
    if (!match) return brand
    return { ...brand, intro:match.intro || brand.intro || '', logo:match.logo || brand.logo || '',
      originalLogo:brand.logo || '', remoteProfile:true, remoteLogo:!!match.logo, imageConfigured:match.imageConfigured }
  }
  function withStyle(rows,defaults) {
    return rows.map((b,i) => ({ ...b, bg:defaults[i % defaults.length]?.bg || '#8a1538' }))
  }
  const api = { load, profile, withStyle, destination }
  if (native) module.exports = api
  else root.itwDisplay = api
})(typeof window === 'undefined' ? null : window)
