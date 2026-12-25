const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { handleRegistration, main } = require('../cloudfunctions/registerMember')
const { phoneVerification } = require('../cloudfunctions/registerMember/phone-verification')
const auth = require('../utils/auth')
const phone = '13800000000'
const otp = '012345'
const openid = 'wx-fixture'
const profile = { name: '测试', email: 'member@example.com', phone, industrySelections: ['traffic:0'] }

// Drive the actual page, API wrapper and cloud handler. Replace only the network, WeChat and model.
function setup(t) {
  const rows = [], calls = [], requests = [], notices = [], tabs = []
  const storage = new Map([['previewRole', 'staff'], ['user', { role: 'certified' }]])
  let time = 1000
  const verification = phoneVerification({
    env: 'fixture', secret: randomBytes(32), now: () => time,
    fetchImpl: async (url, options) => {
      const body = JSON.parse(options.body)
      requests.push({ url, body })
      assert.equal(options.method, 'POST')
      const base = 'https://fixture.api.tcloudbasegateway.com/auth/v1/verification'
      if (url === base) {
        assert.deepEqual(body, { phone_number: '+86 ' + phone, target: 'ANY' })
        return { ok: true, json: async () => ({ verification_id: 'fixture-id', expires_in: 600 }) }
      }
      assert.equal(url, base + '/verify')
      assert.equal(body.verification_id, 'fixture-id')
      const valid = body.verification_code === otp
      return { ok: valid, json: async () => valid ? { verification_token: 'verified' } : {} }
    }
  })
  const users = {
    list: async ({ envType, filter }) => {
      assert.equal(envType, 'prod')
      const [key, condition] = Object.entries(filter.where)[0]
      return { data: { records: rows.filter(row => row[key] === condition.$eq) } }
    },
    create: async ({ envType, data }) => {
      assert.equal(envType, 'prod')
      rows.push(data)
      return { data: { id: 'created' } }
    }
  }
  const run = async (data, id = openid) => handleRegistration(data, id, verification, () => users)
  global.wx = {
    getAccountInfoSync: () => ({ miniProgram: { envVersion: 'trial' } }),
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    showToast: msg => notices.push(msg),
    showModal: msg => { notices.push(msg); msg.success() },
    switchTab: ({ url }) => tabs.push(url),
    cloud: { callFunction: async ({ name, data }) => {
      calls.push({ name, data })
      if (name === 'registerDemoMember') return { result: { ok: true, environment: 'pre', user: { role: 'member' } } }
      assert.equal(name, 'registerMember')
      try { return { result: await run(data) } }
      catch (error) {
        if (!error.expose) throw error
        return { result: { ok: false, message: error.message } }
      }
    } }
  }
  let page
  global.Page = def => { page = { ...def, data: structuredClone(def.data), setData(patch) {
    for (const [key, value] of Object.entries(patch)) {
      if (key.startsWith('form.')) this.data.form[key.slice(5)] = value
      else this.data[key] = value
    }
  } } }
  const file = require.resolve('../pages/register/register')
  delete require.cache[file]
  require(file)
  page.onLoad({ role: 'member' })
  page.setData({ form: structuredClone(profile) })
  t.after(() => { page.onUnload(); delete global.wx; delete global.Page })
  return { page, calls, rows, requests, notices, storage, tabs, run, advance: ms => { time += ms } }
}

test('guest verifies a leading-zero code and becomes a member only after confirmed creation', async t => {
  const { page, rows, calls, storage, notices, tabs } = setup(t)
  assert.equal(auth.getUser().role, 'guest')
  await Promise.all([page.sendCode(), page.sendCode()])
  await page.sendCode()
  assert.equal(calls.length, 1)
  assert.equal(page.data.remaining, 60)
  assert.equal(rows.length, 0)
  page.onCodeInput({ detail: { value: otp } })
  await Promise.all([page.submit(), page.submit()])
  assert.deepEqual(calls.map(c => [c.name, c.data.action]), [['registerMember', 'send'], ['registerMember', 'register']])
  assert.equal(notices.at(-1).title, '注册成功')
  assert.deepEqual(tabs, ['/pages/member/member'])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].openid, openid)
  assert.equal(rows[0].role, 'member')
  assert.equal(rows[0].industrySelections[0].segmentId, 'traffic:0')
  assert.equal(auth.getUser().role, 'member')
  assert.equal(storage.has('previewRole'), false)
  for (const record of [rows[0], auth.getUser()]) {
    assert.equal(record.code, undefined)
    assert.equal(record.challenge, undefined)
  }
})

