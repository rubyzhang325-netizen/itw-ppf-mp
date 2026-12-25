const { test } = require('node:test')
const assert = require('node:assert/strict')
const { register, main } = require('../cloudfunctions/registerDemoMember')
const auth = require('../utils/auth')

test('registration writes only to preview users and cannot grant an elevated role', async () => {
  const writes = []
  const users = {
    list: async ({ envType, filter }) => {
      assert.equal(envType, 'pre')
      assert.equal(filter.where.openid.$eq, 'verified-openid')
      return { data: { records: [] } }
    },
    create: async ({ envType, data }) => {
      assert.equal(envType, 'pre')
      writes.push(data)
      return { data: { id: 'test' } }
    }
  }
  const payload = {
    name: '体验用户', phone: '13800000000', email: 'demo@example.com',
    type: 'staff', role: 'staff', certStatus: 'approved', openid: 'from-client',
    industrySelections: [{ segmentId: 'traffic:0', marketName: '交通', segmentName: '乘用车' }]
  }
  assert.equal((await register(payload, '', users)).ok, false)
  const result = await register(payload, 'verified-openid', users)
  assert.deepEqual(result.user, { name: '体验用户', role: 'member', certStatus: 'staff_pending' })
  assert.equal(writes.length, 1)
  assert.equal(writes[0].openid, 'verified-openid')
  assert.equal(writes[0].role, 'member')
  assert.deepEqual(writes[0].industrySelections, payload.industrySelections)
  assert.equal((await main(payload)).ok, false)
})

test('role preview preserves the saved profile', () => {
  const storage = new Map()
  global.wx = {
    getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key)
  }
  auth.setUser({ role: 'member', name: '已注册' })
  auth.setPreviewRole('staff')
  assert.equal(auth.getUser().role, 'staff')
  assert.equal(auth.getRegisteredUser().role, 'member')
  auth.clearPreviewRole()
  assert.deepEqual(auth.getUser(), { role: 'member', name: '已注册' })
})
