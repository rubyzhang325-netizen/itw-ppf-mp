const { createHmac, timingSafeEqual } = require('node:crypto')

function inputError(message) {
  return Object.assign(new Error(message), { expose: true })
}

function phoneVerification({ env, secret, fetchImpl = fetch, now = Date.now }) {
  if (!/^[a-z0-9-]+$/.test(env ?? '') || Buffer.byteLength(secret ?? '') < 32) {
    throw new Error('手机号验证服务尚未配置')
  }

  const base = `https://${env}.api.tcloudbasegateway.com/auth/v1/verification`
  const signature = value => createHmac('sha256', secret).update(value).digest()
  const validPhone = phone => typeof phone === 'string' && /^1\d{10}$/.test(phone)

  async function post(path, data) {
    const response = await fetchImpl(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(8000)
    })
    const result = await response.json()
    if (!response.ok) {
      throw inputError(path ? '验证码校验失败，请检查验证码或重新获取' : '验证码未发送，请稍后重试')
    }
    return result
  }

  return {
    async send({ phone, openid }) {
      if (!openid || !validPhone(phone)) throw inputError('请输入有效的手机号码')
      const result = await post('', { phone_number: '+86 ' + phone, target: 'ANY' })
      if (typeof result.verification_id !== 'string' || !result.verification_id) {
        throw new Error('CloudBase 未返回验证码请求编号')
      }
      const expiresIn = Number.isInteger(result.expires_in) && result.expires_in > 0
        ? Math.min(result.expires_in, 600)
        : 600
      const payload = Buffer.from(JSON.stringify({
        verificationId: result.verification_id,
        expiresAt: now() + expiresIn * 1000
      })).toString('base64url')
      const mac = signature(JSON.stringify([openid, phone, payload])).toString('base64url')
      return { challenge: payload + '.' + mac, expiresIn }
    },

    async verify({ phone, openid, challenge, code }) {
      if (!openid || !validPhone(phone) || typeof code !== 'string' || !/^\d{6}$/.test(code) ||
          typeof challenge !== 'string' || !/^[\w-]+\.[\w-]{43}$/.test(challenge) || challenge.length > 4096) {
        throw inputError('请先获取验证码，再填写 6 位数字')
      }
      const [payload, mac] = challenge.split('.')
      const expected = signature(JSON.stringify([openid, phone, payload]))
      const actual = Buffer.from(mac, 'base64url')
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        throw inputError('请为当前手机号重新获取验证码')
      }
      const proof = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
      if (proof.expiresAt <= now()) throw inputError('验证码已过期，请重新获取')
      const result = await post('/verify', {
        verification_id: proof.verificationId,
        verification_code: code
      })
      if (typeof result.verification_token !== 'string' || !result.verification_token) {
        throw new Error('CloudBase 未确认手机号验证')
      }
      return phone
    }
  }
}

module.exports = { phoneVerification }
