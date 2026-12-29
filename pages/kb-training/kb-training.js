const knowledge = require('../../utils/knowledge')
const auth = require('../../utils/auth')

Page({
  data: {
    backgrounds: {},
    entries: [
      { type: 'video', name: '视频类' },
      { type: 'doc', name: '文档类' }
    ],
    lock: null
  },
  onHide() { this.coverRequest=null },
  onUnload() { this.coverRequest=null },
  onShow() { this.setData({ lock: auth.lockFor('certified'), certified:auth.can('certified') }); return knowledge.showBackgrounds(this) },
  open(e) { wx.navigateTo({ url: '/pages/kb-list/kb-list?type=' + e.currentTarget.dataset.type }) },
  toSearch() { wx.navigateTo({ url: '/pages/search/search' }) }
})
