const auth = require('../../utils/auth')
const mock = require('../../utils/mock')
const catalogLinks = require('../../utils/catalog-links')
const preview = require('../../utils/app-preview')

Page({
  data: { industries: mock.INDUSTRIES, indIndex: 1, subIndex: 2, sub: null, apps: [], lock: null, certified: false },

  onLoad() { this.refresh() },

  onShow() {
    // 游客在入口预览上半屏公开内容，下方渐变提示注册。
    this.setData({ lock: auth.lockFor('registered'), certified: auth.can('certified') })
    return catalogLinks.showSources(this, 'app')
  },

  onNav(e) {
    this.setData(e.detail)
    this.refresh()
  },

  refresh() {
    const sub = this.data.industries[this.data.indIndex].subs[this.data.subIndex]
    this.setData({ sub, apps: mock.APPS.filter(a => a.subId === sub.id).map(a => ({id:a.id,name:a.name,cover:a.publicCoverUrl||a.mainImageUrl||'',summary:preview.summary(a,sub.name)})) })
  },

  onHide() { this.catalogRequest = null },
  onUnload() { this.catalogRequest = null },
  toDetail(e) { wx.navigateTo({ url: '/pages/app-detail/app-detail?id=' + e.currentTarget.dataset.id }) }
})

