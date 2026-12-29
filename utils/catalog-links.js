const {key:brandKey} = require('./display-content')
const auth = require('./auth')

const MODELS = {
  industry: { name: 'industries' },
  category: { name: 'application_categories' },
  app: { name: 'applications', access: 'accessLevel', targets: { targetApplication: 'app', targetProduct: 'product' } },
  product: { name: 'product', access: 'accessScope', targets: { targetApplication: 'app' } }
}

const ACCESS = { public: 'public', guest: 'public', member: 'registered', registered: 'registered', certified: 'certified', staff: 'staff' }

let client
function models() {
  if (!wx.cloud) return null
  if (!client) {
    const { init } = require('@cloudbase/wx-cloud-client-sdk')
    client = init(wx.cloud)
  }
  return client.models
}

function relationId(row, field) {
  const raw = row[field]
  const value = Array.isArray(raw) ? raw[0] : raw
  const id = typeof value === 'string' ? value : value && (value._id || value.id)
  const linked = row['@' + field]
  const resolved = id || (linked && linked.v1 && linked.v1.record && linked.v1.record._id)
  return typeof resolved === 'string' ? resolved.trim() : ''
}

function route(type, id) {
  const page = type === 'app' ? 'app-detail' : 'product-detail'
  return '/pages/' + page + '/' + page + '?cloud=1&id=' + encodeURIComponent(id)
}

function fields(type, includeTargets) {
  const config = MODELS[type]
  const select = { _id: true, name: true, visible: true, [config.access]: true }
  if (includeTargets) {
    if (type === 'app') select.relatedProductCodes = true
    Object.keys(config.targets).forEach(field => { select[field] = { _id: true } })
  }
  return select
}

function entry(type, row) {
  if (!row || !row._id || !row.name || row.visible === false) return null
  const level = row[MODELS[type].access]
  const key = level && typeof level === 'object' ? level.value || level.key : level
  const access = Object.prototype.hasOwnProperty.call(ACCESS, key) ? ACCESS[key] : 'certified'
  return { id: row._id, name: row.name, access, url: route(type, row._id) }
}

async function getRow(type, id, includeTargets) {
  const api = models()
  if (!api || !id) return null
  const { data, error } = await api[MODELS[type].name].get({
    filter: { where: { _id: { $eq: id } } },
    select: {
      ...fields(type, includeTargets),
      ...(includeTargets ? (type === 'app' ? {applicationCategory:{_id:true}} : {brand:true,series:true}) : {})
    }
  })
  if (error) throw error
  return data
}

function relatedCodes(row) {
  return String(row.relatedProductCodes || '').split(/[\r\n,，;；]+/).map(s => s.trim()).filter(Boolean)
}

async function secondaryProducts(row) {
  const codes = new Set(relatedCodes(row))
  if (!codes.size) return []
  const primary = relationId(row, 'targetProduct')
  const products = await listRecords('product', { ...fields('product', false), code: true, sort: true })
  return products.filter(p => p._id !== primary && codes.has(p.code))
    .sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0))
    .map(p => entry('product', p))
    .filter(item => item && auth.can(item.access))
    .map(item => ({ ...item, label: '产品' }))
}

const attachmentNames = require('./attachment-names')

