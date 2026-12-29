const auth = require('../../utils/auth')
const cms = require('../../utils/cms')
const link = require('../../utils/link')

const display = require('../../utils/display-content')
Page({
  data: { bannerIndex:0, paused:false, banners: [], modules: [], role: 'guest', lock: null },

  onShow() {
    const request = this.displayRequest = {}
    const role = auth.getUser().role
    const applyModules = modules => {
      this.setData({
        modules: modules.map(m => Object.assign({}, m, {
          locked: !auth.can(m.access)
        }))
      })
    }

    // 先立即显示本地兜底数据，避免网络请求期间首页空白。
    this.setData({
      role, lock: null,
      banners: this.savedBanners || cms.HOME.banners,
      modules: []
    })

    applyModules(cms.homeModules())
    display.load(wx.cloud, 'banners').then(rows => {
      if (this.displayRequest !== request) return
      this.savedBanners = display.withStyle(rows, cms.HOME.banners)
      this.setData({banners:this.savedBanners, bannerIndex:this.data.bannerIndex < rows.length ? this.data.bannerIndex : 0})
    }).catch(() => console.warn('轮播图未能更新'))

    // 每次回到首页都重新读取后台，便于运营修改后立即验证。
    cms.loadHomeModules()
      .then(applyModules)
      .catch(error => {
        console.warn('首页模块读取失败，已使用本地配置', error)
      })
  },

  onHide() { this.displayRequest = null },
  onUnload() { this.displayRequest = null },
  onBannerError(e) {
    const { i, src } = e.currentTarget.dataset
    if (this.data.banners[i]?.image === src) this.setData({ ['banners['+i+'].image']: '' })
  },
  onBackgroundError(e) {
    const { i, src } = e.currentTarget.dataset
    if (this.data.modules[i]?.backgroundImage === src) {
      this.setData({ ['modules[' + i + '].backgroundImage']: '' })
    }
  },

  selectSlide(e) {
    const i = Number(e.currentTarget.dataset.i)
    if (Number.isInteger(i) && i >= 0 && i < this.data.banners.length) this.setData({bannerIndex:i})
  },
  onSlideChange(e) {
    const i = e.detail.current
    if (i !== this.data.bannerIndex && i >= 0 && i < this.data.banners.length) this.setData({bannerIndex:i})
  },
  togglePlayback() { this.setData({paused:!this.data.paused}) },
  onBanner(e) { link.open(this.data.banners[e.currentTarget.dataset.i]?.link) },

  onModule(e) {
    const m = this.data.modules[e.currentTarget.dataset.i]
    // 两个内容库先进入对应页面，统一展示局部预览和居中注册卡片。
    if (['apps','products'].includes(m.key)) return link.open(m.link)
    if (m.locked) return this.setData({ lock: auth.lockFor(m.access) })
    link.open(m.link)
  },

  toRegister() { wx.navigateTo({ url: '/pages/register/register?role=member' }) },
  closeLock() { this.setData({ lock: null }) },
  onShareAppMessage() { return { title: 'ITW PPF', path: '/pages/index/index' } }
})

