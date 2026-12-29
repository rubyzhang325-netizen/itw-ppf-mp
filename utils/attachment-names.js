// Keep the name with its storage ID, even if the temporary URLs arrive out of order.
const attachmentNames = (() => {
  function decode(s) {
    try { return decodeURIComponent(s) } catch (_) { return s }
  }
  function leaf(s) {
    const parts = s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').split(/[\\/]/)
    return parts[parts.length-1].trim()
  }
  function explicit(data) {
    if (!data || typeof data !== 'object') return ''
    const value = [data.originalFileName,data.originalFilename,data.originalName,data.originName,
      data.original_name,data.fileName,data.filename,data.file_name,data.name,data.meta?.fileName]
      .find(v => typeof v === 'string' && v.trim() && !v.includes('://'))
    if (!value) return ''
    return leaf(/%[0-9a-f]{2}/i.test(value) ? decode(value) : value)
  }
  function fromURL(src) {
    if (!src) return ''
    const query = String(src).split('#')[0].split('?')[1] || ''
    for (const part of query.split('&')) {
      const pos = part.indexOf('=')
      if (pos < 0) continue
      const key = part.slice(0,pos).toLowerCase()
      const val = decode(part.slice(pos+1).replace(/\+/g,' '))
      if (key === 'filename' || key === 'file_name') return leaf(val)
      if (key === 'response-content-disposition') {
        const encoded = val.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)
        const plain = val.match(/filename\s*=\s*(?:"([^"]+)"|([^;]+))/i)
        if (encoded) return leaf(decode(encoded[1]))
        if (plain) return leaf(plain[1] || plain[2])
      }
    }
    const path = String(src).split(/[?#]/)[0].replace(/^[a-z]+:\/\/[^/]*\/?/i,'')
    const name = leaf(decode(path))
    if (!/\.[a-z0-9]{1,10}$/i.test(name)) return ''
    // Do not present generated object IDs or signed request parameters as upload names.
    if (/^(?:[a-f\d-]{24,}|\d{13}|wxfile_[a-f\d]+)\.[a-z0-9]+$/i.test(name)) return ''
    return name.replace(/^(?:[a-f\d]{32,}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}|\d{13})[_-](?=.+\.)/i,'')
  }
  function collect(value) {
    const files = new Map()
    function visit(raw, inherited = '', backup = '') {
      if (!raw) return
      if (Array.isArray(raw)) {
        raw.forEach(v => visit(v,raw.length === 1 ? inherited : '',raw.length === 1 ? backup : ''))
      } else if (typeof raw === 'object') {
        const url = raw.tempFileURL || raw.download_url || raw.url || raw.src
        const storage = [raw.fileID, raw.fileId, raw.cloudPath].find(s=>typeof s==='string' && /^(?:cloud|https?):\/\//i.test(s))
        visit(storage || url || raw.value,
          explicit(raw) || inherited, typeof url === 'string' ? url : backup)
      } else if (typeof raw === 'string') {
        const id = raw.trim()
        if (/^[\[{]/.test(id)) {
          try { visit(JSON.parse(id),inherited,backup) } catch (_) { /* invalid attachment */ }
          return
        }
        if (!/^(?:cloud|https?):\/\//i.test(id)) return
        const prior = files.get(id)
        files.set(id,{id, name:prior?.name || inherited, backup:prior?.backup || backup})
      }
    }
    visit(value)
    return [...files.values()]
  }
  function label(file, url, meta) {
    return file.name || explicit(meta) || fromURL(file.id) || fromURL(file.backup) || fromURL(url)
  }
  return {collect,label,fromURL}
})()
if (typeof module !== 'undefined' && module.exports) module.exports = attachmentNames
else window.itwAttachmentNames = attachmentNames
