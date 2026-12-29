const auth = require('../../utils/auth')
const mock = require('../../utils/mock')
const media = require('../../utils/resources')
const catalogLinks = require('../../utils/catalog-links')
const preview = require('../../utils/app-preview')

Page({
  data: { app: null, crumb: '', lock: null, favItem: null, consultUrl: '' },

  onLoad(q) {
    if (q.cloud === '1') {
      this.cloudId = q.id || ''
      this.setData({ cloudMode: true, cloudLoading: true })
      return
    }
    const app = mock.findApp(q.id) || mock.APPS[0]
    const crumb = [mock.industryOf(app.industryId).name, mock.subOf(app.subId).name, app.name].join(' > ')
    this.fullApp = app
    this.setData({crumb, favItem:{type:'app',id:app.id,title:app.name,sub:crumb,url:'/pages/app-detail/app-detail?id='+app.id},consultUrl:'/pages/inquiry/inquiry?tab=0&app='+app.id})
    this.refreshAccess()
  },

  onShow() {
    if (this.cloudId !== undefined) return catalogLinks.showDetail(this, 'app', this.cloudId)
    this.refreshAccess()
  },
  refreshAccess() {
    if(!this.fullApp)return
    const app=this.fullApp
    const allowed=auth.can(app.access)
    const sub=mock.subOf(app.subId)
    this.setData({
      lock:null, restricted:!allowed, gate:preview.gate(auth.getUser(),app.access),
      app:allowed?app:{id:app.id,name:app.name,access:app.access,industryId:app.industryId,subId:app.subId},
      publicContext:sub&&sub.desc||'探索相关领域的应用选型与资料。', publicSummary:preview.summary(app,sub&&sub.name),cover:app.publicCoverUrl||app.mainImageUrl||'',
      videos:allowed?media.videos(app,auth.can):[],
      ...(allowed ? media.related(app,auth.can,mock.findDoc) : {articles:[],documents:[],showSinglePage:false,showAch:false})
    })
  },
  unlock() {
    const gate=this.data.gate
    if(gate.page==='member')return wx.switchTab({url:'/pages/member/member'})
    wx.navigateTo({url:'/pages/register/register?role='+gate.role})
  },
  backToApps() { wx.switchTab({url:'/pages/apps/apps'}) },

  openArticle(e) {
    if (!auth.can(this.data.app.access)) return
    if (!e.currentTarget.dataset.url) return wx.showToast({title:'推文暂未提供',icon:'none'})
    wx.navigateTo({ url: '/pages/webview/webview?url=' + encodeURIComponent(e.currentTarget.dataset.url) })
  },
  canViewFiles() {
    const item = this.data.cloudMode ? this.data.cloudItem : this.data.app
    return !!item && !this.data.lock && !this.data.restricted && auth.can(item.access) &&
      (!this.data.cloudMode || auth.can('certified'))
  },
  previewImage(e) {
    if (!this.canViewFiles()) return
    const {url, group} = e.currentTarget.dataset
    const urls = group === 'images' ? this.data.cloudItem.images : [url]
    if (url && urls.includes(url)) wx.previewImage({current:url, urls,
      fail:()=>wx.showToast({title:'图片暂时无法预览',icon:'none'})})
  },
  async openDocument(e) {
    if (!this.canViewFiles() || this.openingFile) return
    const {url, fileId, type} = e.currentTarget.dataset
    const fileType = type || (url || '').split(/[?#]/)[0].split('.').pop().toLowerCase()
    const notify = title => wx.showToast({title,icon:'none'})
    if (!url && !fileId) return notify('附件暂不可用')
    if (/^(jpe?g|png|webp|gif|bmp|avif|jfif)$/.test(fileType) && url) return this.previewImage(e)
    const request = this.openingFile = {}
    wx.showLoading({title:'正在打开…',mask:true})
    try {
      // 微信阅读器需要本地临时路径。只写临时缓存，不保存到用户文件。
      const result = fileId ? await wx.cloud.downloadFile({fileID:fileId}) :
        await new Promise((success, fail) => wx.downloadFile({url, success, fail}))
      if (this.openingFile !== request || !this.canViewFiles()) return
      if (!result.tempFilePath || (result.statusCode && result.statusCode !== 200)) throw Error('file')
      const options = {filePath:result.tempFilePath, showMenu:false}
      if (/^(pdf|docx?|xlsx?|pptx?)$/.test(fileType)) options.fileType = fileType
      await wx.openDocument(options)
    } catch (_) {
      if (this.openingFile === request) notify('文件暂时无法预览')
    } finally {
      if (this.openingFile === request) {
        this.openingFile = null
        wx.hideLoading()
      }
    }
  },
  openSinglePage() { if(!auth.can(this.fullApp.access))return;wx.navigateTo({ url: '/pages/kb-doc/kb-doc?id=' + this.data.app.singlePageDocId }) },
  openAch() {
    if(!auth.can(this.fullApp.access))return
    wx.navigateTo({ url: '/pages/kb-doc/kb-doc?sales=1&id=' + this.data.app.achDocId })
  },

  onVideoPlay(e) {
    const id = e.currentTarget.id
    if (this.playingId && this.playingId !== id) wx.createVideoContext(this.playingId, this).pause()
    this.playingId = id
  },
  onHide() {
    if (this.openingFile) { this.openingFile = null; wx.hideLoading() }
    this.catalogRequest = null
    if (this.playingId) wx.createVideoContext(this.playingId, this).pause()
    this.playingId = null
  },
  onUnload() { this.onHide() },
  onVideoError() { wx.showToast({title:'视频暂时无法播放，请稍后重试',icon:'none'}) },
  onShareAppMessage() {
    if (this.data.cloudMode) return this.data.cloudItem
      ? { title: this.data.cloudItem.name, path: this.data.cloudItem.url }
      : { path: '/pages/apps/apps' }
    return { title: this.data.crumb, path: '/pages/app-detail/app-detail?id=' + this.data.app.id }
  }
})

