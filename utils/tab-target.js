// switchTab URLs cannot contain query parameters. Consume this selection once onShow.
let pending = null
function open(target) {
  pending = target
  wx.switchTab({
    url: '/pages/' + target.page + '/' + target.page,
    fail() { if (pending === target) pending = null }
  })
}
function take(page) {
  if (!pending || pending.page !== page) return null
  const q = pending.q
  pending = null
  return q
}
module.exports = { open, take }
