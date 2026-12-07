(function (root) {
  'use strict';
  const f = value => Number.isFinite(value) ? Number(value.toPrecision(7)).toLocaleString('zh-TW', {maximumSignificantDigits: 7}) : value === Infinity ? '∞' : '—';
  function sections({layout, materials, shape, loads, castPedestals, testLoad, safetyFactor}) {
    const groups = [];
    const group = title => { const rows = []; groups.push({title, rows}); return (name, formula, substitution, result = '') => rows.push({name, formula, substitution, result}); };
    const check = (add, name, formula, substitution, actual, allowable, unit) => {
      const ratio = actual / allowable;
      add(name, formula, substitution + ` = ${f(actual)} ${unit}；容許 ${f(allowable)} ${unit}`,
        Number.isFinite(ratio) ? `${f(ratio * 100)}%・${ratio <= 1 + 1e-8 ? '符合' : '不符合'}` : '未能檢核');
    };
    let add = group('1. 載重與計算條件');
    if (shape && loads) {
      const depth = (Math.max(shape.innerDepth, shape.outerDepth) + (castPedestals ? shape.pier?.height ?? 0 : 0)) / 1000;
      add('梁下設計面載重 q', 'q = γc × [max(h內, h外) + h同澆墩座] + Impact + L/L',
        `${f(loads.concrete)} × ${f(depth)} + ${f(loads.impact)} + ${f(loads.live)} = ${f(loads.concrete * depth + loads.impact + loads.live)} tf/m²`);
      add('單腳容許承載', 'Pa = 整座試驗值 / 安全係數 / 4', `${f(testLoad)} / ${f(safetyFactor)} / 4 = ${f(loads.legCapacity)} tf/支`);
    }
    add('單位換算', '1 tf = 1000 kgf；1 m = 100 cm；1 tf/m = 10 kgf/cm', 'E、Fb、Fv：kgf/cm²；I：cm⁴；Z：cm³；As：cm²');
    for (const [key, name] of [['board', '模板（1 m 寬板帶）'], ['timber', '木角材'], ['steel', 'H 型鋼（強軸）']]) {
      add = group('2. ' + name + '斷面與材料性質');
      const m = materials?.[key];
      if (!m) { add('材料資料', '請輸入有效尺寸', '尚無可計算斷面'); continue; }
      add('材料性質', 'E；Fb；Fv', `${f(m.e)}；${f(m.fb)}；${f(m.fv)} kgf/cm²`);
      const h = m.height * 100, b = key === 'board' ? 100 : m.width * 100;
      if (key !== 'steel') {
        add('斷面積 A', 'A = b × h', `${f(b)} × ${f(h)} = ${f(m.A)} cm²`);
        add('慣性矩 I', 'I = b × h³ / 12', `${f(b)} × ${f(h)}³ / 12 = ${f(m.I)} cm⁴`);
        add('斷面模數 Z', 'Z = b × h² / 6', `${f(b)} × ${f(h)}² / 6 = ${f(m.Z)} cm³`);
        add('有效剪面積 As', 'As = A / 1.5', `${f(m.A)} / 1.5 = ${f(m.shearArea)} cm²`);
      } else {
        const tw = m.web * 100, tf = m.flange * 100, r = m.fillet * 100;
        const d = h - 2 * tf, c = d / 2 - r, y = (h - tf) / 2;
        const ar = (1 - Math.PI / 4) * r ** 2, qr = r ** 3 / 6, ir = (1 / 3 - Math.PI / 16) * r ** 4 + 2 * c * qr + c ** 2 * ar;
        add('斷面尺寸（cm）', 'H、B、tw、tf、r；d = H − 2tf；c = d/2 − r；y = (H − tf)/2', `${[h,b,tw,tf,r].map(f).join('、')}；d=${f(d)}；c=${f(c)}；y=${f(y)}`);
        add('每處內圓角', 'Ar=(1−π/4)r²；Qr=r³/6；Ir=(1/3−π/16)r⁴+2cQr+c²Ar', `Ar=${f(ar)} cm²；Qr=${f(qr)} cm³；Ir=${f(ir)} cm⁴`);
        add('斷面積 A', 'A = tw·d + 2B·tf + 4Ar', `${f(tw)}×${f(d)} + 2×${f(b)}×${f(tf)} + 4×${f(ar)} = ${f(m.A)} cm²`);
        add('慣性矩 I', 'I = tw·d³/12 + 2B·tf·(tf²/12+y²) + 4Ir', `${f(tw)}×${f(d)}³/12 + 2×${f(b)}×${f(tf)}×(${f(tf)}²/12+${f(y)}²) + 4×${f(ir)} = ${f(m.I)} cm⁴`);
        add('斷面模數／剪面積', 'Z = I/(H/2)；As = H·tw', `${f(m.I)}/(${f(h)}/2) = ${f(m.Z)} cm³；${f(h)}×${f(tw)} = ${f(m.shearArea)} cm²`);
        add('容許應力基準', 'Fb = 0.60fy；Fv = 0.40fy', `0.60×${f(m.fy)}=${f(m.fb)}；0.40×${f(m.fy)}=${f(m.fv)} kgf/cm²`);
        check(add, '腹板深厚比', '(H−2tf−2r)/tw ≤ 100/√(fy/1000)', `(${f(h)}−2×${f(tf)}−2×${f(r)})/${f(tw)}`, m.webSlenderness, 100 / Math.sqrt(m.fy / 1000), '');
      }
    }
    if (!layout || layout.message) {
      add = group('3. 構件檢核狀態');
      add('尚無有效配置', '須先有有效材料及可行支撐配置，才能代入跨距檢核', layout?.message ?? '請完成輸入；不沿用上一組配置數據。');
      return groups;
    }
    const {board, timber, steel, screening: s, joistPitch: pitch} = layout;
    const k = Math.hypot(1, (shape.outerSoffit - shape.clearance) / shape.projection);
    add = group('3. 配置與載重換算');
    add('梁端施工平台', '模板總長 = 梁突出長度 + 梁端平台長度；末排 x = 井桶側邊距 + Σ排序後跨距',
      `${f(layout.beamLength)} + ${f(layout.endPlatformWidth)} = ${f(layout.length)} m；新增支撐排距井桶邊 ${f(layout.x.positions.at(-1))} m`);
    add('順梁跨距排列', '包含平台新增跨，依井桶 → 梁外緣由小到大排序',
      `${layout.x.gaps.map(f).join(' → ')} m；井桶側邊距=${f(layout.x.positions[0])} m；平台端邊距=${f(layout.x.endMargin)} m`);
    add('梁端平台支承高度', 'z(x) = 梁內底高 + 梁底斜率×x − 模板厚 − 角材高 − 型鋼高',
      `${f(shape.clearance/1000)} + ${f((shape.outerSoffit-shape.clearance)/shape.projection)}×${f(layout.x.positions.at(-1))} − ${f(board.height)} − ${f(timber.height)} − ${f(steel.height)} = ${f(layout.soffit(layout.x.positions.at(-1))-board.height-timber.height-steel.height)} m`);
    add('斜率修正 k', 'k = √[1+((梁端底高−梁內底高)/突出長度)²]', `√[1+((${f(shape.outerSoffit)}−${f(shape.clearance)})/${f(shape.projection)})²] = ${f(k)}`);
    add('模板線載重 w', 'w = max(q梁下, q外延) × 1 m × 10', `max(${f(layout.pressure)}, ${f(layout.platformPressure)}) × 10 = ${f(s.boardLine)} kgf/cm`);
    const boardLimit = Math.min(Math.sqrt(8*board.fb*board.Z/s.boardLine), 2*board.fv*board.shearArea/s.boardLine, Math.cbrt(384*board.e*board.I/(5*240*s.boardLine))) / (100*k);
    add('模板抗彎跨距上限', 'Lb = √(8FbZ/w)', `√(8×${f(board.fb)}×${f(board.Z)}/${f(s.boardLine)})=${f(Math.sqrt(8*board.fb*board.Z/s.boardLine))} cm`);
    add('模板抗剪跨距上限', 'Lv = 2FvAs/w', `2×${f(board.fv)}×${f(board.shearArea)}/${f(s.boardLine)}=${f(2*board.fv*board.shearArea/s.boardLine)} cm`);
    add('模板撓度跨距上限', 'Lδ = ∛(384EI/(5×240w))', `∛(384×${f(board.e)}×${f(board.I)}/(5×240×${f(s.boardLine)}))=${f(Math.cbrt(384*board.e*board.I/(5*240*s.boardLine)))} cm`);
    add('木角材間距選定', '板跨上限=min[√(8FbZ/w), 2FvAs/w, ∛(384EI/(5×240w))]/(100k)；p上限=min(板跨上限, 木角材上限)', `板跨上限=${f(boardLimit)} m；木角材上限=${f(s.timberLimit)} m；p上限=${f(Math.min(boardLimit,s.timberLimit))} m`);
    add('實配木角材中心間距 p', 'n = ceil(含梁端平台總長/p上限)；p = 總長/n', `n=${layout.joistSpans}；${f(layout.length)}/${layout.joistSpans}=${f(pitch)} m`);
    function uniform(title, m, w, L, steelForces = false) {
      const row = group(title);
      row('計算條件', '均布等效線載重 w；計算跨度 L', `w=${f(w)} kgf/cm；L=${f(L)} cm`);
      row('彎矩／剪力', 'M=wL²/8；V=wL/2', `${f(w)}×${f(L)}²/8=${f(w*L**2/8)} kgf·cm；${f(w)}×${f(L)}/2=${f(w*L/2)} kgf`);
      if (steelForces) {
        check(row, '彎矩', 'M = wL²/8 ≤ Ma = Fb·Z', `${f(w)}×${f(L)}²/8；Ma=${f(m.fb)}×${f(m.Z)}`, w*L**2/8, m.fb*m.Z, 'kgf·cm');
        check(row, '剪力', 'V = wL/2 ≤ Va = Fv·As', `${f(w)}×${f(L)}/2；Va=${f(m.fv)}×${f(m.shearArea)}`, w*L/2, m.fv*m.shearArea, 'kgf');
      } else {
        check(row, '抗彎', 'fb = M/Z ≤ Fb', `${f(w*L**2/8)}/${f(m.Z)}`, w*L**2/8/m.Z, m.fb, 'kgf/cm²');
        check(row, '抗剪', 'fv = V/As ≤ Fv', `${f(w*L/2)}/${f(m.shearArea)}`, w*L/2/m.shearArea, m.fv, 'kgf/cm²');
      }
      check(row, '撓度', 'δ = 5wL⁴/(384EI) ≤ L/240', `5×${f(w)}×${f(L)}⁴/(384×${f(m.e)}×${f(m.I)})`, 5*w*L**4/(384*m.e*m.I), L/240, 'cm');
    }
    uniform('4. 模板檢核（簡支均布模型）', board, s.boardLine, s.boardSpanLength*100);
    for (const [i,t] of s.timberChecks.entries()) {
      add = group(`5.${i+1} 木角材 ${t.zone} ${t.kind}（${f(t.span)} m）`);
      add('計算範圍', '先按順梁 1 m 寬帶求內力，再乘實配間距 p', `p=${f(pitch)} m；L=${f(t.span)} m`);
      if (t.kind === '端部懸挑') {
        add('單位帶內力及變形係數 D', 'M₁=q外L²/2；V₁=q外L；D=q外L⁴/8', `q外=${f(t.pressure)}；M₁=${f(t.moment)} tf·m；V₁=${f(t.shear)} tf；D=${f(t.deformation)} tf·m³`);
      } else {
        add('分段載重（距本跨左端）', '每段 P=q(b−a)；S=P(a+b)/2', t.patches.map(v => `[${f(v.start)}, ${f(v.end)}] m：q=${f(v.load)} tf/m²，P=${f(v.load*(v.end-v.start))} tf`).join('；'));
        add('支承反力', 'R左=(ΣP·L−ΣS+M右−M左)/L', `ΣP=${f(t.total)} tf；ΣS=${f(t.firstMoment)} tf·m；M左=${f(t.leftMoment)}、M右=${f(t.rightMoment)} tf·m；R左=${f((t.total*t.span-t.firstMoment+t.rightMoment-t.leftMoment)/t.span)} tf`);
        add('彎矩及剪力包絡', '逐段 V末=V始−qℓ；M末=M始+(V始+V末)ℓ/2；V=0 處另取 M始+V始²/(2q)', `max|M₁|=${f(t.moment)} tf·m；max|V₁|=${f(t.shear)} tf`);
        add('撓度上界係數 D', 'D=min(5qmaxL⁴/384, ΣP·L³/48)+(|M左|+|M右|)L²/8', `qmax=${f(t.maxPressure)}；L=${f(t.span)}；ΣP=${f(t.total)}；D=${f(t.deformation)} tf·m³`);
      }
      check(add,'抗彎','fb=M₁·p·100000/Z ≤ Fb',`${f(t.moment)}×${f(pitch)}×100000/${f(timber.Z)}`,t.moment*pitch*100000/timber.Z,timber.fb,'kgf/cm²');
      check(add,'抗剪','fv=V₁·p·1000/As ≤ Fv',`${f(t.shear)}×${f(pitch)}×1000/${f(timber.shearArea)}`,t.shear*pitch*1000/timber.shearArea,timber.fv,'kgf/cm²');
      check(add,'撓度上界','δ=D·p·10⁹/(EI) ≤ 100L/240',`${f(t.deformation)}×${f(pitch)}×10⁹/(${f(timber.e)}×${f(timber.I)})`,t.deformation*pitch*1e9/(timber.e*timber.I),t.span*100/240,'cm');
    }
    add = group('6. 型鋼等效載重');
    const offset = Math.max(pitch, layout.x.positions[0], layout.x.endMargin);
    add('離散木角材載重包絡係數 C', 'a=max(p, 梁內端懸挑, 梁外端懸挑)；C=2(L水平+2a)/L水平', `a=max(${f(pitch)},${f(layout.x.positions[0])},${f(layout.x.endMargin)})=${f(offset)} m；C=2×(${f(layout.x.nominal)}+2×${f(offset)})/${f(layout.x.nominal)}=${f(s.steelFactor)}`);
    add('型鋼跨度', 'L = 最大順梁水平跨距 × k × 100', `${f(layout.x.nominal)}×${f(k)}×100=${f(s.steelSpan*100)} cm`);
    const sc = s.steelCheck;
    add('跨距求解條件', 'L 為斜向跨度（cm），a′=a·k·100；w₀為最大排原始線載重，w(L)=w₀(2+4a′/L)',
      `w₀=${f(sc.lineLoad)} kgf/cm；a′=${f(sc.offset)}×${f(k)}×100=${f(sc.offset*k*100)} cm。每個候選配置依自身端距求解，保留離散木角材載重包絡。`);
    add('彎矩容許水平跨距 LM', '解 w₀(2L²+4a′L)/8 ≤ FbZ，再除以 100k',
      `${f(sc.lineLoad)}×(2L²+4×${f(sc.offset*k*100)}×L)/8 ≤ ${f(steel.fb)}×${f(steel.Z)}；LM=${f(sc.limits[0])} m`);
    add('剪力容許水平跨距 LV', '解 w₀(2L+4a′)/2 ≤ FvAs，再除以 100k',
      `${f(sc.lineLoad)}×(2L+4×${f(sc.offset*k*100)})/2 ≤ ${f(steel.fv)}×${f(steel.shearArea)}；LV=${f(sc.limits[1])} m`);
    add('撓度容許水平跨距 Lδ', '解 5×240w₀(2L³+4a′L²) ≤ 384EI，再除以 100k',
      `5×240×${f(sc.lineLoad)}×(2L³+4×${f(sc.offset*k*100)}×L²) ≤ 384×${f(steel.e)}×${f(steel.I)}；Lδ=${f(sc.limits[2])} m`);
    add('型鋼方向間距選定', 'L容許=min(LM, LV, Lδ)；採用不超過 L容許且通過支腳承載與組立檢查的最大候選制式跨距',
      `min(${sc.limits.map(f).join(', ')})=${f(sc.maximum)} m；控制項：${sc.criterion}；採用最大水平間距=${f(layout.x.nominal)} m。端部補跨可較短。`);
    layout.frameAcross.steelLineLoads.forEach((q,i) => {
      const positions = layout.frameAcross.positions;
      const left = i === 0 ? -layout.platformWidth : (positions[i-1]+positions[i])/2;
      const right = i === positions.length-1 ? layout.width+layout.platformWidth : (positions[i]+positions[i+1])/2;
      const under = Math.max(0, Math.min(layout.width,right)-Math.max(0,left));
      const outside = right-left-under;
      add(`第 ${i+1} 排線載重`, 'q梁區 = 梁下分攤寬×q梁下 + 外延分攤寬×q外延；q端平台 = 全分攤寬×q外延；q包絡=max(q梁區,q端平台)', `${f(under)}×${f(layout.pressure)}+${f(outside)}×${f(layout.platformPressure)}=${f(layout.frameAcross.lineLoads[i])} tf/m；(${f(under)}+${f(outside)})×${f(layout.platformPressure)}=${f(layout.frameAcross.platformLineLoads[i])} tf/m；包絡=${f(q)} tf/m；w等效=${f(q)}×${f(s.steelFactor)}×10=${f(q*s.steelFactor*10)} kgf/cm`);
      uniform(`6.${i+1} 型鋼第 ${i+1} 排檢核`,steel,q*s.steelFactor*10,s.steelSpan*100,true);
    });
    add = group('7. 各支腳承載檢核（單臂；其餘三臂相同）');
    for (const [i,x] of layout.x.positions.entries()) for (const [j,y] of layout.frameAcross.positions.entries()) {
      const key = Math.round((x-layout.x.positions[0])*100000)+'/'+Math.round((y-layout.frameAcross.positions[0])*100000);
      const actual = layout.legLoadsByPoint.get(key);
      const applied = layout.x.beamTributaries[i]*layout.frameAcross.lineLoads[j] + layout.x.platformTributaries[i]*layout.frameAcross.platformLineLoads[j];
      check(add, `順梁 ${i+1}／橫梁 ${j+1}`, 'P = 梁區分攤長×q梁區 + 梁端平台分攤長×q端平台 + 架材分攤重量/1000 ≤ Pa', `${f(layout.x.beamTributaries[i])}×${f(layout.frameAcross.lineLoads[j])}+${f(layout.x.platformTributaries[i])}×${f(layout.frameAcross.platformLineLoads[j])}+${f((actual-applied)*1000)}/1000`,actual,layout.legCapacity,'tf');
    }
    return groups;
  }
  function render(container, input) {
    const nodes = sections(input).map(({title,rows}) => {
      const detail = document.createElement('details');
      detail.open = true;
      const summary = document.createElement('summary'); summary.textContent = title;
      const wrap = document.createElement('div'); wrap.className = 'tower-calculation-scroll';
      const table = document.createElement('table');
      const head = document.createElement('thead'); const header = document.createElement('tr');
      for (const label of ['項目','公式','代入過程／計算值','檢核']) { const th=document.createElement('th'); th.scope='col'; th.textContent=label; header.append(th); }
      head.append(header); const body=document.createElement('tbody');
      for (const row of rows) { const tr=document.createElement('tr'); for (const key of ['name','formula','substitution','result']) {const cell=document.createElement(key==='name'?'th':'td'); if(key==='name') cell.scope='row'; cell.textContent=row[key]; tr.append(cell);} body.append(tr); }
      table.append(head,body); wrap.append(table); detail.append(summary,wrap); return detail;
    });
    container.replaceChildren(...nodes);
  }
  root.TowerCalculationReport = {sections, render};
})(typeof window === 'undefined' ? globalThis : window);
