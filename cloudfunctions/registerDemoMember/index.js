const ENV_ID = 'miniprogram-2026-d7e2q4t739a5d49'
const ENV_TYPE = 'pre'
const APPLICATION_TYPES = new Set(['member', 'certified', 'staff'])
const APPROVED_ROLES = new Set(['member', 'certified', 'staff'])
const PROFILE_FIELDS = ['name', 'phone', 'email', 'company', 'title', 'brands', 'dept']

function profileFrom(event) {
  const data = {}
  for (const field of PROFILE_FIELDS) {
    if (typeof event[field] === 'string') data[field] = event[field].trim().slice(0, 250)
  }
  if (!data.name || !/^1\d{10}$/.test(data.phone || '') || !/^\S+@\S+\.\S+$/.test(data.email || '')) {
    return null
  }
  const selections = Array.isArray(event.industrySelections) ? event.industrySelections : []
  const industries = new Map()
  for (const item of selections.slice(0, 41)) {
    if (!item || typeof item.segmentId !== 'string' || !/^[a-z][a-z0-9_]*:\d+$/.test(item.segmentId)) continue
    const { segmentId, marketName, segmentName } = item
    if (typeof marketName !== 'string' || typeof segmentName !== 'string') continue
    industries.set(segmentId, { segmentId, marketName: marketName.trim().slice(0, 80), segmentName: segmentName.trim().slice(0, 80) })
  }
  data.industrySelections = [...industries.values()]
  if (typeof event.isDealer === 'boolean') data.isDealer = event.isDealer
  return data
}

function publicProfile(row) {
  return {
    name: row.name,
    role: row.role,
    certStatus: row.certStatus || ''
  }
}

async function register(event, openid, users) {
  if (!openid) return { ok: false, message: '请在已连接该云环境的微信小程序体验版中打开' }
  const type = event.type
  const profile = APPLICATION_TYPES.has(type) && profileFrom(event)
  if (!profile) return { ok: false, message: '请填写姓名、有效手机号和邮箱' }

  const filter = { where: { openid: { $eq: openid } } }
  async function currentUser() {
    const result = await users.list({ envType: ENV_TYPE, filter, pageSize: 1, pageNumber: 1 })
    if (result.error) throw result.error
    return result.data.records[0]
  }

  const existing = await currentUser()
  if (existing && (!APPROVED_ROLES.has(existing.role) || existing.role === 'staff' || existing.role === 'certified')) {
    return { ok: false, message: '该体验账号已有会员身份，请使用会员中心查看' }
  }

  const certStatus = type === 'staff' ? 'staff_pending'
    : type === 'certified' ? 'pending'
      : existing?.certStatus || ''
  const data = { ...profile, certStatus }
  if (existing) {
    const result = await users.update({
      envType: ENV_TYPE,
      data,
      filter: { where: { _id: { $eq: existing._id }, role: { $eq: 'member' } } }
    })
    if (result.error) throw result.error
    if (result.data?.count !== 1) return { ok: false, message: '会员状态已更新，请重新打开页面' }
  } else {
    try {
      const result = await users.create({ envType: ENV_TYPE, data: { ...data, openid, role: 'member' } })
      if (result.error) throw result.error
    } catch (error) {
      const created = await currentUser()
      if (!created || created.role !== 'member' || created.certStatus !== certStatus || created.name !== data.name) throw error
    }
  }
  return { ok: true, user: publicProfile({ ...data, role: 'member' }), environment: 'pre' }
}

exports.register = register
exports.main = async (event = {}) => {
  if (process.env.ITW_DEMO_REGISTRATION !== 'enabled') {
    return { ok: false, message: 'CloudBase 体验注册暂未启用' }
  }
  try {
    const wx = require('wx-server-sdk')
    const cloudbase = require('@cloudbase/node-sdk')
    wx.init({ env: wx.DYNAMIC_CURRENT_ENV })
    const { OPENID, APPID } = wx.getWXContext()
    if (!process.env.ITW_DEMO_WECHAT_APPID || APPID !== process.env.ITW_DEMO_WECHAT_APPID) {
      return { ok: false, message: '当前小程序未配置体验注册' }
    }
    return await register(event, OPENID, cloudbase.init({ env: ENV_ID }).models.users)
  } catch (error) {
    console.error('ITW demo registration failed:', error.code || error.name || 'unknown')
    return { ok: false, message: '后台未确认保存，请稍后重试' }
  }
}
