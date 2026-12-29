const knowledge = require('../../utils/knowledge')
const auth = require('../../utils/auth')
const cms = require('../../utils/cms')
const link = require('../../utils/link')

Page({
  data: {
    backgrounds: {},
    user: { role: 'guest' }, roleName: '', certified: false, about: cms.ABOUT,
    kbEntries: [
      { name: '公司介绍', url: '/pages/kb-company/kb-company' },
      { name: '产品培训', url: '/pages/kb-training/kb-training' }
    ],
    roles: Object.keys(auth.ROLE_NAME).map(key => ({ key, name: auth.ROLE_NAME[key] }))
  },

  onHide() { this.coverRequest=null },
  onUnload() { this.coverRequest=null },
  onShow() { this.setData({ canPreview: auth.canPreview() }); this.load() },

  load() {
    const user = auth.getUser()
    this.setData({ user, roleName: auth.ROLE_NAME[user.role], certified: auth.can('certified') })
    knowledge.showBackgrounds(this)
  },

  onAvatar(e) { this.save({ avatar: e.detail.avatarUrl }) },
  onNick(e) { this.save({ nickname: e.detail.value }) },
  save(patch) {
    if (auth.getUser().preview) return
    auth.setUser(Object.assign(auth.getRegisteredUser(), patch))
    this.load()
  },

  showIdentity() {
    const u = this.data.user
    const status = u.certStatus === 'pending' ? '\n认证申请审核中（销售在 CRM 中人工确认）' : ''
    wx.showModal({ title: '会员身份', content: '当前身份：' + this.data.roleName + status, showCancel: false })
  },
  followOA() {
    // 正式版使用 <official-account> 组件（仅在扫码等特定场景显示），或引导到公众号文章关注
    wx.showToast({ title: '前往关注“依工聚合”公众号', icon: 'none' })
  },
  openAbout(e) { link.open(this.data.about[e.currentTarget.dataset.i].link) },
  openKb(e) { wx.navigateTo({ url: e.currentTarget.dataset.url }) },
  toRegister() { wx.navigateTo({ url: '/pages/register/register?role=member' }) },
  toCertify() { wx.navigateTo({ url: '/pages/register/register?role=certified' }) },
  toFav() { wx.navigateTo({ url: '/pages/favorites/favorites' }) },
  toInquiry() { wx.navigateTo({ url: '/pages/inquiry/inquiry' }) },
  toDealer() { wx.navigateTo({ url: '/pages/dealer/dealer' }) },

  clearPreviewRole() { auth.clearPreviewRole(); this.load() },

  switchRole(e) {
    const role = e.currentTarget.dataset.role
    auth.setPreviewRole(role)
    this.load()
    wx.showToast({ title: '已切换为' + auth.ROLE_NAME[role], icon: 'none' })
  }
})
