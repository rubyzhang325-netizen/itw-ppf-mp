const knowledge = require('../../utils/knowledge')
const auth = require('../../utils/auth')

Page({
  data: {
    backgrounds: {},
    entries: [
      { name: '公司介绍', sub: '集团概况 · 品牌历史 · 全球布局', url: '/pages/kb-company/kb-company' },
      { name: '产品培训', sub: '视频类 · 文档类', url: '/pages/kb-training/kb-training' }
    ],
    lock: null, certified: false
  },
  onHide() { this.coverRequest=null },
  onUnload() { this.coverRequest=null },
  onShow() { this.setData({ lock: auth.lockFor('registered'), certified: auth.can('certified') }); return knowledge.showBackgrounds(this) },
  open(e) { wx.navigateTo({ url: e.currentTarget.dataset.url }) }
})
