// CloudBase 图片字段可为文件 ID、文件描述对象或图片数组。网页不能直接显示 cloud://。
;(function (root) {
  function source(value, depth = 0) {
    if (!value || depth > 7) return ''
    if (typeof value === 'string') {
      const s = value.trim()
      if (/^(https?|cloud):\/\/[^\s"'<>]+$/i.test(s)) return s
      if (/^[\[{" ]/.test(s)) {
        try { return source(JSON.parse(s), depth + 1) } catch (_) { return '' }
      }
      return ''
    }
    if (typeof value !== 'object') return ''
    const values = Array.isArray(value) ? value :
      ['fileID','fileId','file_id','cloudPath','tempFileURL','download_url','url','src','value'].map(key => value[key])
    for (const child of values) {
      const url = source(child, depth + 1)
      if (url) return url
    }
    return ''
  }

  async function resolve(records, getUrls, native = false) {
    const inputs = records.map(m => source(m.backgroundImageFile) || source(m.backgroundImage))
    const ids = [...new Set(inputs.filter(url => url.startsWith('cloud://')))]
    const urls = new Map()
    for (let i = 0; i < ids.length; i += 50) {
      try {
        const result = await getUrls({ fileList: ids.slice(i, i + 50) })
        for (const row of result.fileList || result.data?.fileList || []) {
          const id = row.fileID || row.fileId || row.file_id || row.cloudPath
          const url = source(row.tempFileURL || row.download_url || row.url)
          if (/^https?:/.test(url)) urls.set(id, url)
        }
      } catch (_) {
        // 单张图片或存储服务故障不能中断整个首页。
      }
    }
    return records.map((record, index) => {
      const src = inputs[index]
      const backgroundImage = src.startsWith('cloud://') ? urls.get(src) || (native ? src : '') : src
      return { ...record, backgroundImage, imageConfigured: !!src }
    })
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { resolve, source }
  else root.itwHomeImages = { resolve, source }
})(typeof window === 'undefined' ? null : window)