test('no SMS on invalid input and no profile on failure or phone change', async t => {
  const { page, calls, rows, notices } = setup(t)
  page.data.form.phone = '123'
  await page.sendCode()
  page.data.form.phone = phone
  await page.submit()
  assert.equal(calls.length, 0)
  await page.sendCode()
  page.onCodeInput({ detail: { value: '999999' } })
  await page.submit()
  assert.match(notices.at(-1).title, /校验失败/)
  page.onInput({ currentTarget: { dataset: { key: 'phone' } }, detail: { value: '13900000000' } })
  assert.equal(page.data.code, '')
  assert.equal(page.data.codeSent, false)
  await page.submit()
  assert.equal(calls.length, 2)
  assert.equal(rows.length, 0)
  assert.equal(auth.getUser().role, 'guest')
})

test('cloud ignores client role and openid and blocks duplicate registration', async t => {
  const { page, calls, run, rows } = setup(t)
  await page.sendCode()
  page.setData({ code: otp })
  await page.submit()
  const data = { ...calls[1].data, role: 'staff', openid: 'forged' }
  assert.equal((await run(data)).ok, true)
  const second = await run({ action: 'send', phone }, 'another')
  assert.equal((await run({ ...data, challenge: second.challenge }, 'another')).ok, false)
  assert.equal(rows.length, 1)
  rows.length = 0
  const newChallenge = await run({ action: 'send', phone })
  await run({ ...data, challenge: newChallenge.challenge })
  assert.equal(rows[0].role, 'member')
  assert.equal(rows[0].openid, openid)
})

test('expired, changed phone and different WeChat context never reach verification or create', async t => {
  const { run, requests, rows, advance } = setup(t)
  const { challenge } = await run({ action: 'send', phone })
  const data = { ...profile, action: 'register', challenge, code: otp, industrySelections: [{ segmentId: 'traffic:0', marketName: '交通', segmentName: '乘用车' }] }
  assert.equal((await run(data, '')).ok, false)
  await assert.rejects(run(data, 'other'), /重新获取/)
  await assert.rejects(run({ ...data, phone: '13900000000' }), /重新获取/)
  advance(600001)
  await assert.rejects(run(data), /过期/)
  assert.equal(requests.length, 1)
  assert.equal(rows.length, 0)
})

test('disabled registration and unconfirmed responses cannot trigger a success or fallback', async t => {
  const { page, notices, rows } = setup(t)
  delete process.env.ITW_MEMBER_REGISTRATION
  wx.cloud.callFunction = async ({ data }) => ({ result: await main(data) })
  await page.sendCode()
  assert.match(notices.at(-1).title, /暂未开放/)
  assert.equal(page.data.remaining, 0)
  wx.cloud.callFunction = async () => ({ result: { ok: true } })
  await page.sendCode()
  assert.equal(page.data.codeSent, false)
  assert.equal(rows.length, 0)
  assert.equal(auth.getUser().role, 'guest')
})

test('a preview application never imports the member form or grants membership', async t => {
  const { page, calls } = setup(t)
  await page.sendCode()
  page.setData({ code: otp })
  page.pickRole({ currentTarget: { dataset: { role: 'staff' } } })
  assert.equal(page.data.form.phone, undefined)
  page.setData({ form: { ...profile, dept: 'test' } })
  await page.submit()
  assert.equal(calls[1].name, 'registerDemoMember')
  assert.equal(calls[1].data.code, undefined)
  assert.equal(calls[1].data.challenge, undefined)
  assert.equal(auth.getUser().role, 'guest')
})
