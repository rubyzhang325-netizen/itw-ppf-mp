const display = require('../../utils/display-content')
const auth = require('../../utils/auth')
const mock = require('../../utils/mock')
const catalogLinks = require('../../utils/catalog-links')
const { matches, productText } = require('../../utils/search')

// 左侧 = 品牌（通到顶部），右侧上方 = 该品牌的产品系列标签（来自 ITW 产品表），下面是品牌介绍卡片和产品
Page({
  data: {
    brands: display.directory(mock.BRANDS), brandIndex: 0, brand: null, series: [], seriesIndex: 0,
    introOpen: false, list: [], keyword: '', results: [], total: 0, lock: null
  },

  onLoad(q) {
    const i = q.brand ? Math.max(0, mock.BRANDS.findIndex(b => b.id === q.brand)) : 0
    this.pickBrand(i)
  },
  brandList() {
    const brands = display.directory(mock.BRANDS, this.profiles)
    if (this.cloudBrand) {
      const name = this.cloudBrand
      const k = display.key(name)
      let brand = brands.find(b => display.key(b.name) === k)
      if (!brand) {
        brand = {id:'cloud-' + k, name, count:0}
        brands.push(brand)
      }
      if (this.cloudRows?.key === k) brand.count = this.cloudRows.rows.length
    }
    return brands
  },
  async onShow() {
    const request = this.profileRequest = {}
    const target = require('../../utils/tab-target').take('products')
    const lock = auth.lockFor('registered')
    this.setData({lock})
    if (target || lock) {
      this.cloudBrand = !lock && target?.brandName && !target.brand ? target.brandName : ''
      this.cloudRows = null
      const brands = this.brandList()
      const i = target ? brands.findIndex(b => b.id === target.brand ||
        display.key(b.name) === display.key(target.brandName)) : 0
      this.setData({brands, keyword:'',results:[],total:0})
      this.pickBrand(Math.max(0,i),target?.series)
    }
    const update = display.load(wx.cloud, 'brands').then(profiles => {
      if (request !== this.profileRequest) return
      this.profiles = profiles
      const brands = this.brandList()
      const i = brands.findIndex(b => b.id === this.data.brand?.id)
      if (i < 0) {
        this.setData({brands})
        this.pickBrand(0)
      } else {
        this.setData({brands, brandIndex:i, brand:display.profile(brands[i],profiles)})
      }
    }).catch(() => console.warn('品牌资料未能更新'))
    const listing = this.cloudBrand && !lock
      ? this.loadBrand(target?.series || this.data.series[this.data.seriesIndex])
      : catalogLinks.showSources(this, 'product')
    await Promise.all([update, listing])
  },

  async loadBrand(selectedSeries) {
    const request = this.catalogRequest = {}
    const name = this.cloudBrand
    const key = display.key(name)
    this.cloudRows = null
    this.setData({cloudSources:[], list:[], series:[]})
    try {
      const rows = await catalogLinks.brandProducts(name)
      if (request !== this.catalogRequest || !auth.can('registered')) return
      this.cloudRows = {key,rows}
      const brands = this.brandList()
      const index = brands.findIndex(b => display.key(b.name) === key)
      this.setData({brands})
      this.pickBrand(index,selectedSeries)
    } catch (_) {
      if (request === this.catalogRequest) {
        this.cloudBrand = ''
        const brands = this.brandList()
        this.setData({brands})
        this.pickBrand(Math.max(0,brands.findIndex(b=>display.key(b.name)===key)),selectedSeries)
        wx.showToast({title:'产品暂时无法更新，请稍后重试',icon:'none'})
      }
    }
  },

  onBrand(e) {
    this.catalogRequest = null
    const i = Number(e.currentTarget.dataset.i)
    const brand = this.data.brands[i]
    const fromCloud = !this.data.lock && (!mock.BRANDS.find(b => b.id === brand.id)?.count ||
      display.key(brand.name) === this.cloudRows?.key)
    this.cloudBrand = fromCloud ? brand.name : ''
    this.pickBrand(i)
    if (fromCloud) return this.loadBrand()
  },
  onLogoError(e) {
    const current = this.data.brand
    if (current?.logo === e.currentTarget.dataset.src) {
      this.setData({'brand.logo':''})
    }
  },
  onSeries(e) { this.setData({ seriesIndex: e.currentTarget.dataset.i }); this.refresh() },
  toggleIntro() { this.setData({ introOpen: !this.data.introOpen }) },

  pickBrand(i, selectedSeries) {
    const brand = display.profile(this.data.brands[i], this.profiles)
    const all = this.cloudRows?.key === display.key(brand.name) ? this.cloudRows.rows : mock.PRODUCTS.filter(p => p.brand === brand.id)
    const series = all.length ? Array.from(new Set(all.map(p => p.series).filter(Boolean))) : []
    this.setData({ brandIndex: i, brand, series, seriesIndex: Math.max(0,series.indexOf(selectedSeries)), introOpen: false })
    this.refresh()
  },

  refresh() {
    const s = this.data.series[this.data.seriesIndex]
    const rows = this.cloudRows?.key === display.key(this.data.brand.name) ? this.cloudRows.rows :
      mock.PRODUCTS.filter(p => p.brand === this.data.brand.id)
    this.setData({ list: rows.filter(p => !s || p.series === s) })
  },

  onInput(e) {
    const keyword = e.detail.value.trim()
    const k = keyword.toLowerCase()
    const all = k ? mock.PRODUCTS.filter(p => matches(k,productText(p,mock.findBrand(p.brand)))) : []
    // 最多显示 40 个，避免 setData 过大
    this.setData({ keyword, total: all.length, results: all.slice(0, 40) })
  },

  onHide() { this.catalogRequest = null; this.profileRequest = null },
  onUnload() { this.catalogRequest = null; this.profileRequest = null },
  toDetail(e) {
    const {id, url} = e.currentTarget.dataset
    wx.navigateTo({ url: url || '/pages/product-detail/product-detail?id=' + id })
  }
})

