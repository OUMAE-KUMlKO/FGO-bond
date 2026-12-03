/* 纯逻辑：判定某张羁绊礼装是否覆盖某位从者，以及多张礼装的交集计算。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FGO = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CLASS_NAMES = {
    saber: '剑士', archer: '弓兵', lancer: '枪兵', rider: '骑兵', caster: '术士',
    assassin: '暗杀者', berserker: '狂战士', shielder: '盾兵', ruler: '裁定者',
    avenger: '复仇者', moonCancer: '月之癌', alterEgo: '丑阶', foreigner: '降临者',
    pretender: '伪装者', beast: '兽', beastEresh: '兽', unBeastOlgaMarie: '兽',
    grandCaster: '冠位术士', beastII: '兽', beastI: '兽'
  };

  var CLASS_ORDER = [
    'saber', 'archer', 'lancer', 'rider', 'caster', 'assassin', 'berserker',
    'shielder', 'ruler', 'avenger', 'moonCancer', 'alterEgo', 'foreigner',
    'pretender', 'beast', 'beastEresh', 'unBeastOlgaMarie', 'grandCaster'
  ];

  var ATTR_NAMES = { sky: '天', earth: '地', human: '人', star: '星', beast: '兽' };

  function className(cls) { return CLASS_NAMES[cls] || cls || '—'; }
  function attrName(attr) { return ATTR_NAMES[attr] || attr || ''; }
  function classRank(cls) {
    var i = CLASS_ORDER.indexOf(cls);
    return i < 0 ? 99 : i;
  }

  /* 礼装在该形态下的加成：pct 为百分比，flat 为固定点数 */
  function ceValue(ce, mlb) {
    if (ce.kind === 'flat') {
      return { pct: 0, flat: mlb ? (ce.flatMlb || ce.flatBase || 0) : (ce.flatBase || 0) };
    }
    var v = mlb ? (ce.mlb || 0) : (ce.base || 0);
    // 某些礼装没有"最大解放"档位，两档相同
    if (!v && mlb) v = ce.base || 0;
    if (!v && !mlb) v = ce.mlb || 0;
    return { pct: v, flat: 0 };
  }

  /* 条件为 DNF：外层"或"，内层"且"；空条件 = 全体。
     返回是否命中，以及是否只有特定再临/灵衣形态才成立。 */
  function matchInfo(ce, sv) {
    var groups = ce.conds;
    if (!groups || !groups.length) return { ok: true, conditional: false, form: '' };
    var traits = sv.traits || [];
    var cond = sv.cond || {};
    for (var i = 0; i < groups.length; i++) {
      var ok = true, form = '';
      for (var j = 0; j < groups[i].length; j++) {
        var id = groups[i][j];
        if (traits.indexOf(id) < 0) { ok = false; break; }
        if (cond[id]) form = cond[id];
      }
      if (ok) return { ok: true, conditional: !!form, form: form };
    }
    return { ok: false, conditional: false, form: '' };
  }

  function matches(ce, sv) { return matchInfo(ce, sv).ok; }

  function condText(ce, traitDict) {
    if (!ce.conds || !ce.conds.length) return '全体从者';
    return ce.conds.map(function (group) {
      return group.map(function (id) {
        var n = traitDict && traitDict[String(id)];
        return n || ('#' + id);
      }).join(' 且 ');
    }).join(' 或 ');
  }

  function coverageCount(ce, servants) {
    var n = 0;
    for (var i = 0; i < servants.length; i++) if (matches(ce, servants[i])) n++;
    return n;
  }

  /* 计算每位从者在当前所选礼装下的表现 */
  function evaluate(regionData, ceIds, mlb) {
    var ces = [];
    for (var i = 0; i < ceIds.length; i++) {
      for (var k = 0; k < regionData.ces.length; k++) {
        if (regionData.ces[k].id === ceIds[i]) { ces.push(regionData.ces[k]); break; }
      }
    }
    return regionData.servants.map(function (sv) {
      var pct = 0, flat = 0, hits = [], missing = [];
      for (var i = 0; i < ces.length; i++) {
        var ce = ces[i];
        var info = matchInfo(ce, sv);
        var ok = info.ok;
        var val = ceValue(ce, mlb);
        if (ok) { pct += val.pct; flat += val.flat; }
        else missing.push(ce);
        hits.push({ ce: ce, ok: ok, val: val, conditional: info.conditional, form: info.form });
      }
      return {
        sv: sv,
        pct: Math.round(pct * 10) / 10,
        flat: flat,
        hits: hits,
        missing: missing
      };
    });
  }

  return {
    className: className,
    attrName: attrName,
    classRank: classRank,
    ceValue: ceValue,
    matches: matches,
    matchInfo: matchInfo,
    condText: condText,
    coverageCount: coverageCount,
    evaluate: evaluate,
    CLASS_ORDER: CLASS_ORDER
  };
});
