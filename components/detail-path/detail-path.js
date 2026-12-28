const detailPath = require('../../utils/detail-path')
const tabTarget = require('../../utils/tab-target')
const mock = require('../../utils/mock')
const names = {
  index:'首页', apps:'应用库', products:'产品库', search:'搜索', favorites:'我的收藏', member:'会员中心',
  kb:'专属知识库', 'kb-training':'产品培训', 'kb-company':'公司介绍',
  'app-detail':'应用详情', 'product-detail':'产品详情', 'kb-article':'文章', 'kb-doc':'文档', 'kb-video':'视频'
}
function previous() { return getCurrentPages().slice(0,-1).reverse() }
function pageName(p) { return p.route.split('/').pop() }
function titleOf(p) {
  const name = pageName(p)
  if (name === 'kb-list') return p.data.type === 'video' ? '视频列表' : '文档列表'
  return p.data.cloudItem?.name || p.data.favItem?.title || names[name] || '上一页'
}

Component({
  properties: {kind:String, record:Object, label:String},
  data: {parents:[], history:[], current:''},
  lifetimes: {
    attached() { this.setData({history:previous().map(titleOf)}) }
  },
  observers: {
    'kind, record, label'(kind,record,label) {
      const item = {...record}
      if (item.industryId) item.ind = mock.industryOf(item.industryId)
      if (item.subId) item.sub = mock.subOf(item.subId)
      this.setData({parents:detailPath(kind,item), current:label || item.title || item.name || ''})
    }
  },
  methods: {
    choose(e) {
      const delta = Number(e.detail.value) + 1
      if (delta > 0 && delta <= previous().length) wx.navigateBack({delta})
    },
    jump(e) {
      const target = this.data.parents[e.currentTarget.dataset.i]
      if (!target) return
      const {page,q} = target
      if (['apps','products'].includes(page)) return tabTarget.open(target)
      const url = '/pages/' + page + '/' + page
      if (page === 'index') return wx.switchTab({url})
      const stack = previous()
      const i = stack.findIndex(p => pageName(p) === page && (!q.type || q.type === p.data.type))
      if (i >= 0) {
        if (q.industryId) stack[i].selectCategory(q)
        return wx.navigateBack({delta:i+1})
      }
      const query = q.type ? '?type=' + q.type + '&industryId=' + encodeURIComponent(q.industryId || '') +
        '&subId=' + encodeURIComponent(q.category?.id || '') : ''
      wx.redirectTo({url:url+query})
    }
  }
})
