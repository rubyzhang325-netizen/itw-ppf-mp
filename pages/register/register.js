const auth = require('../../utils/auth')
const { callFunction } = require('../../utils/api')
const { selection } = require('../../utils/markets')

const FORMS = {
  member: [
    { key: 'name', label: '姓名', required: true },
    { key: 'phone', label: '手机号码', type: 'phone', required: true },
    { key: 'company', label: '公司名称', placeholder: '选填' },
    { key: 'title', label: '职位', placeholder: '选填' },
    { key: 'industries', label: '关注行业', type: 'industries', required: true },
    { key: 'email', label: '邮箱', type: 'email', required: true }
  ],
  certified: [
    { key: 'name', label: '姓名', required: true },
    { key: 'phone', label: '手机号码', type: 'phone', required: true },
    { key: 'company', label: '公司名称', required: true },
    { key: 'brands', label: '已代理品牌/主营产品', required: true, placeholder: '请输入' },
    { key: 'title', label: '职位', required: true },
    { key: 'industries', label: '关注行业', type: 'industries', required: true },
    { key: 'email', label: '邮箱', type: 'email', required: true },
    { key: 'isDealer', label: '是否已是ITW PPF经销商', type: 'radio', required: true }
  ],
  staff: [
    { key: 'name', label: '姓名', required: true },
    { key: 'phone', label: '手机号', type: 'phone', required: true },
    { key: 'dept', label: '部门', required: true },
    { key: 'email', label: '企业邮箱', type: 'email', required: true, placeholder: 'ITW PPF 企业邮箱' },
  ]
}

Page({
  data: {
    role: 'member', fields: FORMS.member, submitting: false, form: { industrySelections: [] },

    roles: [{ key: 'member', name: '普通会员' }, { key: 'certified', name: '认证会员' }, { key: 'staff', name: 'ITW PPF员工' }],
    tips: {
      certified: '认证会员适用于经销商及客户。选择“认证会员”注册，需提交资质接受审核，由销售在 CRM 中人工确认。',
      staff: '请填写 ITW 企业邮箱。体验注册提交员工申请，员工权限由后台审核开通。'
    }
  },

  onLoad(q) {
    const user = auth.getRegisteredUser()
    const form = Object.assign({ industries: {} }, user.role === 'guest' ? {} : user)
    form.industrySelections = selection((form.industrySelections || []).map(s => s.segmentId)).map(s => s.segmentId)
    this.setData({ form })
    this.pickRole({ currentTarget: { dataset: { role: q.role || 'member' } } })
  },

  pickRole(e) {
    const requested = e.currentTarget.dataset.role
    const role = FORMS[requested] ? requested : 'member'
    this.setData({ role, fields: FORMS[role] })
  },

  onInput(e) { this.setData({ ['form.' + e.currentTarget.dataset.key]: e.detail.value.trim() }) },
  onRadio(e) { this.setData({ ['form.' + e.currentTarget.dataset.key]: e.detail.value }) },
  onIndustries(e) { this.setData({ 'form.industrySelections': e.detail.value }) },

  validate() {
    const f = this.data.form
    for (const field of this.data.fields) {
      const v = f[field.key]
      const empty = field.type === 'industries' ? !selection(f.industrySelections).length : !v
      if (field.required && empty) return '请填写' + field.label
      if (v && field.type === 'phone' && !/^1\d{10}$/.test(v)) return '手机号格式不正确'
      if (v && field.type === 'email' && !/^\S+@\S+\.\S+$/.test(v)) return '邮箱格式不正确'
    }
    return ''
  },

  async submit() {
    if (this.data.submitting) return
    const err = this.validate()
    if (err) return wx.showToast({ title: err, icon: 'none' })
    const { form, role } = this.data
    const { name, phone, email, company, title, dept, brands, isDealer } = form
    this.setData({ submitting: true })
    try {
      const result = await callFunction('registerDemoMember', {
        type: role, name, phone, email, company, title, dept, brands,
        isDealer: isDealer === '是' ? true : isDealer === '否' ? false : undefined,
        industrySelections: selection(form.industrySelections)
      })
      if (result.environment !== 'pre' || result.user?.role !== 'member') {
        throw new Error('后台未确认保存')
      }
      auth.clearPreviewRole()
      auth.setUser({ ...form, ...result.user, industrySelections: selection(form.industrySelections) })
      wx.showModal({
        title: role === 'member' ? '体验注册成功' : '申请已提交',
        content: role === 'member'
          ? '后台已收到体验注册，可以浏览普通会员内容。'
          : '后台已收到申请，审核前可以浏览普通会员内容。',
        showCancel: false,
        success: () => wx.switchTab({ url: '/pages/member/member' })
      })
    } catch (error) {
      wx.showToast({ title: error.message || '提交失败，请稍后重试', icon: 'none' })
    } finally {
      this.setData({ submitting: false })
    }
  }
})
