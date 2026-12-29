/*! 大鲸鱼-深空放置 | 作者 ya (yahzj) | 授权见 LICENSE.txt；第三方许可见 THIRD-PARTY-NOTICES.txt。 */
/* 首屏预置脚本：业务包加载前就开始值班。
 * 负责：真实等待秒数、断网/脚本无法解析/长时间无响应的自检代号、一键反馈、备用入口。
 * SG-01 / SG-02 / SG-03 的玩家文案只在这里（那时业务包与本地化表都还没加载）；
 * 其余代号在 packages/data/src/l10n/table.ts，代号对照见 docs/boot-codes.md。 */
(function () {
  'use strict'

  var FEEDBACK_ENDPOINT = 'https://game.bajibaji.party:7777/api/feedback'
  var SLOW_MS = 15000
  var WAIT_MS = 75000
  try {
    var connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection
    var effective = connection && connection.effectiveType ? String(connection.effectiveType) : ''
    if (effective === 'slow-2g' || effective === '2g') WAIT_MS = 150000
    else if (effective === '3g') WAIT_MS = 110000
  } catch (err) {}
  var SELF_HOSTS = ['game.bajibaji.party', '123.207.188.192']

  // 表运行时还未加载，语言顺序与 i18n/locale.tsx 的 loadLocale 保持一致。
  function loadLocale() {
    try {
      var saved = localStorage.getItem('whale-idle:locale')
      if (saved === 'zh' || saved === 'en') return saved
    } catch (err) {}
    try {
      var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]
      for (var i = 0; i < list.length; i += 1) {
        var lang = String(list[i] || '').slice(0, 2).toLowerCase()
        if (lang === 'zh' || lang === 'en') return lang
      }
    } catch (err) {}
    return 'zh'
  }

  var locale = loadLocale()
  function pick(zh, en) {
    return locale === 'en' ? en : zh
  }

  function showSplash() {
    document.documentElement.lang = pick('zh-CN', 'en')
    document.title = pick('大鲸鱼-深空放置（网页版）', 'Great Whale Idle (Web)')
    if (locale === 'en') {
      var labels = document.querySelectorAll('#boot-splash [data-boot-en]')
      for (var i = 0; i < labels.length; i += 1) {
        labels[i].textContent = labels[i].getAttribute('data-boot-en')
      }
    }
    var loading = byId('boot-loading')
    var panel = byId('boot-panel')
    if (loading) loading.hidden = true
    if (panel) panel.hidden = false
  }

  // ⟪文案调整 2026-12-28⟫ 等待可自行恢复，只有明确失败才中断提示。
  var COPY = {
    offline: {
      title: pick('通讯阵列离线', 'Communications array offline'),
      advice: pick('旗舰当前没有联网，无法同步引擎固件。连上网络后点「重新自检」。', 'The flagship is offline and cannot sync its firmware. Reconnect and select Run Diagnostics Again.')
    },
    unsupported: {
      title: pick('当前浏览器无法运行游戏', 'This browser cannot run the game'),
      advice: pick('请用最新版浏览器打开原网址。在应用内打开时，请改用系统浏览器，或更新 Android 系统 WebView。请保留原浏览器的存档。', 'Open the same address in an up-to-date browser. If you are in an app, use your system browser or update Android System WebView. Keep the save in your original browser.')
    },
    resource: {
      title: pick('引擎包载入失败', 'Engine download failed'),
      advice: pick('网络中断或缓存过期都可能导致固件载入失败。请点「重新自检」。', 'The connection may have dropped or the cached firmware may be out of date. Select Run Diagnostics Again.')
    },
    runtime: {
      title: pick('星门引擎启动失败', 'The stargate engine failed to start'),
      advice: pick('请重新自检。如果仍然无法启动，可以展开「诊断与反馈」提交问题。', 'Run diagnostics again. If the engine still cannot start, open Diagnostics and Feedback to report the issue.')
    }
  }
  var supportsModules = typeof HTMLScriptElement !== 'undefined' && 'noModule' in HTMLScriptElement.prototype
  var unsupported = !supportsModules || typeof structuredClone !== 'function' ||
    typeof Object.hasOwn !== 'function' || typeof Array.prototype.at !== 'function'

  function nowMs() {
    return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
  }

  var startedAt = nowMs()
  var handedOver = false
  var received = false
  var failed = false
  var tickTimer = 0
  var probeTimer = 0
  var downloadTimer = 0
  var slowMode = false
  var waiting = false
  var downloadExpectedBytes = null
  var downloadMeasuredSrc = ''

  function byId(id) {
    return document.getElementById(id)
  }

  function setText(id, text) {
    var el = byId(id)
    if (el) el.textContent = text
  }

  function show(id, visible) {
    var el = byId(id)
    if (el) el.hidden = !visible
  }

  function elapsedSeconds() {
    return Math.max(0, Math.round((nowMs() - startedAt) / 1000))
  }

  function setStatus(text) {
    setText('boot-status-text', text)
  }

  function setFill(percent) {
    var el = byId('boot-track-fill')
    if (el) el.style.width = percent + '%'
  }

  function formatDownloadBytes(value) {
    if (!value || value < 1024) return Math.max(0, Math.round(value || 0)) + ' B'
    if (value < 1024 * 1024) return (value / 1024).toFixed(value >= 10 * 1024 ? 0 : 1) + ' KB'
    return (value / (1024 * 1024)).toFixed(value >= 10 * 1024 * 1024 ? 0 : 1) + ' MB'
  }

  function setDownloadStats(loadedBytes, totalBytes, resourceCount, completedResources, active) {
    var loaded = Math.max(0, Math.floor(loadedBytes || 0))
    var total = typeof totalBytes === 'number' && isFinite(totalBytes) ? Math.max(0, Math.floor(totalBytes)) : null
    var count = Math.max(0, Math.floor(resourceCount || 0))
    var completed = Math.max(0, Math.floor(completedResources || 0))
    var percent = total !== null && total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : null
    if (window.__WHALE_BOOT__) {
      window.__WHALE_BOOT__.download = {
        loadedBytes: loaded,
        totalBytes: total,
        resourceCount: count,
        completedResources: completed,
        active: !!active
      }
    }
    var fill = byId('boot-download-fill')
    var track = byId('boot-download-track')
    if (fill) fill.style.width = (percent === null ? 34 : percent) + '%'
    if (track) {
      track.className = 'boot-splash__track boot-splash__download-track' + (percent === null || active ? ' is-indeterminate' : '')
      if (percent === null) {
        if (typeof track.removeAttribute === 'function') track.removeAttribute('aria-valuenow')
      } else if (typeof track.setAttribute === 'function') {
        track.setAttribute('aria-valuenow', String(percent))
      }
    }
    setText('boot-download-value', percent === null ? '…' : percent + '%')
    setText('boot-download-bytes', total !== null
      ? pick('已下载 ' + formatDownloadBytes(loaded) + ' / ' + formatDownloadBytes(total), 'Downloaded ' + formatDownloadBytes(loaded) + ' / ' + formatDownloadBytes(total))
      : loaded > 0
        ? pick('已收到 ' + formatDownloadBytes(loaded), 'Received ' + formatDownloadBytes(loaded))
        : pick('正在测量下载总量…', 'Measuring total download…'))
    setText('boot-download-resources', pick('已完成资源 ' + completed + ' / ' + count, 'Resources complete ' + completed + ' / ' + count))
  }

  function sameResourceUrl(left, right) {
    if (!left || !right) return false
    try {
      var a = new URL(left, document.baseURI)
      var b = new URL(right, document.baseURI)
      a.hash = ''
      b.hash = ''
      return a.href === b.href
    } catch (err) {
      return left.split('#')[0] === right.split('#')[0]
    }
  }

  function entryScriptUrl() {
    var entry = document.querySelector('script[type="module"]')
    return entry && (entry.src || entry.getAttribute('src')) ? (entry.src || entry.getAttribute('src')) : ''
  }

  function syncDownloadStatus() {
    var src = entryScriptUrl()
    if (!src || typeof performance === 'undefined' || !performance.getEntriesByType) {
      setDownloadStats(0, downloadExpectedBytes, 0, 0, true)
      return
    }
    if (window.__WHALE_BOOT__) window.__WHALE_BOOT__.entrySrc = src
    if (downloadMeasuredSrc !== src) {
      downloadMeasuredSrc = src
      if (typeof fetch === 'function') {
        try {
          fetch(src, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin', redirect: 'error' }).then(function (res) {
            var length = res.headers && res.headers.get ? res.headers.get('content-length') : null
            var parsed = Number(length)
            if (res.ok && isFinite(parsed) && parsed > 0) downloadExpectedBytes = parsed
            syncDownloadStatus()
          }, function () {})
        } catch (err) {}
      }
    }
    var entries = performance.getEntriesByType('resource')
    var candidate = null
    for (var i = entries.length - 1; i >= 0; i -= 1) {
      if (sameResourceUrl(entries[i].name, src)) {
        candidate = entries[i]
        break
      }
    }
    var loaded = candidate ? Math.max(Number(candidate.encodedBodySize) || 0, Number(candidate.transferSize) || 0) : 0
    var total = downloadExpectedBytes
    if (total === null && candidate && Number(candidate.encodedBodySize) > 0 && candidate.responseEnd > 0) total = Number(candidate.encodedBodySize)
    if (total !== null && loaded > total) loaded = total
    var complete = !!candidate && candidate.responseEnd > 0
    setDownloadStats(loaded, total, candidate ? 1 : 0, complete ? 1 : 0, !complete)
  }

  function clearTimers() {
    if (tickTimer) { clearInterval(tickTimer); tickTimer = 0 }
    if (probeTimer) { clearTimeout(probeTimer); probeTimer = 0 }
    if (downloadTimer) { clearInterval(downloadTimer); downloadTimer = 0 }
    document.removeEventListener('visibilitychange', syncStatus)
  }

  function waited(seconds) {
    return pick('已等待 ' + seconds + ' 秒', 'Waiting ' + seconds + ' s')
  }

  function checkCode(code) {
    return pick('自检代号 ', 'Diagnostic code ') + code
  }

  function publicSummary(code, seconds, reason) {
    var host = location.hostname
    var site = host === 'yahzj.github.io' ? 'Pages' : location.origin === 'https://game.bajibaji.party:7777' ? '7777' : 'Web'
    var build = /\/assets\/index-([A-Za-z0-9_-]{8,12})\.js$/.exec(entryScriptSrc().split(/[?#]/)[0])
    return [
      checkCode(code),
      pick('同步星门引擎包', 'Syncing the stargate engine package'),
      waited(seconds),
      site + ' · ' + (build ? build[1] : 'web') + ' · ' + reason + ' · ' +
        (retried ? pick('已重试', 'Retried') : pick('未重试', 'No retry'))
    ].join('\n')
  }

  function localDiagnostics(summary, detail) {
    var lines = [
      pick('本地诊断，请勿公开分享', 'Local diagnostics — keep private'),
      summary,
      pick('平台：web', 'Platform: web'),
      pick('地址：', 'Address: ') + location.origin + location.pathname,
      pick('引擎包：', 'Engine bundle: ') + entryScriptSrc(),
      navigator.onLine ? pick('联网：在线', 'Network: Online') : pick('联网：离线', 'Network: Offline'),
      pick('浏览器：', 'Browser: ') + navigator.userAgent
    ]
    if (detail) lines.push(pick('详情：', 'Details: ') + detail)
    return lines.join('\n')
  }

  function copyText(text, done) {
    var fallback = function () {
      try {
        var area = document.createElement('textarea')
        area.value = text
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        var ok = document.execCommand('copy')
        document.body.removeChild(area)
        done(ok)
      } catch (err) {
        done(false)
      }
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { done(true) }, fallback)
        return
      }
    } catch (err) {
    }
    fallback()
  }

  function note(text) {
    setText('boot-fail-note', text)
  }

  function fallbackEntry() {
    var host = location.hostname
    if (host.slice(-10) === '.github.io') return 'https://game.bajibaji.party:7777/'
    for (var i = 0; i < SELF_HOSTS.length; i += 1) {
      if (SELF_HOSTS[i] === host) return 'https://yahzj.github.io/Deepseek-EVE/'
    }
    return null
  }

  function sendFeedback(button, code, summary) {
    if (button.disabled) return
    if (typeof fetch !== 'function') {
      note(pick('当前浏览器不支持提交反馈。请更新浏览器后再试。', 'This browser cannot send reports. Update your browser and try again.'))
      return
    }
    button.disabled = true
    note(pick('正在提交到 GitHub……', 'Posting to GitHub…'))
    var timer
    function submitFailed() {
      clearTimeout(timer)
      button.disabled = false
      note(pick('无法确认是否提交成功，请检查网络连接。', 'Couldn’t confirm submission. Check your connection.'))
    }
    try {
      var options = {
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'bug',
          text: summary,
          images: [],
          meta: { version: 'web', platform: 'web', bootCode: code }
        })
      }
      if (typeof AbortController === 'function') {
        var controller = new AbortController()
        options.signal = controller.signal
        timer = setTimeout(function () { controller.abort() }, 60000)
      }
      fetch(FEEDBACK_ENDPOINT, options).then(function (res) {
        if (!res.ok) return null
        return res.json()
      }).then(function (payload) {
        clearTimeout(timer)
        if (!payload || payload.ok !== true) {
          button.disabled = false
          note(pick('暂时无法提交到 GitHub，请稍后再试。', 'Couldn’t submit to GitHub. Please try again later.'))
          return
        }
        note(pick('反馈已在 GitHub 上公开。', 'Your report is public on GitHub.'))
      }, submitFailed)
    } catch (err) {
      submitFailed()
    }
  }

  var summary = ''
  function preview(code, reason) {
    summary = publicSummary(code, elapsedSeconds(), reason)
    setText('boot-summary', summary)
  }

  function showOptions(code, reason, detail, allowBackup) {
    show('boot-options', true)
    var link = byId('boot-fallback')
    var fallback = allowBackup && fallbackEntry()
    show('boot-switch-note', !!fallback)
    show('boot-fallback', !!fallback)
    if (link && fallback) link.href = fallback
    var retry = byId('boot-retry')
    show('boot-retry', !unsupported)
    if (retry) retry.onclick = function () { location.reload() }
    setText('boot-report', pick('公开提交到 GitHub', 'Post publicly to GitHub'))
    setText('boot-copy', pick('复制本地诊断', 'Copy local diagnostics'))
    preview(code, reason)
    var report = byId('boot-report')
    if (report) report.onclick = function () { sendFeedback(report, code, summary) }
    var copyBtn = byId('boot-copy')
    if (copyBtn) copyBtn.onclick = function () {
      copyText(localDiagnostics(summary, detail), function (ok) {
        note(ok
          ? pick('本地诊断已复制，请勿公开分享。', 'Local diagnostics copied. Keep them private.')
          : pick('复制失败，请记下自检代号。', 'Copy failed. Write down the diagnostic code.'))
      })
    }
  }

  function fail(reason, detail) {
    if (failed || handedOver || (received && (reason !== 'runtime' || !byId('boot-splash')))) return
    failed = true
    clearTimers()
    hideSlowHint()
    var splash = byId('boot-splash')
    if (splash) splash.className = 'boot-splash is-failed'
    var code = reason === 'offline' ? 'SG-02' : 'SG-03'
    var copy = unsupported ? COPY.unsupported : COPY[reason] || COPY.resource
    setText('boot-fail-title', copy.title)
    setText('boot-fail-advice', copy.advice)
    setText('boot-fail-code', checkCode(code) + ' · ' + waited(elapsedSeconds()))
    show('boot-fail', true)
    showOptions(code, reason, detail, !unsupported && reason !== 'offline')
    try { console.error('[boot] ' + code, detail || '') } catch (err) {}
  }

  function bundleReady() {
    if (handedOver || received || unsupported) return
    syncDownloadStatus()
    received = true
    failed = false
    clearTimers()
    hideSlowHint()
    clearFirmwareRetry()
    show('boot-fail', false)
    var splash = byId('boot-splash')
    if (splash) splash.className = 'boot-splash'
    setStatus(pick('引擎包已同步 · 正在接管舰桥……', 'Engine synced · Taking control of the bridge…'))
    setFill(20)
  }

  function handover() {
    bundleReady()
    handedOver = true
  }

  var FW_RETRY_KEY = 'whale:boot:fw-retry'
  var retried = /[?&]_fw=\d+(?:&|$)/.test(location.search)
  try { retried = retried || sessionStorage.getItem(FW_RETRY_KEY) === '1' } catch (err) {}
  var retrying = false
  var probing = false

  function clearFirmwareRetry() {
    try { sessionStorage.removeItem(FW_RETRY_KEY) } catch (err) {}
    if (retried) {
      try {
        var url = new URL(location.href)
        url.searchParams.delete('_fw')
        history.replaceState(history.state, '', url.toString())
      } catch (err) {}
    }
  }

  function reloadWithFreshFirmware() {
    try {
      var url = new URL(location.href)
      url.searchParams.set('_fw', String(Date.now()))
      location.replace(url.toString())
    } catch (err) {
      var page = location.href.split('#')[0]
      location.replace(page + (location.search ? '&' : '?') + '_fw=' + Date.now() + location.hash)
    }
  }

  function scriptSourceOf(target) {
    if (!target) return ''
    return target.src || target.getAttribute('src') || ''
  }

  function entryScriptSrc() {
    var entry = document.querySelector('script[type="module"]')
    return entry && entry.src ? entry.src : pick('未找到模块入口', 'Module entry not found')
  }

  function hideSlowHint() {
    show('boot-slow-hint', false)
    show('boot-switch-note', false)
    show('boot-wait', false)
    show('boot-options', false)
  }

  function describeLoadFailure(src) {
    if (!src) {
      fail('resource', pick('引擎包脚本加载失败', 'Engine script failed to load'))
      return
    }
    var name = src.replace(/[?#].*$/, '').replace(/^.*\//, '')
    function done(reason, extra) {
      fail(reason, pick(
        '引擎包脚本加载失败（' + name + '，' + extra + '，已自动重新同步 1 次）',
        'Engine script failed to load after one retry (' + name + ', ' + extra + ')'
      ))
    }
    function blocked() { done('resource', pick('请求未成功', 'Request failed')) }
    probeTimer = setTimeout(function () { done('probe-timeout', pick('检查超时', 'Check timed out')) }, 4000)
    try {
      fetch(src, { method: 'HEAD', cache: 'no-store', credentials: 'omit', redirect: 'error' }).then(function (res) {
        done(res.status === 404 ? 'resource-404' : 'resource', 'HTTP ' + res.status)
      }, blocked)
    } catch (err) {
      blocked()
    }
  }

  function handleScriptFailure(target) {
    if (handedOver || received || failed || retrying || probing) return
    if (navigator.onLine === false) return fail('offline')
    var src = scriptSourceOf(target)
    clearTimers()
    hideSlowHint()
    if (!retried) {
      retrying = true
      try { sessionStorage.setItem(FW_RETRY_KEY, '1') } catch (err) {}
      setStatus(pick('引擎包不完整 · 正在重新同步固件……', 'Incomplete engine download · Retrying sync…'))
      setFill(0)
      reloadWithFreshFirmware()
      return
    }
    probing = true
    setStatus(pick('正在检查引擎包……', 'Checking the engine bundle…'))
    describeLoadFailure(src)
  }

  window.__WHALE_BOOT__ = {
    startedAt: startedAt,
    unsupported: unsupported,
    bundleReady: bundleReady,
    handover: handover,
    fail: function (code, detail) { fail(code === 'SG-02' ? 'offline' : 'runtime', detail) }
  }

  showSplash()
  syncDownloadStatus()
  downloadTimer = setInterval(syncDownloadStatus, 250)
  if (unsupported) {
    fail(!supportsModules ? 'modules' : typeof structuredClone !== 'function' ? 'clone' : 'browser-api',
      pick('浏览器缺少必要功能', 'Required browser features are unavailable'))
    return
  }
  if (navigator.onLine === false) {
    fail('offline')
    return
  }

  window.addEventListener('offline', function () { fail('offline') })
  window.addEventListener('error', function (event) {
    if (handedOver || failed) return
    var target = event.target
    if (target && target.tagName === 'SCRIPT') {
      if (target.type === 'module') handleScriptFailure(target)
      return
    }
    if (!received && /unexpected token ['"]?\?/i.test(event.message || '')) {
      unsupported = true
      window.__WHALE_BOOT__.unsupported = true
      fail('syntax', event.message)
      return
    }
    fail('runtime', event.message || '')
  }, true)
  window.addEventListener('unhandledrejection', function () {
    fail('runtime', pick('脚本执行异常', 'Script execution failed'))
  })

  function syncStatus() {
    if (handedOver || received || failed || probing || retrying || document.hidden) return
    if (navigator.onLine === false) return fail('offline')
    var elapsed = nowMs() - startedAt
    if (!waiting && elapsed >= WAIT_MS) {
      waiting = true
      slowMode = true
      show('boot-slow-hint', false)
      show('boot-wait', true)
      showOptions('SG-01', 'waiting', '', true)
    } else if (!slowMode && elapsed >= SLOW_MS) {
      slowMode = true
      var slowLink = byId('boot-slow-fallback')
      var fallback = fallbackEntry()
      if (slowLink && fallback) {
        slowLink.href = fallback
        show('boot-slow-hint', true)
        show('boot-switch-note', true)
      }
    }
    var status = slowMode
      ? pick('星门同步链路较慢，仍在等待固件', 'Slow Stargate link, still waiting for firmware')
      : pick('正在启动星门引擎', 'Starting the Stargate engine')
    setStatus(status + ' · ' + waited(elapsedSeconds()))
    if (waiting && !byId('boot-report').disabled) preview('SG-01', 'waiting')
  }

  document.addEventListener('visibilitychange', syncStatus)
  tickTimer = setInterval(syncStatus, 1000)
})()
