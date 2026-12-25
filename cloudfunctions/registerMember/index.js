const { phoneVerification } = require('./phone-verification')

const ENV_ID = 'miniprogram-2026-d7e2q4t739a5d49'
const production = { envType: 'prod' }

function getMemberModel() {
  const cloudbase = require('@cloudbase/node-sdk')
  return cloudbase.init({ env: ENV_ID }).models.users
}

function profileFrom(event) {
  const profile = {}
  for (const key of ['name', 'phone', 'email', 'company', 'title']) {
    profile[key] = typeof event[key] === 'string' ? event[key].trim().slice(0, 250) : ''
  }
  if (!profile.name || !/^1\d{10}$/.test(profile.phone) || !/^\S+@\S+\.\S+$/.test(profile.email)) {
    return null
  }
  const industries = new Map()
  const selections = Array.isArray(event.industrySelections) ? event.industrySelections : []
  for (const item of selections.slice(0, 41)) {
    if (typeof item?.segmentId !== 'string' || !/^[a-z][a-z0-9_]*:\d+$/.test(item.segmentId)) continue
    if (typeof item.marketName !== 'string' || typeof item.segmentName !== 'string') continue
    industries.set(item.segmentId, {
      segmentId: item.segmentId,
      marketName: item.marketName.trim().slice(0, 80),
      segmentName: item.segmentName.trim().slice(0, 80)
    })
  }
  profile.industrySelections = [...industries.values()]
  return profile.industrySelections.length ? profile : null
}

async function handleRegistration(event, openid, verification, getUsers) {
  if (!openid) return { ok: false, message: '请在微信小程序中打开注册页' }
  if (event.action === 'send') {
    return { ok: true, ...await verification.send({ phone: event.phone, openid }) }
  }
  const profile = event.action === 'register' && profileFrom(event)
  if (!profile) return { ok: false, message: '请填写姓名、有效手机号、邮箱和关注行业' }

  await verification.verify({ phone: profile.phone, openid, challenge: event.challenge, code: event.code })
  const users = getUsers()
  async function findBy(field, value) {
    const result = await users.list({
      ...production,
      filter: { where: { [field]: { $eq: value } } },
      pageSize: 1,
      pageNumber: 1
    })
    if (result.error) throw result.error
    return result.data.records[0]
  }
  const existing = await findBy('openid', openid)
  if (existing) {
    if (existing.role === 'member' && existing.phone === profile.phone) {
      return { ok: true, user: { name: existing.name, role: 'member', certStatus: existing.certStatus || '' } }
    }
    return { ok: false, message: '当前微信已有会员记录，请前往会员中心' }
  }

  if (await findBy('phone', profile.phone)) {
    return { ok: false, message: '该手机号已有会员记录，请联系管理员' }
  }
  const result = await users.create({
    ...production,
    data: { ...profile, openid, role: 'member', certStatus: '' }
  })
  if (result.error) throw result.error
  return { ok: true, user: { name: profile.name, role: 'member', certStatus: '' } }
}

exports.handleRegistration = handleRegistration
exports.main = async (event = {}) => {
  try {
    if (process.env.ITW_MEMBER_REGISTRATION !== 'enabled') {
      // Check connectivity before activation without reading a member's profile.
      if (event.action === 'readiness' && process.env.ITW_READINESS_KEY &&
          event.key === process.env.ITW_READINESS_KEY) {
        const result = await getMemberModel().list({
          ...production, filter: { where: { openid: { $eq: '__itw_readiness__' } } },
          select: { _id: true }, pageSize: 1, pageNumber: 1
        })
        if (result.error) throw result.error
        return { ok: Array.isArray(result.data?.records), registrationEnabled: false }
      }
      return { ok: false, message: '正式手机注册暂未开放' }
    }
    const wx = require('wx-server-sdk')
    wx.init({ env: wx.DYNAMIC_CURRENT_ENV })
    const { OPENID, APPID } = wx.getWXContext()
    if (!process.env.ITW_WECHAT_APPID || APPID !== process.env.ITW_WECHAT_APPID || !OPENID) {
      return { ok: false, message: '请在 ITW 微信小程序中打开注册页' }
    }
    const verification = phoneVerification({ env: ENV_ID, secret: process.env.ITW_REGISTRATION_SECRET })
    return await handleRegistration(event, OPENID, verification, getMemberModel)
  } catch (error) {
    console.error('ITW member registration:', error.code || error.name)
    return { ok: false, message: error.expose ? error.message : '注册服务暂不可用，请稍后重试' }
  }
}