// 详情页单独读取附件，媒体字段或临时地址不可用时仍保留已有的关联链接。
async function applicationMedia(item) {
  if (!auth.can('certified') || !auth.can(item.access)) return {}
  const api = models()
  const { data, error } = await api.applications.get({
    filter: { where: { _id: { $eq: item.id } } }, select: { videoFile: true, attachmentVideos: true, attachmentImages: true, attachmentFiles: true, mainImage: true }
  })
  if (error) throw error
  const valid = values => attachmentNames.collect(values).filter(f=>/^(cloud|https):\/\//i.test(f.id))
  const sources = valid([data?.attachmentVideos, data?.videoFile])
  const images = valid(data?.attachmentImages)
  const documents = valid(data?.attachmentFiles)
  const cover = valid(data?.mainImage)[0]
  const ids = [...new Set([...sources,...images,...documents,cover].filter(f=>f?.id.startsWith('cloud://')).map(f=>f.id))]
  const urls = new Map()
  for (let start = 0; start < ids.length; start += 50) {
    try {
      const result = await wx.cloud.getTempFileURL({ fileList: ids.slice(start, start + 50) })
      for (const file of result.fileList || []) {
        const url = file.tempFileURL || file.download_url || file.url
        if (/^https:\/\//i.test(url)) urls.set(file.fileID || file.fileId, {...file,url})
      }
    } catch (_) { /* 保留其他已解析的附件。 */ }
  }
  const resolve = f => {
    if (!f) return ''
    return urls.get(f.id)?.url || [f.id,f.backup].find(url=>/^https:\/\//i.test(url)) || ''
  }
  const titleOf = f => attachmentNames.label(f,resolve(f),urls.get(f.id))
  const clips = sources.map((f,i) => ({
    id:'attachment-' + i, title:titleOf(f) || '应用视频 ' + (i+1), src:resolve(f)
  }))
  const videos = clips.filter(v => v.src)
  return {
    videos, videoError: videos.length !== sources.length,
    unavailableVideos: clips.filter(v => !v.src).map(v => v.title),
    cover: resolve(cover),
    images: images.map(resolve).filter(Boolean),
    imageError: images.some(f => !resolve(f)),
    documents: documents.map((f,i) => {
      const title = titleOf(f) || '应用文件 ' + (i+1)
      const ext = name => name.match(/\.([a-z0-9]{1,8})$/i)?.[1] || ''
      const type = (ext(title) || ext(f.id.split(/[?#]/)[0])).toLowerCase()
      return {
        id:'file-' + i, title, url:resolve(f), type, badge:type.toUpperCase() || '文件',
        fileID:f.id.startsWith('cloud://') ? f.id : ''
      }
    })
  }
}

async function pathFor(type, row) {
  if (type === 'product') return { brandName:row.brand || '', series:row.series || '' }
  const categoryId = relationId(row, 'applicationCategory')
  if (!categoryId) return {}
  const catalog = await libraryCatalog()
  const cat = catalog.categories.find(c => c._id === categoryId && c.visible !== false)
  if (!cat) return {}
  const {libraryOrder} = require('./app-preview')
  const industry = libraryOrder([],catalog).find(i => i.subs.some(s => s.id === (cat.code || cat._id)))
  return industry ? {
    ind:{id:industry.id, name:industry.name},
    sub:{id:cat.code || cat._id, name:cat.name}
  } : {}
}

async function detail(type, id) {
  const row = await getRow(type, id, true)
  const item = entry(type, row)
  if (!item || !auth.can(item.access)) return item

  const path = pathFor(type,row).catch(() => ({}))
  const attachments = type === 'app' ? applicationMedia(item).catch(() => ({attachmentError:true})) : null
  const destinations = Object.entries(MODELS[type].targets).map(async ([field, targetType]) => {
    const targetId = relationId(row, field)
    if (!targetId || (targetType === type && targetId === id)) return null
    const target = entry(targetType, await getRow(targetType, targetId, false))
    if (!target || !auth.can(target.access)) return null
    return { ...target, label: targetType === 'app' ? '应用' : '产品' }
  })
  // allSettled 保持输入顺序，主产品始终在按编码补充的产品之前。
  if (type === 'app') destinations.push(secondaryProducts(row))
  item.links = (await Promise.allSettled(destinations)).flatMap(result =>
    result.status === 'fulfilled' && result.value ? result.value : []
  )
  Object.assign(item, await path)
  if (attachments) {
    const result = await attachments
    if (auth.can('certified') && auth.can(item.access)) Object.assign(item, result)
  }
  return item
}

async function listRecords(type, select) {
  const api = models()
  if (!api) return []
  const entries = []
  const pageSize = 100
  for (let pageNumber = 1; ; pageNumber++) {
    const { data, error } = await api[MODELS[type].name].list({
      select,
      filter: { where: {} },
      orderBy: [{ _id: 'asc' }],
      pageNumber,
      pageSize
    })
    if (error) throw error
    const rows = (data && data.records) || []
    entries.push(...rows)
    if (rows.length < pageSize) return entries
  }
}

async function libraryCatalog() {
  if (!models()) return null
  const fields = { _id: true, code: true, name: true, sort: true, visible: true }
  const [industries, categories] = await Promise.all([
    listRecords('industry', fields),
    listRecords('category', { ...fields, description: true, industry: { _id: true } })
  ])
  return { industries, categories: categories.map(c => ({ ...c, industryId: relationId(c, 'industry') })) }
}

// A CloudBase brand can contain series not present in the packaged catalog.
async function brandProducts(name) {
  const rows = await listRecords('product', {...fields('product',false), brand:true, series:true})
  return rows.flatMap(row => {
    if (brandKey(row.brand) !== brandKey(name)) return []
    const item = entry('product',row)
    return item && auth.can(item.access) ? [{...item,series:row.series || ''}] : []
  })
}

async function sources(type) {
  const rows = await listRecords(type, fields(type, true))
  return rows.filter(row => Object.entries(MODELS[type].targets).some(([field, targetType]) => {
    const id = relationId(row, field)
    return id && (targetType !== type || id !== row._id)
  })).map(row => entry(type, row)).filter(item => item && auth.can(item.access))
}

// 只读取搜索和跳转需要的字段，详情仍由 showDetail 按当前身份检查。
async function searchCatalog() {
  const [products, apps] = await Promise.all([
    listRecords('product', { ...fields('product', true), code: true, brand: true, series: true }),
    listRecords('app', { ...fields('app', false), targetProduct: { _id: true }, relatedProductCodes: true })
  ])
  function visible(type, rows, extra) {
    return rows.flatMap(row => {
      const item = entry(type, row)
      if (!item || !auth.can(item.access)) return []
      return [{ ...item, cloudId: item.id, ...extra(row) }]
    })
  }
  return {
    PRODUCTS: visible('product', products, row => ({
      recordCode: row.code, brandName: row.brand, series: row.series,
      targetApplication: relationId(row, 'targetApplication')
    })),
    APPS: visible('app', apps, row => ({
      targetProduct: relationId(row, 'targetProduct'),
      relatedProductCodes: relatedCodes(row)
    }))
  }
}

async function showDetail(page, type, id) {
  const request = {}
  page.catalogRequest = request
  page.setData({ cloudMode: true, cloudItem: null, cloudLoading: true, cloudError: '', lock: null })
  try {
    const item = await detail(type, id)
    if (page.catalogRequest !== request) return
    const lock = item ? auth.lockFor(item.access) : null
    page.setData({
      cloudItem: lock ? null : item,
      cloudLoading: false,
      lock,
      cloudError: item ? '' : '该记录已下架或不存在'
    })
  } catch (error) {
    if (page.catalogRequest === request) page.setData({ cloudLoading: false, cloudError: '暂时无法读取记录，请稍后重试' })
  }
}

async function showSources(page, type) {
  const request = {}
  page.catalogRequest = request
  page.setData({ cloudSources: [] })
  if (!auth.can('registered')) return
  try {
    const items = await sources(type)
    if (page.catalogRequest === request && auth.can('registered')) page.setData({ cloudSources: items })
  } catch (error) {
    // The existing catalog remains usable when the CloudBase model is unavailable.
  }
}

module.exports = { relationId, route, showDetail, showSources, brandProducts, searchCatalog, libraryCatalog }
