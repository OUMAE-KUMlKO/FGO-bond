/* FGO 羁绊户口本 —— 界面逻辑 */
(function () {
  'use strict';

  var BUILTIN = window.FGO_DATA;
  var FGO = window.FGO;
  var root = document.getElementById('app');
  var DATA_KEY = 'fgo-bond-data-v2';

  if (!BUILTIN || !FGO) {
    root.innerHTML = '<div class="fatal">没有找到数据文件 data.js。<br>请确认 index.html、data.js、core.js 在同一个文件夹里；' +
      '如果刚更新过游戏数据，运行一次 <code>python build_data.py</code>。</div>';
    return;
  }

  /* 通过界面「更新数据」拿到的数据存在 localStorage 里，优先使用 */
  var cachedData = null;
  try { cachedData = JSON.parse(localStorage.getItem(DATA_KEY) || 'null'); } catch (e) { cachedData = null; }
  var sourceMap = { CN: 'builtin', JP: 'builtin' };

  function composeData() {
    var out = { updated: BUILTIN.updated, regions: {} };
    ['CN', 'JP'].forEach(function (r) {
      var c = cachedData && cachedData.regions && cachedData.regions[r];
      out.regions[r] = c || BUILTIN.regions[r];
      sourceMap[r] = c ? 'updated' : 'builtin';
    });
    return out;
  }

  var DATA = composeData();

  var STORE_KEY = 'fgo-bond-state-v1';
  var state = {
    region: 'CN',
    mlb: true,
    mode: 'all',      // all | near
    tab: 'all',
    query: '',
    cls: '',
    sort: 'pct',      // pct | no | cls
    selected: { CN: [], JP: [] }
  };

  try {
    var saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (saved && saved.selected) {
      state.region = saved.region === 'JP' ? 'JP' : 'CN';
      state.mlb = saved.mlb !== false;
      state.mode = saved.mode === 'near' ? 'near' : 'all';
      state.tab = saved.tab || 'all';
      state.sort = saved.sort || 'pct';
      state.selected = { CN: saved.selected.CN || [], JP: saved.selected.JP || [] };
    }
  } catch (e) { /* 忽略损坏的本地状态 */ }

  // 深链接：?region=CN&ce=9401970,9407850&mlb=0&mode=near&svt=100100
  var deepSvt = null;
  try {
    var params = new URLSearchParams(location.search);
    if (params.get('region')) state.region = params.get('region').toUpperCase() === 'JP' ? 'JP' : 'CN';
    if (params.get('mlb') === '0') state.mlb = false;
    if (params.get('mode') === 'near') state.mode = 'near';
    if (params.get('svt')) deepSvt = parseInt(params.get('svt'), 10);
    if (params.get('ce')) {
      state.selected[state.region] = params.get('ce').split(',')
        .map(function (x) { return parseInt(x, 10); }).filter(Boolean);
    }
  } catch (e) { /* 忽略非法参数 */ }

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }

  function region() { return DATA.regions[state.region]; }
  function ces() { return region().ces; }
  function servants() { return region().servants; }

  function ceById(id) {
    var list = ces();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function selectedCes() {
    return state.selected[state.region].map(ceById).filter(Boolean);
  }

  function valueText(ce) {
    if (ce.kind === 'flat') {
      var v = state.mlb ? ce.flatMlb : ce.flatBase;
      return '+' + v + ' 点';
    }
    var p = state.mlb ? ce.mlb : ce.base;
    return '+' + fmt(p) + '%';
  }

  function fmt(n) {
    return (Math.round(n * 10) / 10).toString();
  }

  /* 本地图片优先，缺图时（例如刚更新出来的新从者）自动回落到线上地址 */
  function imgTag(rec) {
    return '<img src="' + esc(rec.face) + '" data-r="' + esc(rec.faceUrl || '') +
      '" loading="lazy" decoding="async" alt="">';
  }

  function ceValueNum(ce) {
    return ce.kind === 'flat' ? (state.mlb ? ce.flatMlb : ce.flatBase) : (state.mlb ? ce.mlb : ce.base);
  }

  var KIND_LABEL = { all: '全体', limited: '限定', event: '事件', flat: '点数' };
  var KIND_ORDER = { limited: 0, all: 1, flat: 2, event: 3 };

  /* ---------- 礼装列表 ---------- */

  var coverageCache = {};

  function coverage(ce) {
    var key = state.region + ':' + ce.id;
    if (coverageCache[key] == null) {
      coverageCache[key] = FGO.coverageCount(ce, servants());
    }
    return coverageCache[key];
  }

  function visibleCes() {
    var q = state.query.trim().toLowerCase();
    return ces().filter(function (ce) {
      if (state.tab === 'allOnly') {
        if (ce.kind !== 'all') return false;
      } else if (state.tab !== 'all' && ce.kind !== state.tab) {
        return false;
      }
      if (q) {
        var hay = (ce.name + ' ' + ce.label + ' ' + (ce.detail || '')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    }).sort(function (a, b) {
      if (KIND_ORDER[a.kind] !== KIND_ORDER[b.kind]) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
      if (ceValueNum(b) !== ceValueNum(a)) return ceValueNum(b) - ceValueNum(a);
      return a.no - b.no;
    });
  }

  function renderCeList() {
    var list = visibleCes();
    var sel = state.selected[state.region];
    var box = document.getElementById('ceList');
    var scroll = box.scrollTop;
    var html = list.map(function (ce) {
      var on = sel.indexOf(ce.id) >= 0;
      return '' +
        '<div class="ce' + (on ? ' on' : '') + '" data-id="' + ce.id + '" title="' + esc(ce.detail || '') + '">' +
          '<span class="box"></span>' +
          '<span class="ce-face"><i>絆</i>' + imgTag(ce) + '</span>' +
          '<span class="ce-main">' +
            '<span class="ce-name">' + esc(ce.name) + '</span>' +
            '<span class="ce-meta">' +
              '<i class="kind k-' + ce.kind + '">' + KIND_LABEL[ce.kind] + '</i>' +
              '<span class="cond">' + esc(ce.label || (ce.conds && ce.conds.length ? '？' : '全体从者')) + '</span>' +
            '</span>' +
          '</span>' +
          '<span class="ce-right"><b>' + valueText(ce) + '</b><small>覆盖 ' + coverage(ce) + '</small></span>' +
        '</div>';
    }).join('');
    box.innerHTML = html || '<div class="empty-small">没有匹配的礼装</div>';
    box.scrollTop = scroll;
  }

  /* ---------- 已选 ---------- */

  function renderSelbar() {
    var list = selectedCes();
    var bar = document.getElementById('selbar');
    if (!list.length) {
      bar.innerHTML = '<span class="hint">从左边勾选 2 张以上羁绊礼装，右边就会列出能同时吃满的从者。</span>';
      return;
    }
    var chips = list.map(function (ce) {
      return '<span class="chip-ce" data-id="' + ce.id + '">' +
        '<b class="chip-face">' + imgTag(ce) + '</b>' +
        esc(ce.name) + '<em>' + valueText(ce) + '</em><i>×</i></span>';
    }).join('');
    var warn = list.length > 6 ? '<span class="warn">超过 6 张：队伍最多只能带 6 张礼装</span>' : '';
    bar.innerHTML = '<div class="chips">' + chips + '</div>' +
      '<button class="ghost" id="clearSel">清空</button>' + warn;
  }

  /* ---------- 结果 ---------- */

  function currentRows() {
    var ids = state.selected[state.region];
    if (!ids.length) return [];
    return FGO.evaluate(region(), ids, state.mlb);
  }

  function renderResults() {
    var ids = state.selected[state.region];
    var rowsEl = document.getElementById('rows');
    var sumEl = document.getElementById('summary');

    if (!ids.length) {
      sumEl.textContent = '';
      rowsEl.innerHTML = '<div class="empty">' +
        '<div class="empty-icon">絆</div>' +
        '<p>还没有选择礼装</p>' +
        '<p class="muted">勾选左上角的羁绊加成礼装（比如「迦勒底午餐时光」+「检查报告」），<br>这里会显示同时吃到全部加成的从者。也可以直接点「差一张」看看谁只差一张。</p>' +
        '</div>';
      return;
    }

    var rows = currentRows();

    if (state.cls) {
      rows = rows.filter(function (r) { return r.sv.cls === state.cls; });
    }

    var full = rows.filter(function (r) { return r.missing.length === 0; });
    var near = rows.filter(function (r) { return r.missing.length === 1; });
    var shown = state.mode === 'near' ? near : full;

    if (state.sort === 'pct') {
      shown.sort(function (a, b) { return b.pct - a.pct || b.flat - a.flat || (a.sv.no || 9999) - (b.sv.no || 9999); });
    } else if (state.sort === 'no') {
      shown.sort(function (a, b) { return (a.sv.no || 9999) - (b.sv.no || 9999); });
    } else {
      shown.sort(function (a, b) {
        return FGO.classRank(a.sv.cls) - FGO.classRank(b.sv.cls) || (a.sv.no || 9999) - (b.sv.no || 9999);
      });
    }

    var best = full.length ? full[0] : null;
    for (var i = 0; i < full.length; i++) if (full[i].pct > best.pct) best = full[i];

    var sum = state.mode === 'near'
      ? '差一张 <b>' + near.length + '</b> 骑 · 已选 <b>' + ids.length + '</b> 张'
      : '全中 <b>' + full.length + '</b> 骑 · 已选 <b>' + ids.length + '</b> 张' +
        (best ? ' · 合计最高 <b class="gold">+' + fmt(best.pct) + '%</b>' : '');
    sumEl.innerHTML = sum;

    if (!shown.length) {
      rowsEl.innerHTML = '<div class="empty"><div class="empty-icon">∅</div><p>' +
        (state.mode === 'near' ? '没有只差一张的从者，说明选中的礼装群体重合度很低。' : '没有从者能同时吃到这几张礼装。') +
        '</p><p class="muted">试着少选一张，或者切到「差一张」看看。</p></div>';
      return;
    }

    var html = '';
    var lastCls = null;
    for (var j = 0; j < shown.length; j++) {
      var r = shown[j];
      if (state.sort === 'cls' && r.sv.cls !== lastCls) {
        lastCls = r.sv.cls;
        var cnt = shown.filter(function (x) { return x.sv.cls === lastCls; }).length;
        html += '<div class="group"><span>' + FGO.className(lastCls) + '</span><em>' + cnt + '</em></div>';
      }
      html += rowHtml(r);
    }
    rowsEl.innerHTML = html;

    var hasCond = shown.some(function (r) {
      return r.hits.some(function (h) { return h.ok && h.conditional; });
    });
    if (hasCond) {
      sumEl.innerHTML += '<span class="legend"><i class="dot on cond"></i> 需特定再临 / 灵衣形态</span>';
    }

    Array.prototype.forEach.call(rowsEl.querySelectorAll('.row'), function (el) {
      el.addEventListener('click', function () { openDetail(parseInt(el.dataset.id, 10)); });
    });
  }

  function rowHtml(r) {
    var sv = r.sv;
    var dots = r.hits.map(function (h) {
      var tip = h.ce.name + ' ' + FGO.condText(h.ce, region().traits) + ' ' + valueText(h.ce);
      if (h.ok && h.conditional) tip += '（需' + h.form + '）';
      return '<i class="dot ' + (h.ok ? (h.conditional ? 'on cond' : 'on') : 'off') +
        '" title="' + esc(tip) + '"></i>';
    }).join('');

    var extra = '';
    if (r.flat) extra = '<small>+' + r.flat + ' 点</small>';
    if (state.mode === 'near' && r.missing.length) {
      extra = '<small class="miss">差 ' + esc(r.missing[0].name) + '</small>';
    }

    return '<div class="row" data-id="' + sv.id + '">' +
      '<span class="face"><i>' + esc(FGO.className(sv.cls).charAt(0)) + '</i>' + imgTag(sv) + '</span>' +
      '<span class="who">' +
        '<span class="nm">' + esc(sv.name) + '</span>' +
        '<span class="sub">' +
          '<i class="cls c-' + sv.cls + '">' + FGO.className(sv.cls) + '</i>' +
          '<i class="attr">' + FGO.attrName(sv.attr) + '</i>' +
          '<span class="stars">' + '★'.repeat(sv.rar) + '</span>' +
        '</span>' +
      '</span>' +
      '<span class="dots">' + dots + '</span>' +
      '<span class="total">+' + fmt(r.pct) + '%' + extra + '</span>' +
    '</div>';
  }

  /* ---------- 从者详情 ---------- */

  function openDetail(svtId) {
    var sv = null;
    for (var i = 0; i < servants().length; i++) {
      if (servants()[i].id === svtId) { sv = servants()[i]; break; }
    }
    if (!sv) return;

    var selIds = state.selected[state.region];
    var all = ces().filter(function (ce) { return FGO.matches(ce, sv); })
      .sort(function (a, b) {
        // 先排当前所选的，再按类型/数值
        var sa = selIds.indexOf(a.id) >= 0 ? 0 : 1;
        var sb = selIds.indexOf(b.id) >= 0 ? 0 : 1;
        if (sa !== sb) return sa - sb;
        if (KIND_ORDER[a.kind] !== KIND_ORDER[b.kind]) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
        return ceValueNum(b) - ceValueNum(a) || a.no - b.no;
      });
    var hit = all.filter(function (ce) { return selIds.indexOf(ce.id) >= 0; });
    var miss = ces().filter(function (ce) { return selIds.indexOf(ce.id) >= 0 && !FGO.matches(ce, sv); });
    var total = hit.reduce(function (a, ce) { return a + (ce.kind === 'flat' ? 0 : (state.mlb ? ce.mlb : ce.base)); }, 0);
    var flat = hit.reduce(function (a, ce) { return a + (ce.kind === 'flat' ? (state.mlb ? ce.flatMlb : ce.flatBase) : 0); }, 0);

    var listHtml = all.map(function (ce) {
      var on = selIds.indexOf(ce.id) >= 0;
      var info = FGO.matchInfo(ce, sv);
      var sub = ce.label + (info.conditional ? ' · 需' + info.form : '');
      return '<li class="' + (on ? 'on' : '') + '">' +
        '<span class="mini-face">' + imgTag(ce) + '</span>' +
        '<span class="t">' + esc(ce.name) + '<em>' + esc(sub) + '</em></span>' +
        '<b>' + valueText(ce) + '</b></li>';
    }).join('') || '<li class="none">没有能吃到任何羁绊加成礼装</li>';

    var missHtml = miss.length
      ? '<div class="miss-box"><b>吃不到</b>' + miss.map(function (ce) {
          return '<span class="chip-ce small">' + esc(ce.name) + '<em>' + esc(ce.label) + '</em></span>';
        }).join('') + '</div>'
      : '';

    document.getElementById('modalBox').innerHTML =
      '<button class="close" id="modalClose">×</button>' +
      '<div class="detail-head">' +
        '<span class="face big"><i>' + esc(FGO.className(sv.cls).charAt(0)) + '</i>' + imgTag(sv) + '</span>' +
        '<div>' +
          '<h2>' + esc(sv.name) + '</h2>' +
          '<div class="sub">' +
            '<i class="cls c-' + sv.cls + '">' + FGO.className(sv.cls) + '</i>' +
            '<i class="attr">' + FGO.attrName(sv.attr) + '</i>' +
            '<span class="stars">' + '★'.repeat(sv.rar) + '</span>' +
            '<span class="muted">No.' + (sv.no || '—') + '</span>' +
          '</div>' +
          '<div class="sum-line">当前所选：吃到 <b>' + hit.length + '/' + selIds.length + '</b> 张' +
            (total ? ' · 合计 <b class="gold">+' + fmt(total) + '%</b>' : '') +
            (flat ? ' · 固定 <b class="gold">+' + flat + ' 点</b>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +
      missHtml +
      '<h3>该从者的户口本 <em>' + all.length + ' 张</em></h3>' +
      '<ul class="detail-list">' + listHtml + '</ul>';

    document.getElementById('modal').classList.add('show');
    document.getElementById('modalClose').addEventListener('click', closeModal);
  }

  function closeModal() {
    document.getElementById('modal').classList.remove('show');
  }

  /* ---------- 导出 ---------- */

  function exportText() {
    var ids = state.selected[state.region];
    if (!ids.length) return '';
    var rows = currentRows().filter(function (r) {
      return state.mode === 'near' ? r.missing.length === 1 : r.missing.length === 0;
    });
    var lines = ['从者\t职阶\t合计加成', ];
    rows.forEach(function (r) {
      lines.push(r.sv.name + '\t' + FGO.className(r.sv.cls) + '\t+' + fmt(r.pct) + '%');
    });
    return lines.join('\n');
  }

  function copyText(text) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('已复制 ' + (text.split('\n').length - 1) + ' 行'); },
        function () { fallbackCopy(text); });
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('已复制'); } catch (e) { toast('复制失败'); }
    document.body.removeChild(ta);
  }

  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 1600);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ---------- 事件绑定 ---------- */

  function bind() {
    document.getElementById('regionSeg').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-region]');
      if (!b) return;
      state.region = b.dataset.region;
      state.cls = '';
      save();
      renderAll();
    });

    document.getElementById('mlb').addEventListener('change', function (e) {
      state.mlb = e.target.checked;
      save();
      renderAll();
    });

    document.getElementById('q').addEventListener('input', function (e) {
      state.query = e.target.value;
      renderCeList();
    });

    document.getElementById('tabs').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-tab]');
      if (!b) return;
      state.tab = b.dataset.tab;
      save();
      renderAll();
    });

    document.getElementById('ceList').addEventListener('click', function (e) {
      var card = e.target.closest('.ce');
      if (!card) return;
      // 让 label 的默认切换失效，自己维护数组
      e.preventDefault();
      toggleCe(parseInt(card.dataset.id, 10));
    });

    document.getElementById('selbar').addEventListener('click', function (e) {
      var chip = e.target.closest('.chip-ce');
      if (chip) { toggleCe(parseInt(chip.dataset.id, 10)); return; }
      if (e.target.id === 'clearSel') {
        state.selected[state.region] = [];
        save();
        renderAll();
      }
    });

    document.getElementById('modes').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-mode]');
      if (!b) return;
      state.mode = b.dataset.mode;
      save();
      renderAll();
    });

    document.getElementById('classFilter').addEventListener('change', function (e) {
      state.cls = e.target.value;
      renderResults();
    });

    document.getElementById('sort').addEventListener('change', function (e) {
      state.sort = e.target.value;
      save();
      renderResults();
    });

    document.getElementById('export').addEventListener('click', function () {
      copyText(exportText());
    });

    document.getElementById('modal').addEventListener('click', function (e) {
      if (e.target.id === 'modal') closeModal();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeModal();
      if (e.key === '/' && document.activeElement !== document.getElementById('q')) {
        e.preventDefault();
        document.getElementById('q').focus();
      }
    });

    // 本地图片失败时回落到线上地址，再失败就隐藏露出占位块
    document.addEventListener('error', function (e) {
      var img = e.target;
      if (!img || img.tagName !== 'IMG') return;
      var remote = img.getAttribute('data-r');
      if (remote) {
        img.removeAttribute('data-r');
        img.src = remote;
      } else {
        img.style.display = 'none';
      }
    }, true);

    document.getElementById('updateBtn').addEventListener('click', runUpdate);
    document.getElementById('updClose').addEventListener('click', closeUpd);
    document.getElementById('updClose2').addEventListener('click', closeUpd);
    document.getElementById('updReset').addEventListener('click', resetData);
    document.getElementById('updateModal').addEventListener('click', function (e) {
      if (e.target.id === 'updateModal') closeUpd();
    });
  }

  /* ---------- 在线更新 ---------- */

  var updRunning = false;
  var UPD_ORDER = ['equip', 'equipParse', 'svt', 'parse', 'done'];

  function openUpd() {
    document.getElementById('updateModal').classList.add('show');
  }

  function closeUpd() {
    if (updRunning) return;
    document.getElementById('updateModal').classList.remove('show');
  }

  function stepEl(key) {
    return document.querySelector('#updSteps [data-step="' + key + '"]');
  }

  function markStep(key, cls, text, elapsed) {
    var el = stepEl(key);
    if (!el) return;
    el.className = 'step ' + cls;
    if (text) el.querySelector('.txt').textContent = text;
    el.querySelector('.tm').textContent = elapsed || '';
  }

  function runUpdate() {
    if (updRunning) return;
    var regionKey = state.region;
    updRunning = true;

    var btn = document.getElementById('updateBtn');
    btn.disabled = true;
    btn.textContent = '更新中…';

    UPD_ORDER.forEach(function (k) { markStep(k, '', null, ''); });
    stepEl('equip').querySelector('.txt').textContent = '下载礼装数据（约 20 MB）';
    stepEl('equipParse').querySelector('.txt').textContent = '解析礼装数据';
    stepEl('svt').querySelector('.txt').textContent = '下载从者数据（约 60 MB）';
    stepEl('parse').querySelector('.txt').textContent = '解析从者数据';
    stepEl('done').querySelector('.txt').textContent = '完成';

    document.getElementById('updTitle').textContent = (regionKey === 'CN' ? '国服' : '日服') + '数据更新';
    document.getElementById('updHint').textContent =
      '从 Atlas Academy 直接拉取最新数据（传输约 10 MB，解压后 60–90 MB，通常十几秒）。' +
      '更新结果保存在本浏览器里，不影响 data.js。';
    var resEl = document.getElementById('updResult');
    resEl.className = 'upd-result';
    resEl.textContent = '';
    openUpd();

    var stepStart = {};
    var finished = {};

    function dur(key) {
      if (!stepStart[key]) return '';
      return ((Date.now() - stepStart[key]) / 1000).toFixed(1) + 's';
    }

    function onStep(key, text) {
      var idx = UPD_ORDER.indexOf(key);
      if (idx < 0) return;
      UPD_ORDER.slice(0, idx).forEach(function (k) {
        if (!stepStart[k] || finished[k] || !stepEl(k).classList.contains('run')) return;
        finished[k] = true;
        markStep(k, 'ok', null, dur(k));
      });
      if (!stepStart[key]) stepStart[key] = Date.now();
      if (key === 'done') {
        finished[key] = true;
        markStep(key, 'ok', text, dur(key));
      } else {
        markStep(key, 'run', text, '');
      }
    }

    window.FGOUpdater.updateRegion(regionKey, onStep).then(function (data) {
      cachedData = cachedData || { regions: {} };
      cachedData.regions[regionKey] = data;
      try {
        localStorage.setItem(DATA_KEY, JSON.stringify(cachedData));
      } catch (e) {
        throw new Error('本地存储写入失败，可能是浏览器空间不足');
      }
      DATA = composeData();
      coverageCache = {};
      renderAll();
      finishUpdate(true, '已更新到 ' + data.updated + '：礼装 ' + data.ces.length + ' 张 / 从者 ' + data.servants.length + ' 骑');
      toast('数据已更新');
    }).catch(function (err) {
      finishUpdate(false, '更新失败：' + (err && err.message ? err.message : err) +
        '。请检查网络或代理后重试，也可以继续使用现有数据。');
    });
  }

  function finishUpdate(ok, msg) {
    updRunning = false;
    var btn = document.getElementById('updateBtn');
    btn.disabled = false;
    btn.textContent = '更新数据';
    var resEl = document.getElementById('updResult');
    resEl.className = 'upd-result ' + (ok ? 'ok' : 'err');
    resEl.textContent = msg;
    if (!ok) {
      var running = document.querySelector('#updSteps .step.run');
      if (running) running.className = 'step err';
    }
  }

  function resetData() {
    if (updRunning) return;
    try { localStorage.removeItem(DATA_KEY); } catch (e) { /* ignore */ }
    cachedData = null;
    DATA = composeData();
    coverageCache = {};
    renderAll();
    var resEl = document.getElementById('updResult');
    resEl.className = 'upd-result ok';
    resEl.textContent = '已恢复为随程序附带的离线数据。';
    toast('已恢复内置数据');
  }

  function toggleCe(id) {
    var list = state.selected[state.region];
    var i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1); else list.push(id);
    save();
    renderAll();
  }

  /* ---------- 渲染总入口 ---------- */

  function renderClassFilter() {
    var sel = document.getElementById('classFilter');
    var counts = {};
    servants().forEach(function (s) { counts[s.cls] = (counts[s.cls] || 0) + 1; });
    var opts = ['<option value="">全部职阶</option>'];
    Object.keys(counts).sort(function (a, b) {
      return FGO.classRank(a) - FGO.classRank(b);
    }).forEach(function (cls) {
      opts.push('<option value="' + cls + '">' + FGO.className(cls) + '（' + counts[cls] + '）</option>');
    });
    sel.innerHTML = opts.join('');
    sel.value = state.cls || '';
  }

  function renderTabs() {
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
      b.classList.toggle('on', b.dataset.tab === state.tab);
    });
  }

  function renderSegs() {
    Array.prototype.forEach.call(document.querySelectorAll('#regionSeg button'), function (b) {
      b.classList.toggle('on', b.dataset.region === state.region);
    });
    Array.prototype.forEach.call(document.querySelectorAll('#modes button'), function (b) {
      b.classList.toggle('on', b.dataset.mode === state.mode);
    });
    document.getElementById('mlb').checked = state.mlb;
  }

  function renderAll() {
    // 切换服务器后清理不存在的选择
    state.selected[state.region] = state.selected[state.region].filter(function (id) { return !!ceById(id); });
    document.getElementById('ver').textContent = '数据 ' + (region().updated || DATA.updated) +
      ' · ' + state.region + (sourceMap[state.region] === 'updated' ? ' · 已更新' : '');
    document.getElementById('q').value = state.query;
    renderSegs();
    renderTabs();
    renderClassFilter();
    renderCeList();
    renderSelbar();
    renderResults();
  }

  bind();
  renderAll();
  if (deepSvt) openDetail(deepSvt);
  if (/[?&]update=1/.test(location.search)) setTimeout(runUpdate, 400);

  window.addEventListener('beforeunload', save);
})();
