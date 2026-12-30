// CloudBase 图片字段可为文件 ID、文件描述对象或图片数组。网页不能直接显示 cloud://。
;(function (root) {
  function source(value, depth = 0, webOnly = false) {
    if (!value || depth > 7) return ''
    if (typeof value === 'string') {
      const s = value.trim()
      if (/^https?:\/\/[^\s"'<>\\/]+(?:\/[^\x00-\x1f"<>\\]*)?$/i.test(s)) return s.replace(/ /g,'%20')
      if (!webOnly && /^cloud:\/\/[^\s"'<>\\/]+(?:\/[^\x00-\x1f"<>\\]*)?$/.test(s)) return s
      if (/^[\[{" ]/.test(s)) {
        try { return source(JSON.parse(s), depth + 1, webOnly) } catch (_) { return '' }
      }
      return ''
    }
    if (typeof value !== 'object') return ''
    const values = Array.isArray(value) ? value :
      ['fileID','fileId','file_id','cloudPath','tempFileURL','tempFileUrl','download_url','url','src','value','file'].map(key => value[key])
    for (const child of values) {
      const url = source(child, depth + 1, webOnly)
      if (url) return url
    }
    return ''
  }

  async function fileUrls(inputs, getUrls) {
    const ids = [...new Set(inputs.filter(url => url.startsWith('cloud://')))]
    const urls = new Map()
    for (let i = 0; i < ids.length; i += 50) {
      try {
        const result = await getUrls({ fileList: ids.slice(i, i + 50) })
        for (const row of result.fileList || result.data?.fileList || []) {
          const id = row.fileID || row.fileId || row.file_id || row.cloudPath
          const url = source(row, 0, true)
          if (id && url) urls.set(id, url)
        }
      } catch (_) {
        // 存储请求失败时保留其它批次的图片和页面文字。
      }
    }
    return urls
  }

  async function productPhotos(records, getUrls, native = false) {
    const fields = records.map(r => r.productImages ?? r.productImage ?? r.image ?? r.img)
    const inputs = fields.map(field => source(field))
    const urls = await fileUrls(inputs, getUrls)
    return inputs.map((src, i) => src.startsWith('cloud://')
      ? urls.get(src) || source(fields[i], 0, true) || (native ? src : '')
      : src)
  }

  async function resolve(records, getUrls, native = false) {
    const inputs = records.map(m => source(m.backgroundImageFile) || source(m.backgroundImage))
    const urls = await fileUrls(inputs, getUrls)
    return records.map((record, index) => {
      const src = inputs[index]
      const backgroundImage = src.startsWith('cloud://') ? urls.get(src) || (native ? src : '') : src
      return { ...record, backgroundImage, imageConfigured: !!src }
    })
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { resolve, source, productPhotos }
  else root.itwHomeImages = { resolve, source, productPhotos }
})(typeof window === 'undefined' ? null : window)
