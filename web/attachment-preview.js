// Application attachments are rendered locally. Never navigate to signed file URLs.
(() => {
  const dialog = document.getElementById('attachment-view')
  const get = id => document.getElementById('attachment-' + id)
  const area = get('area'), status = get('status'), title = get('title')
  const prev = get('prev'), next = get('next'), zoom = get('zoom')
  let current = null
  let pdfLibrary

  const isImage = el => el.dataset.kind === 'image' ||
    [el.dataset.url,el.dataset.name].some(s => /\.(?:png|jpe?g|jfif|gif|webp|bmp|avif|svg)(?:[?#]|$)/i.test(s || ''))
  const valid = url => /^https?:\/\//i.test(url) || /^demo\/(?:figure-[12]\.png|attachment-check\.pdf)$/.test(url)
  const message = text => {
    const note = document.createElement('p')
    note.textContent = text
    area.replaceChildren(note)
  }

  function reset() {
    const view = current
    current = null
    if (!view) return
    view.controller.abort()
    view.paint?.cancel()
    view.task?.destroy().catch(() => {})
    if (view.objectURL) URL.revokeObjectURL(view.objectURL)
    area.replaceChildren()
  }

  function close(pop = false) {
    if (!current) return
    const returnTo = current.trigger
    reset()
    dialog.close()
    if (returnTo.isConnected) returnTo.focus({ preventScroll: true })
    if (!pop && history.state?.itwAttachment) history.back()
  }

  function toolbar(view) {
    const unit = view.photos ? '张' : '页'
    title.textContent = (view.photoNames ? view.photoNames[view.index] : view.trigger.dataset.name) || (view.photos ? '图片预览' : '文件预览')
    status.textContent = view.count ? view.index + 1 + ' / ' + view.count : ''
    prev.disabled = view.index === 0
    next.disabled = view.index + 1 >= view.count
    prev.setAttribute('aria-label', '上一' + unit)
    next.setAttribute('aria-label', '下一' + unit)
    zoom.textContent = view.large ? '还原' : '放大'
    zoom.disabled = !view.count
  }

  function display(view, el) {
    el.style.width = view.large ? '200%' : '100%'
    area.replaceChildren(el)
    area.scrollTop = 0
    area.scrollLeft = view.large ? area.clientWidth / 2 : 0
  }

  function failure(view, text) {
    if (current !== view) return
    message(text)
    if (!view.photos) view.count = 0
    toolbar(view)
    const retry = document.createElement('button')
    retry.textContent = '重新加载'
    retry.onclick = () => open(view.trigger, true)
    area.firstChild.appendChild(retry)
  }

  async function show(view) {
    const token = ++view.sequence
    view.paint?.cancel()
    toolbar(view)
    message('正在加载…')
    const stale = () => current !== view || view.sequence !== token
    if (view.photos) {
      const img = new Image()
      img.alt = '应用图片 ' + (view.index + 1)
      img.onload = () => { if (!stale()) display(view, img) }
      img.onerror = () => { if (!stale()) failure(view, '图片暂时无法显示，请刷新后重试。') }
      img.src = view.photos[view.index]
      return
    }
    try {
      const page = await view.pdf.getPage(view.index + 1)
      if (stale()) return
      const base = page.getViewport({scale:1})
      const width = area.clientWidth * (view.large ? 2 : 1)
      const scale = Math.min(width * Math.min(window.devicePixelRatio || 1, 2.5) / base.width,
        4096 / Math.max(base.width, base.height), Math.sqrt(6000000 / (base.width * base.height)))
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      canvas.setAttribute('aria-label', 'PDF 第 ' + (view.index + 1) + ' 页')
      view.paint = page.render({canvasContext:canvas.getContext('2d'), viewport})
      await view.paint.promise
      if (!stale()) display(view, canvas)
      page.cleanup()
    } catch (_) {
      if (!stale()) failure(view, '这一页无法显示，请重新加载。')
    }
  }

  async function open(trigger, retry = false) {
    const url = trigger.dataset.url
    reset()
    const view = current = {trigger, index:0, count:0, large:false, sequence:0, controller:new AbortController()}
    if (!retry) {
      document.querySelectorAll('#body video').forEach(el => el.pause())
      dialog.showModal()
      try { history.pushState({itwAttachment:true}, '') } catch (_) {}
    }
    toolbar(view)
    if (!valid(url)) return message('附件暂不可用，请关闭预览后刷新。')
    if (isImage(trigger)) {
      const group = trigger.closest('.g2, .upload-list')
      const items = group ? [...group.querySelectorAll('[data-act="preview"]')]
        .filter(el => isImage(el) && valid(el.dataset.url)) : [trigger]
      Object.assign(view, {photos:items.map(el=>el.dataset.url), photoNames:items.map(el=>el.dataset.name),
        index:Math.max(0,items.indexOf(trigger)), count:items.length})
      return show(view)
    }
    message('正在加载文件…')
    try {
      const response = await fetch(url, {signal:view.controller.signal, credentials:'omit', referrerPolicy:'no-referrer'})
      if (!response.ok) throw new Error('attachment')
      const blob = await response.blob()
      if (current !== view) return
      if (/^image\//i.test(blob.type)) {
        view.objectURL = URL.createObjectURL(blob)
        view.photos = [view.objectURL]
        view.count = 1
        return show(view)
      }
      if (!(await blob.slice(0,1024).text()).includes('%PDF-')) {
        if (current === view) message('网页暂不支持此格式，请使用 PDF 或图片。')
        return
      }
      pdfLibrary ||= import(new URL('web/pdfjs/pdf.min.js', document.baseURI).href)
      const [pdfjs, data] = await Promise.all([pdfLibrary, blob.arrayBuffer()])
      if (current !== view) return
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('web/pdfjs/pdf.worker.min.js', document.baseURI).href
      view.task = pdfjs.getDocument({data, isEvalSupported:false, useWasm:false, useSystemFonts:true})
      const pdf = await view.task.promise
      if (current !== view) return
      view.pdf = pdf
      view.count = pdf.numPages
      return show(view)
    } catch (err) {
      if (current !== view) return
      if (err.name === 'PasswordException') return message('这份 PDF 已加密，暂时无法预览。')
      failure(view, '文件加载失败，请检查网络，或关闭预览并刷新应用。')
    }
  }

  function move(step) {
    if (!current || current.index + step < 0 || current.index + step >= current.count) return
    current.index += step
    current.large = false
    show(current)
  }
  prev.onclick = () => move(-1)
  next.onclick = () => move(1)
  zoom.onclick = () => {
    if (!current || !current.count) return
    current.large = !current.large
    show(current)
  }
  get('close').onclick = () => close()
  dialog.addEventListener('cancel', e => { e.preventDefault(); close() })
  window.addEventListener('popstate', () => close(true))
  dialog.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') move(-1)
    if (e.key === 'ArrowRight') move(1)
  })
  let start
  area.addEventListener('touchstart', e => { start = e.touches.length === 1 ? e.touches[0] : null }, {passive:true})
  area.addEventListener('touchend', e => {
    if (!start || !current || current.large) return
    const dx = e.changedTouches[0].clientX - start.clientX
    const dy = e.changedTouches[0].clientY - start.clientY
    if (Math.abs(dx) > Math.max(50,Math.abs(dy)*1.5)) move(dx < 0 ? 1 : -1)
    start = null
  })
  window.ITWAttachment = {open}
})()
