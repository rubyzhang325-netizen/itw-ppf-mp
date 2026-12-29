const display = require('../../utils/display-content')
const auth = require('../../utils/auth')
const mock = require('../../utils/mock')
const catalogLinks = require('../../utils/catalog-links')
const { matches, productText } = require('../../utils/search')

// 左侧 = 品牌（通到顶部），右侧上方 = 该品牌的产品系列标签（来自 ITW 产品表），下面是品牌介绍卡片和产品
Page({
  data: {
    brands: mock.BRANDS, brandIndex: 0, brand: null, series: [], seriesIndex: 0,
    introOpen: false, list: [], keyword: '', results: [], total: 0, lock: null
  },

  onLoad(q) {
    const i = q.brand ? Math.max(0, mock.BRANDS.findIndex(b => b.id === q.brand)) : 0
    this.pickBrand(i)
  },
  onShow() {
    const request = this.profileRequest = {}
    display.load(wx.cloud, 'brands').then(profiles => {
      if (request !== this.profileRequest) return
      this.profiles = profiles
      const selected = this.data.brands[this.data.brandIndex]
      if (selected) this.setData({brand:display.profile(selected, profiles)})
    }).catch(() => console.warn('品牌资料未能更新'))
    const target = require('../../utils/tab-target').take('products')
    this.setData({ lock: auth.lockFor('registered') })
    if (this.cloudRows && (!this.cloudBrand || this.data.lock)) {
      this.cloudRows = null
      this.setData({brands:mock.BRANDS})
      this.pickBrand(mock.BRANDS[this.data.brandIndex] ? this.data.brandIndex : 0, this.data.series[this.data.seriesIndex])
    }
    if (target) {
      this.cloudBrand = target.brandName && !target.brand ? target.brandName : ''
      this.cloudRows = null
      this.setData({ brands:mock.BRANDS })
      const i = mock.BRANDS.findIndex(b => b.id === target.brand ||
        b.name.toLowerCase() === (target.brandName || '').toLowerCase())
      this.setData({keyword:'',results:[],total:0})
      this.pickBrand(Math.max(0,i), target.series)
    }
    if (this.cloudBrand && !this.data.lock) return this.loadBrand(target?.series || this.data.series[this.data.seriesIndex])
    return catalogLinks.showSources(this, 'product')
  },

  async loadBrand(selectedSeries) {
    const request = this.catalogRequest = {}
    const name = this.cloudBrand
    this.cloudRows = null
    this.setData({cloudSources:[], list:[], series:[]})
    try {
      const rows = await catalogLinks.brandProducts(name)
      if (request !== this.catalogRequest || !auth.can('registered')) return
      if (!rows.length) throw new Error('empty brand')
      const brands = mock.BRANDS.slice()
      let index = brands.findIndex(b => b.name.toLowerCase() === name.toLowerCase())
      if (index < 0) index = brands.length
      brands[index] = {...(brands[index] || {id:'cloud-' + name}), name, count:rows.length}
      this.cloudRows = {index,rows}
      this.setData({brands})
      this.pickBrand(index, selectedSeries)
    } catch (_) {
      if (request === this.catalogRequest) {
        this.cloudBrand = ''
        this.setData({brands:mock.BRANDS})
        const index = mock.BRANDS.findIndex(b=>b.name.toLowerCase()===name.toLowerCase())
        this.pickBrand(Math.max(0,index),selectedSeries)
        wx.showToast({title:'未能加载云端品牌，已返回本地产品库',icon:'none'})
      }
    }
  },

  onBrand(e) {
    this.catalogRequest = null
    const i = e.currentTarget.dataset.i
    this.cloudBrand = i === this.cloudRows?.index ? this.data.brands[i].name : ''
    this.pickBrand(i)
  },
  onLogoError(e) {
    const current = this.data.brand
    if (current?.logo === e.currentTarget.dataset.src) {
      this.setData({'brand.logo': current.remoteLogo ? current.originalLogo : '', 'brand.remoteLogo': false})
    }
  },
  onSeries(e) { this.setData({ seriesIndex: e.currentTarget.dataset.i }); this.refresh() },
  toggleIntro() { this.setData({ introOpen: !this.data.introOpen }) },

  pickBrand(i, selectedSeries) {
    const brand = display.profile(this.data.brands[i], this.profiles)
    const all = this.cloudRows?.index === i ? this.cloudRows.rows : mock.PRODUCTS.filter(p => p.brand === brand.id)
    const series = all.length ? Array.from(new Set(all.map(p => p.series).filter(Boolean))) : []
    this.setData({ brandIndex: i, brand, series, seriesIndex: Math.max(0,series.indexOf(selectedSeries)), introOpen: false })
    this.refresh()
  },

  refresh() {
    const s = this.data.series[this.data.seriesIndex]
    const rows = this.cloudRows?.index === this.data.brandIndex ? this.cloudRows.rows :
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

