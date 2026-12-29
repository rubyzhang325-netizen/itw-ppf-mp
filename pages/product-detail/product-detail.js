const display = require('../../utils/display-content')
const auth = require('../../utils/auth')
const mock = require('../../utils/mock')
const media = require('../../utils/resources')
const catalogLinks = require('../../utils/catalog-links')

Page({
  data: { p: null, b: null, crumb: '', lock: null, favItem: null, consultUrl: '' },

  onLoad(q) {
    if (q.cloud === '1') {
      this.cloudId = q.id || ''
      this.setData({ cloudMode: true, cloudLoading: true })
      return
    }
    const p = mock.findProduct(q.id) || mock.PRODUCTS[0]
    const b = mock.findBrand(p.brand)
    const crumb = [p.brandName, p.series, p.name].join(' > ')
    this.setData({
      videos: media.productVideos(p, auth.can).primary,
      additionalVideos: media.productVideos(p, auth.can).additional,
      p, b, crumb,
      favItem: { type: 'product', id: p.id, title: p.name, sub: crumb, url: '/pages/product-detail/product-detail?id=' + p.id },
      consultUrl: '/pages/inquiry/inquiry?tab=0&product=' + p.id
    })
  },

  onShow() {
    const request = this.profileRequest = {}
    const profiles = display.load(wx.cloud, 'brands').catch(() => null)
    if (this.cloudId !== undefined) {
      this.setData({b:null})
      return Promise.all([catalogLinks.showDetail(this, 'product', this.cloudId),profiles]).then(([,data])=>{
        const name = this.data.cloudItem?.brandName
        if (this.profileRequest === request && name) {
          const local = mock.BRANDS.find(brand => brand.name.toLowerCase() === name.toLowerCase())
          this.setData({b:display.profile(local || {name}, data)})
        }
      })
    }
    profiles.then(data => {
      if (this.profileRequest === request && data) this.setData({b:display.profile(mock.findBrand(this.data.p.brand),data)})
    })
    this.setData({ lock: auth.lockFor(this.data.p.access), videos:media.productVideos(this.data.p,auth.can).primary, additionalVideos:media.productVideos(this.data.p,auth.can).additional }) },
  onLogoError(e) {
    const brand = this.data.b
    if (brand && e.currentTarget.dataset.src === brand.logo) {
      this.setData({'b.logo':brand.remoteLogo ? brand.originalLogo : '', 'b.remoteLogo':false})
    }
  },
  toConsult() { wx.navigateTo({ url: this.data.consultUrl }) },
  onHide() { this.catalogRequest = null; this.profileRequest = null },
  onUnload() { this.catalogRequest = null; this.profileRequest = null },
  onVideoError() { wx.showToast({title:'视频暂时无法播放，请稍后重试',icon:'none'}) },
  onShareAppMessage() {
    if (this.data.cloudMode) return this.data.cloudItem
      ? { title: this.data.cloudItem.name, path: this.data.cloudItem.url }
      : { path: '/pages/products/products' }
    return { title: this.data.p.brandName + ' ' + this.data.p.name, path: '/pages/product-detail/product-detail?id=' + this.data.p.id } }
})

