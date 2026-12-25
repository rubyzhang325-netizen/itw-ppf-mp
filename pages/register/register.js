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
    sendingCode: false, remaining: 0, code: '', codeSent: false,

    roles: [{ key: 'member', name: '普通会员' }, { key: 'certified', name: '认证会员' }, { key: 'staff', name: 'ITW PPF员工' }],
    tips: {
      certified: '认证会员适用于经销商及客户。选择“认证会员”注册，需提交资质接受审核，由销售在 CRM 中人工确认。',
      staff: '请填写 ITW 企业邮箱。体验注册提交员工申请，员工权限由后台审核开通。'
    }
  },

  onLoad(q = {}) {
    const user = auth.getRegisteredUser()
    this.forms = { member: { industrySelections: [] }, certified: { industrySelections: [] }, staff: { industrySelections: [] } }
    if (user.role === 'member') {
      const { name, phone, email, company, title, industrySelections = [] } = user
      this.forms.member = { name, phone, email, company, title, industrySelections: selection(industrySelections.map(s => s.segmentId)).map(s => s.segmentId) }
    }
    this.setData({ form: this.forms.member })
    this.pickRole({ currentTarget: { dataset: { role: q.role || 'member' } } })
  },

  pickRole(e) {
    if (this.data.sendingCode || this.data.submitting) return
    const requested = e.currentTarget.dataset.role
    const role = Object.prototype.hasOwnProperty.call(FORMS, requested) ? requested : 'member'
    this.forms[this.data.role] = this.data.form
    this.setData({ role, fields: FORMS[role], form: this.forms[role] })
  },

  onUnload() {
    this.closed = true
    clearInterval(this.timer)
    this.challenge = null
  },

  onInput(e) {
    const key = e.currentTarget.dataset.key
    const value = e.detail.value.trim()
    const patch = { ['form.' + key]: value }
    if (key === 'phone' && this.data.role === 'member' && value !== this.data.form.phone) {
      this.challenge = null
      Object.assign(patch, { code: '', codeSent: false })
    }
    this.setData(patch)
  },

  onCodeInput(e) { this.setData({ code: e.detail.value.trim() }) },

  startCooldown() {
    const until = Date.now() + 60000
    clearInterval(this.timer)
    this.setData({ remaining: 60 })
    this.timer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((until - Date.now()) / 1000))
      if (!remaining) clearInterval(this.timer)
      this.setData({ remaining })
    }, 1000)
  },

  async sendCode() {
    const { role, form, sendingCode, submitting, remaining } = this.data
    if (role !== 'member' || sendingCode || submitting || remaining) return
    const { phone } = form
    if (!/^1\d{10}$/.test(phone || '')) {
      return wx.showToast({ title: '请输入有效的手机号码', icon: 'none' })
    }
    this.setData({ sendingCode: true })
    try {
      const result = await callFunction('registerMember', { action: 'send', phone })
      if (this.closed || this.data.form.phone !== phone) return
      if (result.ok !== true || typeof result.challenge !== 'string' || !result.challenge ||
          !Number.isInteger(result.expiresIn) || result.expiresIn <= 0) {
        throw new Error('未收到验证码发送确认，请重试')
      }
      this.challenge = { phone, value: result.challenge, expiresAt: Date.now() + result.expiresIn * 1000 }
      this.setData({ codeSent: true, code: '' })
      this.startCooldown()
      wx.showToast({ title: '验证码已发送', icon: 'success' })
    } catch (error) {
      if (!this.closed) wx.showToast({ title: error.message || '验证码发送失败，请稍后重试', icon: 'none' })
    } finally {
      if (!this.closed) this.setData({ sendingCode: false })
    }
  },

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
    if (this.data.submitting || this.data.sendingCode) return
    const err = this.validate()
    if (err) return wx.showToast({ title: err, icon: 'none' })
    const { form, role, code } = this.data
    const { name, phone, email, company, title, dept, brands, isDealer } = form
    const member = role === 'member'
    if (member) {
      if (!this.challenge || this.challenge.phone !== phone) {
        return wx.showToast({ title: '请先获取短信验证码', icon: 'none' })
      }
      if (Date.now() >= this.challenge.expiresAt) {
        return wx.showToast({ title: '验证码已过期，请重新获取', icon: 'none' })
      }
      if (!/^\d{6}$/.test(code)) return wx.showToast({ title: '请输入 6 位验证码', icon: 'none' })
    }
    const profile = { name, phone, email, company, title, industrySelections: selection(form.industrySelections) }
    this.setData({ submitting: true })
    try {
      if (member) {
        const result = await callFunction('registerMember', {
          action: 'register', ...profile, challenge: this.challenge.value, code
        })
        if (result.ok !== true || result.user?.role !== 'member' || result.environment === 'pre') {
          throw new Error('后台未确认注册')
        }
        auth.clearPreviewRole()
        auth.setUser({ ...profile, name: result.user.name, role: 'member', certStatus: result.user.certStatus || '' })
        this.challenge = null
        if (this.closed) return
        this.setData({ code: '', codeSent: false })
      } else {
        const result = await callFunction('registerDemoMember', {
          ...profile, type: role, dept, brands,
          isDealer: isDealer === '是' ? true : isDealer === '否' ? false : undefined
        })
        if (result.environment !== 'pre' || result.user?.role !== 'member') throw new Error('后台未确认保存')
        if (this.closed) return
      }
      wx.showModal({
        title: member ? '注册成功' : '体验申请已提交',
        content: member ? '你已成为普通会员，可以浏览普通会员内容。' : '申请已存入体验环境，当前会员身份保持不变。',
        showCancel: false,
        success: () => wx.switchTab({ url: '/pages/member/member' })
      })
    } catch (error) {
      if (!this.closed) wx.showToast({ title: error.message || '提交失败，请稍后重试', icon: 'none' })
    } finally {
      if (!this.closed) this.setData({ submitting: false })
    }
  }
})
