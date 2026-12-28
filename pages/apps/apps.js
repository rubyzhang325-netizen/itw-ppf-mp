const auth = require('../../utils/auth')
const mock = require('../../utils/mock')
const catalogLinks = require('../../utils/catalog-links')
const preview = require('../../utils/app-preview')

Page({
  data: { industries: preview.libraryOrder(mock.INDUSTRIES), indIndex: 0, subIndex: 0, sub: null, apps: [], lock: null, certified: false },

  onLoad(q = {}) {
    this.industryId = q.ind != null ? mock.INDUSTRIES[+q.ind]?.id : null
    this.refresh()
  },

  onShow() {
    // 切换标签会复用页面。只有从详情返回时保留原来的选择。
    if (this.shown && !this.returning) this.resetSelection()
    const target = require('../../utils/tab-target').take('apps')
    if (target) {
      this.industryId = target.industryId
      this.category = target.category
      this.refresh()
    }
    this.shown = true
    this.returning = false
    this.setData({ lock: auth.lockFor('registered'), certified: auth.can('certified') })
    return Promise.all([catalogLinks.showSources(this, 'app'), this.loadNavigation()])
  },

  async loadNavigation() {
    const request = this.navigationRequest = {}
    try {
      const catalog = await catalogLinks.libraryCatalog()
      if (catalog && this.navigationRequest === request) {
        this.refresh(preview.libraryOrder(mock.INDUSTRIES, catalog))
      }
    } catch (_) {
      // 同步失败时沿用已有导航。
    }
  },

  resetSelection() {
    this.industryId = this.category = null
    this.refresh()
  },

  onTabItemTap() { this.resetSelection() },

  onNav(e) {
    const industry = this.data.industries[e.detail.indIndex]
    this.industryId = industry.id
    this.category = industry.subs[e.detail.subIndex]
    this.refresh()
  },

  refresh(industries = this.data.industries) {
    const { ind, sub: index } = preview.position(industries, this.industryId, this.category)
    const sub = industries[ind]?.subs[index] || null
    const apps = sub ? mock.APPS.filter(a => a.subId === sub.id).map(a => ({
      id: a.id, name: a.name, cover: a.publicCoverUrl || a.mainImageUrl || '', summary: preview.summary(a, sub.name)
    })) : []
    this.setData({ industries, indIndex: ind, subIndex: index, sub, apps })
  },

  onHide() { this.catalogRequest = this.navigationRequest = null },
  onUnload() { this.catalogRequest = this.navigationRequest = null },
  toDetail(e) {
    this.returning = true
    wx.navigateTo({ url: '/pages/app-detail/app-detail?id=' + e.currentTarget.dataset.id, fail: () => { this.returning = false } })
  }
})
