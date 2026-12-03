/* 浏览器内数据更新：直接从 Atlas Academy 拉取导出文件，转换成与 build_data.py 相同的结构。
   导出文件很大（从者约 60 MB），这里用"逐条切片 + 单条 JSON.parse"的方式解析，
   避免一次性把整份 JSON 变成对象，内存占用小很多。 */
(function (root) {
  'use strict';

  var API = 'https://api.atlasacademy.io/export/{region}/{name}';

  function ceil1(n) { return Math.round(n * 10) / 10; }

  /* 依次产出 JSON 数组里的每个元素对象（逐个 JSON.parse，避免整体解析） */
  function eachArrayItem(text, onItem) {
    var i = text.indexOf('[');
    if (i < 0) throw new Error('返回内容不是 JSON 数组');
    i += 1;
    var n = text.length;
    var count = 0;
    while (i < n) {
      var c = text.charAt(i);
      if (c === ',' || c === ' ' || c === '\n' || c === '\r' || c === '\t') { i++; continue; }
      if (c === ']') break;
      var start = i, depth = 0, inStr = false, esc = false;
      for (; i < n; i++) {
        c = text.charAt(i);
        if (inStr) {
          if (esc) esc = false;
          else if (c === '\\') esc = true;
          else if (c === '"') inStr = false;
          continue;
        }
        if (c === '"') { inStr = true; continue; }
        if (c === '{' || c === '[') depth++;
        else if (c === '}' || c === ']') {
          depth--;
          if (depth === 0) { i++; break; }
        }
      }
      var chunk = text.slice(start, i);
      var obj;
      try { obj = JSON.parse(chunk); } catch (e) { continue; }
      count++;
      if (onItem(obj, count) === false) break;
    }
    return count;
  }

  async function fetchText(url, onTick) {
    var res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var timer = setInterval(function () { onTick && onTick(); }, 600);
    try {
      return await res.text();
    } finally {
      clearInterval(timer);
    }
  }

  function funcValue(func) {
    var rate = null, add = null;
    (func.svals || []).forEach(function (sv) {
      if (rate === null && typeof sv.RateCount === 'number') rate = sv.RateCount / 10;
      if (add === null && typeof sv.AddCount === 'number') add = sv.AddCount;
    });
    return { rate: rate, add: add };
  }

  function funcConditions(func) {
    var groups = [];
    var overwrite = (func.script && func.script.overwriteTvals) || [];
    if (overwrite.length) {
      overwrite.forEach(function (group) {
        var ids = (group || []).filter(function (t) { return t && t.id != null; })
          .map(function (t) { return +t.id; });
        if (ids.length) groups.push(ids);
      });
    } else {
      var fv = (func.functvals || []).filter(function (t) { return t && t.id != null; })
        .map(function (t) { return +t.id; });
      // functvals 里多个特性是"或"的关系（例：〔星之力〕或〔恶〕）
      fv.forEach(function (id) { groups.push([id]); });
    }
    return groups;
  }

  function condLabel(detail) {
    if (!detail) return '';
    var parts = [], re = /〔([^〕]+)〕/g, m;
    while ((m = re.exec(detail))) parts.push(m[1].trim());
    return parts.join(' 或 ');
  }

  function buildCe(e) {
    var funcs = [];
    (e.skills || []).forEach(function (sk) {
      (sk.functions || []).forEach(function (f) {
        if (f.funcType === 'servantFriendshipUp') funcs.push({ sk: sk, f: f });
      });
    });
    if (!funcs.length) return null;

    var party = funcs.filter(function (x) { return x.f.funcTargetType !== 'self'; });
    var chosen = party.length ? party : funcs;

    var conds = null, baseRate = 0, mlbRate = 0, baseAdd = 0, mlbAdd = 0;
    var detailMlb = '', detailBase = '', eventIds = [], targetSelf = true;

    chosen.forEach(function (x) {
      var sk = x.sk, f = x.f;
      if (f.funcTargetType === 'ptFull') targetSelf = false;
      var v = funcValue(f);
      var cond = funcConditions(f);
      if (conds === null || (cond.length && !conds.length)) conds = cond;
      var isMlb = (sk.condLimitCount || 0) >= 4 || sk.strengthStatus === 99;
      if (sk.detail) { if (isMlb) detailMlb = sk.detail; else detailBase = sk.detail; }
      if (v.rate != null) { if (isMlb) mlbRate = Math.max(mlbRate, v.rate); else baseRate = Math.max(baseRate, v.rate); }
      if (v.add != null) { if (isMlb) mlbAdd = Math.max(mlbAdd, v.add); else baseAdd = Math.max(baseAdd, v.add); }
      var sv0 = (f.svals || [])[0];
      if (sv0 && sv0.EventId && eventIds.indexOf(sv0.EventId) < 0) eventIds.push(sv0.EventId);
    });

    if (baseRate === 0 && mlbRate) baseRate = mlbRate / 5;
    if (mlbRate === 0 && baseRate) mlbRate = baseRate;
    if (baseAdd === 0 && mlbAdd) baseAdd = mlbAdd;
    if (mlbAdd === 0 && baseAdd) mlbAdd = baseAdd;

    conds = conds || [];
    var kind = eventIds.length ? 'event'
      : (baseAdd || mlbAdd) ? 'flat'
      : conds.length ? 'limited' : 'all';

    var label = condLabel(detailMlb || detailBase);
    if (!label) label = conds.length ? '' : '全体从者';
    if (kind === 'event' && label === '全体从者') label = '活动关卡内';

    var faces = ((e.extraAssets || {}).faces || {}).equip || {};
    var faceUrl = '';
    for (var k in faces) { if (faces[k]) { faceUrl = faces[k]; break; } }

    return {
      id: e.id,
      no: e.collectionNo || 0,
      name: (e.name || '').trim(),
      rarity: e.rarity || 0,
      face: 'img/ce/' + e.id + '.png',
      faceUrl: faceUrl,
      kind: kind,
      label: label,
      detail: detailMlb || detailBase,
      conds: conds,
      base: ceil1(baseRate),
      mlb: ceil1(mlbRate),
      flatBase: baseAdd,
      flatMlb: mlbAdd,
      selfOnly: targetSelf,
      events: eventIds
    };
  }

  function servantFaceUrl(s) {
    var faces = ((s.extraAssets || {}).faces || {});
    var asc = faces.ascension || {};
    var keys = ['1', '2', '3', '4', '0'];
    for (var i = 0; i < keys.length; i++) if (asc[keys[i]]) return asc[keys[i]];
    for (var g in faces) {
      for (var k in faces[g]) if (faces[g][k]) return faces[g][k];
    }
    return s.face || '';
  }

  function pushUnique(list, id) {
    id = +id;
    if (list.indexOf(id) < 0) list.push(id);
  }

  function buildServant(s, names) {
    if (s.type && s.type !== 'normal') return null;
    // collectionNo 为 0 的是不可编成的 NPC/战斗用副本
    if (!s.collectionNo) return null;

    var base = [], cond = {};
    (s.traits || []).forEach(function (t) {
      if (t.id == null) return;
      pushUnique(base, t.id);
      if (!names[t.id] && t.name) names[t.id] = t.name;
    });

    (s.traitAdd || []).forEach(function (add) {
      if (add.eventId) return;
      if (add.condType && add.condType !== 'none') return;
      (add.trait || []).forEach(function (t) {
        if (t.id == null) return;
        pushUnique(base, t.id);
        if (!names[t.id] && t.name) names[t.id] = t.name;
      });
    });

    var indiv = (s.ascensionAdd || {}).individuality || {};
    Object.keys(indiv.ascension || {}).forEach(function (k) {
      var n = parseInt(k, 10);
      var label = '第' + (n === 0 ? 1 : n) + '再临';
      (indiv.ascension[k] || []).forEach(function (t) {
        if (t.id != null && base.indexOf(+t.id) < 0 && !cond[t.id]) cond[t.id] = label;
      });
    });
    Object.keys(indiv.costume || {}).forEach(function (k) {
      (indiv.costume[k] || []).forEach(function (t) {
        if (t.id != null && base.indexOf(+t.id) < 0 && !cond[t.id]) cond[t.id] = '灵衣';
      });
    });

    var condIds = Object.keys(cond).map(Number).filter(function (id) { return base.indexOf(id) < 0; });

    return {
      id: s.id,
      no: s.collectionNo || 0,
      name: s.name || s.originalName || '',
      cls: s.className || '',
      clsId: s.classId || 0,
      rar: s.rarity || 0,
      attr: s.attribute || '',
      traits: base.concat(condIds),
      cond: cond,
      face: 'img/svt/' + s.id + '.png',
      faceUrl: servantFaceUrl(s)
    };
  }

  function today() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /* region: 'CN' | 'JP' */
  async function updateRegion(region, onStep) {
    onStep('equip', '下载礼装数据（约 20 MB）');
    var equipText = await fetchText(
      API.replace('{region}', region).replace('{name}', 'nice_equip.json'),
      function () { onStep('equip', '下载礼装数据（约 20 MB）'); });

    onStep('equipParse', '解析礼装数据…');
    var ceMap = {};
    eachArrayItem(equipText, function (e) {
      var ce = buildCe(e);
      if (ce) ceMap[ce.id] = ce;
    });
    equipText = null;
    var ces = Object.keys(ceMap).map(function (k) { return ceMap[k]; })
      .sort(function (a, b) { return a.no - b.no || a.id - b.id; });

    onStep('svt', '下载从者数据（约 60 MB）');
    var svtText = await fetchText(
      API.replace('{region}', region).replace('{name}', 'nice_servant.json'),
      function () { onStep('svt', '下载从者数据（约 60 MB）'); });

    onStep('parse', '解析从者数据…');
    var names = {}, byNo = {};
    eachArrayItem(svtText, function (s) {
      var rec = buildServant(s, names);
      if (!rec) return;
      var key = rec.no || rec.id;
      var old = byNo[key];
      if (old) {
        rec.traits.forEach(function (id) { pushUnique(old.traits, id); });
        Object.keys(rec.cond).forEach(function (id) {
          if (!old.cond[id] && old.traits.indexOf(+id) < 0) old.cond[id] = rec.cond[id];
        });
      } else {
        byNo[key] = rec;
      }
    });
    svtText = null;

    var servants = Object.keys(byNo).map(function (k) { return byNo[k]; })
      .sort(function (a, b) { return (a.no || 9999) - (b.no || 9999) || a.id - b.id; });

    onStep('done', '完成：礼装 ' + ces.length + ' 张 / 从者 ' + servants.length + ' 骑');
    return {
      region: region,
      servants: servants,
      ces: ces,
      traits: names,
      updated: today()
    };
  }

  root.FGOUpdater = {
    updateRegion: updateRegion,
    eachArrayItem: eachArrayItem,
    buildCe: buildCe,
    buildServant: buildServant
  };
})(window);
