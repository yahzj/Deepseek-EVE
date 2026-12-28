/*! 大鲸鱼-深空放置 | 作者 ya (yahzj) | 授权见 LICENSE.txt；第三方许可见 THIRD-PARTY-NOTICES.txt。 */
// 与预置首屏一样独立运行。白名单与 storage.ts、stationBackup.ts 保持一致。
(function () {
  'use strict'

  if (window.top !== window.self) return

  var MAIN = 'whale:idle:save'
  var BACKUP = /^whale:idle:backup:save-\d{8}-\d{6}(?:-\d+)?\.json$/
  var ORIGINAL = /^whale:idle:station-v1:save-station-(?:v1|crew|operations|frontier|siege|handover|workshop|science|recovery)-\d{1,16}(?:-\d+)?\.json$/
  var words = {
    brand: ['大鲸鱼 · 深空放置', 'Great Whale Idle'],
    title: ['存档救援', 'Save Recovery'],
    intro: ['只读取本浏览器在当前网址保存的进度。不会修改原档，也不会上传。', 'Download a copy of a save stored in this browser on this site. Nothing is changed or uploaded.'],
    scope: ['这里只列出浏览器里的副本。绑定的本地文件和云存档请另行核对。', 'Only browser saves appear here. Check linked files and cloud saves separately.'],
    import: ['确认副本已下载后，在新版浏览器中打开「设置 → 账户 → 存档管理」。先备份已有进度，再选择「加载存档文件」。请勿公开分享存档。', 'Check your downloads first. In an up-to-date browser, open Settings → Account → Save management. Back up your existing progress, then choose Load save file. Keep your save private.'],
    refresh: ['重新读取', 'Refresh'],
    main: ['浏览器主档', 'Main browser save'],
    backup: ['手动备份', 'Manual backups'],
    station: ['空间站升级前副本', 'Before station upgrades'],
    copy: ['副本 ', 'Copy '],
    saved: ['保存于 ', 'Saved '],
    download: ['下载原始副本', 'Download original copy'],
    missing: ['未找到浏览器主档。请确认使用的是原来的浏览器和游戏网址，先不要清除网站数据。', 'No main save found. Check that you are using the original browser and site. Keep your site data.'],
    denied: ['无法读取浏览器存储。请确认当前网址有权使用网站数据，再重新读取。请勿清除数据。', 'Cannot read browser storage. Allow this site to use its stored data, then refresh the list. Do not clear site data.'],
    empty: ['文件为空，无法下载。请查看其他备份。', 'This save is empty. Check for other backups.'],
    damaged: ['无法识别存档格式。仍可下载原文，但可能无法导入。', 'Unrecognized save format. You can keep a copy, but it may not import.'],
    changed: ['这份存档已更改或移除。请重新读取，核对后再下载。', 'This save has changed or was removed. Refresh the list and check it before downloading.'],
    blocked: ['无法下载副本。请保留网站数据，检查下载权限或更新原浏览器后重试。', 'Cannot download the copy. Keep your site data and check download permissions or update the original browser, then try again.'],
    encoding: ['这份存档含有无法原样导出的字符。请保留网站数据，并查看其他备份。', 'This save cannot be exported without changing some characters. Keep your site data and check the other backups.'],
    requested: ['已请求下载。请在下载列表中确认文件已保存。若没有文件，请检查下载权限。', 'Download requested. Check your downloads to confirm the file was saved. If it is missing, check download permissions.']
  }

  function id(name) { return document.getElementById(name) }
  function language() {
    try {
      var saved = localStorage.getItem('whale-idle:locale')
      if (saved === 'zh' || saved === 'en') return saved
    } catch (err) {}
    var languages = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]
    for (var i = 0; i < languages.length; i++) {
      var lang = String(languages[i]).slice(0, 2).toLowerCase()
      if (lang === 'zh' || lang === 'en') return lang
    }
    return 'zh'
  }
  var locale = language()
  function text(name) { return words[name][locale === 'en' ? 1 : 0] }

  function element(tag, className, value) {
    var el = document.createElement(tag)
    el.className = className
    if (value) el.textContent = value
    return el
  }
  function two(n) { return n < 10 ? '0' + n : String(n) }
  function dateLabel(stamp) {
    var d = new Date(stamp)
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) +
      ' ' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds())
  }

  // 只解析展示所需的时间。下载保留原始文本，含 BOM、空白和无法解析的内容。
  function record(key, raw) {
    var stamp = 0
    try {
      var data = JSON.parse(raw.replace(/^\uFEFF/, ''))
      if (data && data.format === 'whale-idle-save' && typeof data.version === 'number' &&
        data.state && typeof data.state === 'object' && !Array.isArray(data.state) &&
        typeof data.savedAtWallMs === 'number' && data.savedAtWallMs > 0 && data.savedAtWallMs <= 8640000000000000) {
        stamp = data.savedAtWallMs
      }
    } catch (err) {}
    return { key: key, raw: raw, stamp: stamp }
  }

  function read() {
    var main = localStorage.getItem(MAIN)
    var saves = { main: main === null ? null : record(MAIN, main), backup: [], station: [] }
    var keys = Object.create(null)
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i)
      var kind = BACKUP.test(key) ? 'backup' : ORIGINAL.test(key) ? 'station' : null
      if (!kind || keys[key]) continue
      keys[key] = true
      var raw = localStorage.getItem(key)
      if (raw !== null) saves[kind].push(record(key, raw))
    }
    return saves
  }

  function download(item, kind) {
    try {
      if (localStorage.getItem(item.key) !== item.raw) return 'changed'
    } catch (err) { return 'denied' }
    var url, link
    try {
      link = document.createElement('a')
      // Blob 会替换孤立的代理码元。遇到此类损坏时不能声称导出了原文。
      if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(item.raw)) return 'encoding'
      if (!('download' in link)) return 'blocked'
      url = URL.createObjectURL(new Blob([item.raw], { type: 'application/json' }))
      link.href = url
      link.download = 'whale-' + kind + '-' + (item.stamp ? dateLabel(item.stamp).replace(/[-: ]/g, '') + '-' : '') + Date.now() + '.json'
      document.body.appendChild(link)
      link.click()
      return 'requested'
    } catch (err) {
      return 'blocked'
    } finally {
      if (link && link.parentNode) link.parentNode.removeChild(link)
      if (url) setTimeout(function () { URL.revokeObjectURL(url) }, 10000)
    }
  }

  function row(item, kind, index) {
    var main = kind === 'main'
    var box = element('div', main ? 'record primary' : 'record')
    var info = element('div', 'info')
    var name = main ? text(kind) : text('copy') + (index + 1)
    var title = element('h2', '', name)
    if (item.raw && typeof TextEncoder === 'function') {
      var bytes = new TextEncoder().encode(item.raw).length
      title.appendChild(element('span', 'size', bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KiB'))
    }
    info.appendChild(title)
    if (item.stamp) info.appendChild(element('p', 'meta', text('saved') + dateLabel(item.stamp)))
    else info.appendChild(element('p', 'warning', text(item.raw ? 'damaged' : 'empty')))
    box.appendChild(info)
    if (item.raw) {
      var button = element('button', '', text('download'))
      var note = element('p', '')
      note.setAttribute('role', 'status')
      info.id = kind + '-' + index
      button.type = 'button'
      button.setAttribute('aria-describedby', info.id)
      button.onclick = function () {
        var result = download(item, kind)
        note.className = result === 'requested' ? 'notice' : 'warning'
        note.textContent = text(result)
      }
      box.appendChild(button)
      box.appendChild(note)
    }
    return box
  }

  function refresh() {
    var list = id('records')
    list.textContent = ''
    id('status').textContent = ''
    var saves
    try { saves = read() }
    catch (err) { id('status').textContent = text('denied'); return }
    if (saves.main) list.appendChild(row(saves.main, 'main', 0))
    else id('status').textContent = text('missing')
    ;['backup', 'station'].forEach(function (kind) {
      var items = saves[kind]
      if (!items.length) return
      var group = element('details', '')
      group.open = !saves.main || !saves.main.stamp
      group.appendChild(element('summary', '', text(kind) + ' · ' + items.length))
      items.sort(function (a, b) { return b.stamp - a.stamp || b.key.localeCompare(a.key) })
      items.forEach(function (item, index) { group.appendChild(row(item, kind, index)) })
      list.appendChild(group)
    })
  }

  function show() {
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN'
    document.title = text('brand') + ' · ' + text('title')
    ;['brand', 'title', 'intro', 'scope', 'import', 'refresh'].forEach(function (key) {
      id(key).textContent = text(key)
    })
    id('site').textContent = location.host
    id('language').textContent = locale === 'en' ? '中文' : 'English'
    id('language').hidden = id('bar').hidden = id('help').hidden = false
    refresh()
  }

  id('language').onclick = function () { locale = locale === 'en' ? 'zh' : 'en'; show() }
  id('refresh').onclick = refresh
  window.addEventListener('pageshow', function (e) { if (e.persisted) refresh() })
  show()
})()
