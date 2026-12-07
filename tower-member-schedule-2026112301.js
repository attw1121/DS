(function (root) {
  'use strict';
  const names = {frame: '平主架', main: '主架', rail: '橫桿', brace: '斜桿', other: '其他桿件'};
  const fixed = {V62020: '標準基座', V62025: '輔助桿', V62050: '輔助桿', U48601: '上調整座', J48601: '下調整座'};
  const order = {平主架: 0, 主架: 1, 輔助桿: 2, 標準基座: 3, 上調整座: 4, 下調整座: 5, 橫桿: 6, 斜桿: 7};
  const f = value => new Intl.NumberFormat('zh-TW', {maximumFractionDigits: 3}).format(value);
  function summarize(layout) {
    if (!layout || layout.message) return null;
    const groups = new Map();
    for (const member of layout.frame.members) {
      const part = layout.parts.get(member.code);
      let row = groups.get(member.code);
      if (!row) {
        row = {code: member.code, name: fixed[member.code] ?? names[part?.kind] ?? '其他桿件',
          size: part?.size, rise: part?.rise, kind: part?.kind,
          unitWeight: Number.isFinite(part?.weight) && part.weight > 0 ? part.weight : null,
          singleCount: 0, minLength: Infinity, maxLength: 0};
        groups.set(member.code, row);
      }
      const length = Math.hypot(...member.end.map((value, i) => value - member.start[i]));
      row.singleCount++;
      row.minLength = Math.min(row.minLength, length);
      row.maxLength = Math.max(row.maxLength, length);
    }
    const rows = [...groups.values()].map(row => {
      const jack = ['U48601', 'J48601'].includes(row.code);
      const range = Math.abs(row.maxLength - row.minLength) < 1e-8
        ? f(row.minLength * 1000) : f(row.minLength * 1000) + '～' + f(row.maxLength * 1000);
      const dimensions = jack ? '伸出量 ' + range + ' mm'
        : row.kind === 'brace' && row.size > 0 && row.rise > 0
        ? '跨距 ' + f(row.size * 1000) + ' × 高差 ' + f(row.rise * 1000) + ' mm'
        : row.size > 0 ? '制式長度 ' + f(row.size * 1000) + ' mm' : '模型端點距離 ' + range + ' mm';
      const count = row.singleCount * 4;
      return {...row, dimensions, count, weight: row.unitWeight === null ? null : row.unitWeight * count};
    }).sort((a,b) => (order[a.name] ?? 8) - (order[b.name] ?? 8) ||
      (a.size ?? 0) - (b.size ?? 0) || (a.rise ?? 0) - (b.rise ?? 0) || a.code.localeCompare(b.code));
    return {rows, singleCount: rows.reduce((sum,r)=>sum+r.singleCount,0),
      count: rows.reduce((sum,r)=>sum+r.count,0),
      knownWeight: rows.reduce((sum,r)=>sum+(r.weight ?? 0),0),
      completeWeight: rows.every(r=>r.weight !== null)};
  }
  function render(container, layout) {
    const result = summarize(layout);
    container.replaceChildren();
    const status = document.createElement('p'); status.className = 'tower-detail';
    if (!result) {
      status.textContent = layout?.message ?? '完成自動配置後顯示桿件尺寸及數量。';
      container.append(status);
      return;
    }
    status.textContent = `共 ${result.rows.length} 種料號；單臂 ${result.singleCount} 件，四臂 ${result.count} 件。` +
      `${result.completeWeight ? '桿件總重' : '已知單重部分合計'} ${f(result.knownWeight)} kg。`;
    const wrap = document.createElement('div'); wrap.className = 'tower-calculation-scroll';
    const table = document.createElement('table');
    const caption = document.createElement('caption'); caption.textContent = '四臂梁下支撐架（含兩側與梁端施工平台）';
    const head = document.createElement('thead'), header = document.createElement('tr');
    for (const label of ['料號', '桿件名稱', '尺寸／規格', '單臂數量（件）', '四臂總數（件）', '單重（kg/件）', '總重（kg）']) {
      const th = document.createElement('th'); th.scope='col'; th.textContent=label; header.append(th);
    }
    head.append(header);
    const body = document.createElement('tbody');
    for (const row of result.rows) {
      const tr = document.createElement('tr');
      [row.code,row.name,row.dimensions,row.singleCount,row.count,
        row.unitWeight === null ? '未提供' : f(row.unitWeight),row.weight === null ? '未計' : f(row.weight)]
        .forEach((value,i)=>{const td=document.createElement(i===0?'th':'td'); if(i===0) td.scope='row'; td.textContent=String(value); tr.append(td);});
      body.append(tr);
    }
    table.append(caption,head,body); wrap.append(table); container.append(status,wrap);
  }
  root.TowerMemberSchedule = Object.freeze({summarize, render});
})(typeof window === 'undefined' ? globalThis : window);
