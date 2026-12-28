/*! 大鲸鱼-深空放置 | 作者 ya (yahzj) | 授权见 LICENSE.txt；第三方许可见 THIRD-PARTY-NOTICES.txt。 */
/* 首屏预置脚本：业务包加载前就开始值班。
 * 负责：真实等待秒数、断网/脚本无法解析/长时间无响应的自检代号、一键反馈、备用入口。
 * SG-01 / SG-02 / SG-03 的玩家文案只在这里（那时业务包与本地化表都还没加载）；
 * 其余代号在 packages/data/src/l10n/table.ts，代号对照见 docs/boot-codes.md。 */
(function () {
  'use strict'

  var FEEDBACK_ENDPOINT = 'https://game.bajibaji.party:7777/api/feedback'
  var SLOW_MS = 15000
  var FAIL_MS = 75000
  try {
    var connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection
    var effective = connection && connection.effectiveType ? String(connection.effectiveType) : ''
    if (effective === 'slow-2g' || effective === '2g') FAIL_MS = 150000
    else if (effective === '3g') FAIL_MS = 110000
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

  // ⟪文案调整 2026-12-28⟫ 只在有备用入口时提示切换，旧浏览器单独提示。
  var COPY = {
    'SG-01': {
      title: pick('星门同步链路无响应', 'Stargate sync link unresponsive'),
      advice: pick('引擎固件还没传到舰桥。请检查网络后重新自检。', 'The firmware did not reach the bridge. Check your network and run diagnostics again.')
    },
    'SG-02': {
      title: pick('通讯阵列离线', 'Communications array offline'),
      advice: pick('旗舰当前没有联网，无法同步引擎固件。连上网络后点「重新自检」。', 'The flagship is offline and cannot sync its firmware. Reconnect and select Run Diagnostics Again.')
    },
    'SG-03': {
      title: pick('引擎固件无法解析', 'Unreadable engine firmware'),
      advice: pick('网络中断或缓存过期都可能导致固件载入失败。请点「重新自检」。', 'The connection may have dropped or the cached firmware may be out of date. Select Run Diagnostics Again.')
    }
  }
  var supportsModules = typeof HTMLScriptElement !== 'undefined' && 'noModule' in HTMLScriptElement.prototype

  function nowMs() {
    return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
  }

  var startedAt = nowMs()
  var handedOver = false
  var failed = false
  var tickTimer = 0
  var slowTimer = 0
  var failTimer = 0
  var slowMode = false

  function byId(id) {
    return document.getElementById(id)
  }

  function setText(id, text) {
    var el = byId(id)
    if (el) el.textContent = text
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

  function clearTimers() {
    if (tickTimer) { clearInterval(tickTimer); tickTimer = 0 }
    if (slowTimer) { clearTimeout(slowTimer); slowTimer = 0 }
    if (failTimer) { clearTimeout(failTimer); failTimer = 0 }
  }

  function waited(seconds) {
    return pick('已等待 ' + seconds + ' 秒', 'Waiting ' + seconds + ' s')
  }

  function checkCode(code) {
    return pick('自检代号 ', 'Diagnostic code ') + code
  }

  function publicSummary(code, seconds) {
    return [
      checkCode(code),
      pick('同步星门引擎包', 'Syncing the stargate engine package'),
      waited(seconds)
    ].join('\n')
  }

  function localDiagnostics(code, seconds, detail) {
    var lines = [
      pick('本地诊断，请勿公开分享', 'Local diagnostics — keep private'),
      publicSummary(code, seconds),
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

  function sendFeedback(button, code, seconds) {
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
          text: publicSummary(code, seconds),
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

  function fail(code, detail) {
    if (failed || handedOver) return
    failed = true
    var seconds = elapsedSeconds()
    if (code !== 'SG-01' && code !== 'SG-02' && code !== 'SG-03') code = 'SG-03'
    clearTimers()
    hideSlowHint()
    var splash = byId('boot-splash')
    if (splash) splash.className = 'boot-splash is-failed'
    var box = byId('boot-fail')
    if (box) box.hidden = false
    var copy = COPY[code]
    var fallback = fallbackEntry()
    var advice = copy.advice
    if (!supportsModules) {
      advice = pick('当前浏览器无法运行星门引擎。请更新浏览器后重新载入。', 'This browser cannot run the Stargate engine. Update your browser and reload.')
    } else if (fallback && code !== 'SG-02') {
      advice += pick('也可以换用备用星门入口。', ' You can also try the backup stargate.')
    }
    setText('boot-fail-title', copy.title)
    setText('boot-fail-advice', advice)
    setText('boot-fail-code', checkCode(code) + ' · ' + waited(seconds))
    var link = byId('boot-fallback')
    if (link) {
      if (fallback === null) {
        link.hidden = true
      } else {
        link.hidden = false
        link.href = fallback
      }
    }
    var retry = byId('boot-retry')
    if (retry) retry.onclick = function () { location.reload() }
    setText('boot-report', pick('公开提交到 GitHub', 'Post publicly to GitHub'))
    setText('boot-copy', pick('复制本地诊断', 'Copy local diagnostics'))
    var report = byId('boot-report')
    if (report) report.onclick = function () { sendFeedback(report, code, seconds) }
    var copyBtn = byId('boot-copy')
    if (copyBtn) copyBtn.onclick = function () {
      copyText(localDiagnostics(code, seconds, detail), function (ok) {
        note(ok
          ? pick('本地诊断已复制，请勿公开分享。', 'Local diagnostics copied. Keep them private.')
          : pick('复制失败，请记下自检代号。', 'Copy failed. Write down the diagnostic code.'))
      })
    }
    try { console.error('[boot] ' + code, detail || '') } catch (err) {}
  }

  function bundleReady() {
    if (handedOver) return
    hideSlowHint()
    clearFirmwareRetry()
    clearTimers()
    if (failed) return
    setStatus(pick('引擎包已同步 · 正在接管舰桥……', 'Engine synced · Taking control of the bridge…'))
    setFill(20)
  }

  function handover() {
    handedOver = true
    hideSlowHint()
    clearFirmwareRetry()
    clearTimers()
  }

  var FW_RETRY_KEY = 'whale:boot:fw-retry'
  var retrying = false
  var probing = false

  function clearFirmwareRetry() {
    try { sessionStorage.removeItem(FW_RETRY_KEY) } catch (err) {}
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
    var hint = byId('boot-slow-hint')
    if (hint) hint.hidden = true
  }

  function describeLoadFailure(src) {
    if (!src) {
      fail('SG-03', pick('引擎包脚本加载失败', 'Engine script failed to load'))
      return
    }
    var name = src.replace(/[?#].*$/, '').replace(/^.*\//, '')
    function done(extra) {
      fail('SG-03', pick(
        '引擎包脚本加载失败（' + name + '，' + extra + '，已自动重新同步 1 次）',
        'Engine script failed to load after one retry (' + name + ', ' + extra + ')'
      ))
    }
    var blocked = pick('请求被线路阻断', 'Request blocked')
    try {
      fetch(src, { method: 'HEAD', cache: 'no-store' }).then(function (res) {
        done('HTTP ' + res.status)
      }).catch(function () {
        done(blocked)
      })
    } catch (err) {
      done(blocked)
    }
  }

  function handleScriptFailure(target) {
    if (handedOver || failed || retrying || probing) return
    var src = scriptSourceOf(target)
    var tried = /[?&]_fw=\d+(?:&|$)/.test(location.search)
    try { tried = tried || sessionStorage.getItem(FW_RETRY_KEY) === '1' } catch (err) {}
    if (!tried) {
      retrying = true
      clearTimers()
      hideSlowHint()
      try { sessionStorage.setItem(FW_RETRY_KEY, '1') } catch (err) {}
      setStatus(pick('引擎包不完整 · 正在重新同步固件……', 'Incomplete engine download · Retrying sync…'))
      setFill(0)
      reloadWithFreshFirmware()
      return
    }
    probing = true
    describeLoadFailure(src)
  }

  window.__WHALE_BOOT__ = {
    startedAt: startedAt,
    bundleReady: bundleReady,
    handover: handover,
    fail: function (code, detail) { fail(code, detail) }
  }

  showSplash()
  if (!supportsModules) {
    fail('SG-03', pick('浏览器不支持模块脚本', 'This browser does not support JavaScript modules'))
    return
  }
  if (navigator.onLine === false) {
    fail('SG-02')
    return
  }

  window.addEventListener('offline', function () {
    if (!handedOver) fail('SG-02')
  })
  window.addEventListener('error', function (event) {
    if (handedOver) return
    var target = event.target
    if (target && target.tagName === 'SCRIPT') {
      handleScriptFailure(target)
      return
    }
    if (!failed) fail('SG-03', event.message || '')
  }, true)
  window.addEventListener('unhandledrejection', function () {
    if (!handedOver && !failed) fail('SG-03', pick('脚本执行异常', 'Script execution failed'))
  })

  function syncStatus() {
    if (handedOver || failed) return
    var status = slowMode
      ? pick('星门同步链路较慢，仍在等待固件', 'Slow Stargate link, still waiting for firmware')
      : pick('正在启动星门引擎', 'Starting the Stargate engine')
    setStatus(status + ' · ' + waited(elapsedSeconds()))
  }

  tickTimer = setInterval(syncStatus, 1000)
  slowTimer = setTimeout(function () {
    if (handedOver || failed) return
    slowMode = true
    syncStatus()
    var hint = byId('boot-slow-hint')
    var slowLink = byId('boot-slow-fallback')
    var fallback = fallbackEntry()
    if (hint && slowLink && fallback) {
      slowLink.href = fallback
      hint.hidden = false
    }
  }, SLOW_MS)
  failTimer = setTimeout(function () {
    if (!handedOver && !failed) fail('SG-01')
  }, FAIL_MS)
})()
