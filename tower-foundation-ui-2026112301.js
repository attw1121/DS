window.mountTowerFoundation = function (options) {
  'use strict';

  const {getCatalog, buildFrame} = options;
  const {dimensions, example, colors, memberCategories, calculate, makeModel, woodMaterials,
    steelProfiles, rectangleSection, steelSection} = window.TowerFoundation;
  const byId = id => document.getElementById('tower-' + id);
  const form = byId('form');
  const fields = byId('fields');
  const output = byId('length');
  const error = byId('error');
  const modelError = byId('model-error');
  const loadForm = byId('load-form');
  const loadError = byId('load-error');
  const supportStatus = byId('support-status');
  const previewStatus = byId('preview-status');
  const supportResults = byId('support-results');
  const supportIssues = byId('support-issues');
  const legend = byId('legend');
  const inspector = byId('member-inspector');
  const platformLoad = byId('platform-load');
  const castPedestals = byId('cast-pedestals');
  const materialFields = byId('material-fields');
  let supportLoads;
  let currentShape;
  let baseModel;
  let supportUpdate = 0;
  const numberFormat = new Intl.NumberFormat('zh-TW', {maximumFractionDigits: 10});
  const detailFormat = new Intl.NumberFormat('zh-TW', {maximumFractionDigits: 3});
  const background = '#f8fbfa';
  const ink = '#314e54';
  const inputs = Object.fromEntries(dimensions.map(({key, number, label, min}) => {
    const field = document.createElement('label');
    field.textContent = number + ' ' + label;
    const input = document.createElement('input');
    input.id = 'tower-' + key;
    input.name = key;
    input.type = 'number';
    input.min = min;
    input.step = 'any';
    input.required = true;
    input.setAttribute('aria-describedby', error.id);
    field.append(input);
    fields.append(field);
    return [key, input];
  }));

  function canvas(name, description, width = 500, height = 320) {
    const element = byId(name);
    element.width = width * 2;
    element.height = height * 2;
    element.setAttribute('aria-label', description);
    const ctx = element.getContext('2d');
    ctx.scale(2, 2);
    ctx.clearRect(0, 0, width, height);
    ctx.lineWidth = 1.15;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 15px "Segoe UI", "Microsoft JhengHei", sans-serif';
    return ctx;
  }

  function line(ctx, a, b) {
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
  }

  function polygon(ctx, points, fill) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    points.slice(1).forEach(point => ctx.lineTo(...point));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.stroke();
  }

  function text(ctx, content, x, y) {
    const width = ctx.measureText(content).width + 8;
    ctx.fillStyle = background;
    ctx.fillRect(x - width / 2, y - 9, width, 18);
    ctx.fillStyle = ink;
    ctx.fillText(content, x, y);
  }

  function measure(ctx, axis, start, end, offset, label, position = (start[0] + end[0]) / 2) {
    const point = (value, fixed) => axis === 'x' ? [value, fixed] : [fixed, value];
    ctx.save();
    ctx.strokeStyle = '#52777b';
    const tick = (a, b) => {
      line(ctx, point(a, b), point(a, offset));
      line(ctx, point(a - 3, offset - 3), point(a + 3, offset + 3));
    };
    tick(...start);
    tick(...end);
    line(ctx, point(start[0], offset), point(end[0], offset));
    const labelPoint = axis === 'x' ? [position, offset - 10] : [offset, position];
    text(ctx, label, ...labelPoint);
    ctx.restore();
  }

  const annotated = (number, value) => number + ' ' + numberFormat.format(value);
  const describe = (title, shape, keys) => title + '，單位 mm。' + dimensions
    .filter(({key}) => keys.includes(key))
    .map(({key, number, label}) => annotated(number + ' ' + label, shape[key]))
    .concat(annotated('⑦ 梁全長', shape.length)).join('，');

  function drawPlan(shape) {
    const {radius, length, halfWidth, chord, pier} = shape;
    const ctx = canvas('plan', describe('平面圖', shape, ['diameter', 'projection', 'width']));
    const scale = 224 / length;
    const tip = length / 2;
    const x = value => 250 + value * scale;
    const y = value => 163 - value * scale;
    if (pier) {
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.translate(x(0), y(0));
        ctx.rotate(i * Math.PI / 2);
        const rect = (start, end, half, fill) => polygon(ctx, [
          [start * scale, -half * scale], [end * scale, -half * scale],
          [end * scale, half * scale], [start * scale, half * scale]
        ], fill);
        rect(chord, tip, halfWidth, '#d4ebe5');
        rect(pier.start, pier.end, pier.halfWidth, '#f6e0b9');
        line(ctx, [pier.topEnd * scale, -pier.halfWidth * scale], [pier.topEnd * scale, pier.halfWidth * scale]);
        ctx.restore();
      }
    }
    ctx.beginPath();
    ctx.arc(x(0), y(0), radius * scale, 0, 2 * Math.PI);
    ctx.fillStyle = '#dce8ec';
    ctx.fill();
    ctx.stroke();
    measure(ctx, 'x', [x(-tip), y(halfWidth)], [x(tip), y(halfWidth)], 29, annotated('⑦', length));
    measure(ctx, 'y', [y(halfWidth), x(tip)], [y(-halfWidth), x(tip)], 425, annotated('⑤', shape.width));
    measure(ctx, 'x', [x(-radius), y(0)], [x(radius), y(0)], 177, annotated('①', shape.diameter));
    measure(ctx, 'x', [x(radius), y(-halfWidth)], [x(tip), y(-halfWidth)], 290, annotated('②', shape.projection));
  }

  function drawSection(shape) {
    const {radius, length, top, clearance, outerSoffit, pier} = shape;
    const ctx = canvas('section', describe('剖面圖', shape, ['diameter', 'projection', 'innerDepth', 'outerDepth', 'clearance']));
    const tip = length / 2;
    const lowest = pier ? Math.min(0, outerSoffit) : 0;
    const highest = top + (pier?.height ?? 0);
    const scale = Math.min(328 / length, 178 / (highest - lowest));
    const x = value => 250 + value * scale;
    const y = value => 238 - (value - lowest) * scale;
    const profile = (points, fill) => polygon(ctx, points.map(([distance, height]) => [x(distance), y(height)]), fill);
    profile([[-radius, 0], [radius, 0], [radius, top], [-radius, top]], '#dce8ec');
    if (pier) {
      for (const side of [-1, 1]) {
        const arm = (points, fill) => profile(points.map(([distance, height]) => [side * distance, height]), fill);
        arm([[radius, clearance], [tip, outerSoffit], [tip, top], [radius, top]], '#d4ebe5');
        arm([[pier.start, top], [pier.end, top], [pier.topEnd, highest], [pier.start, highest]], '#f6e0b9');
      }
    }
    ctx.setLineDash([5, 4]);
    line(ctx, [67, y(0)], [433, y(0)]);
    ctx.setLineDash([]);
    text(ctx, '地面', 461, y(0));
    measure(ctx, 'x', [x(-tip), y(top)], [x(tip), y(top)], 30, annotated('⑦', length));
    // Stagger the vertical labels when the projected dimension lines are short.
    const innerMid = (y(top) + y(clearance)) / 2;
    const clearanceMid = Math.max(innerMid + 22, (y(clearance) + y(0)) / 2);
    measure(ctx, 'y', [y(top), x(-radius)], [y(clearance), x(-radius)], 42, annotated('③', shape.innerDepth), innerMid);
    measure(ctx, 'y', [y(clearance), x(-radius)], [y(0), 67], 42, annotated('⑥', clearance), clearanceMid);
    if (pier) {
      measure(ctx, 'y', [y(top), x(tip)], [y(outerSoffit), x(tip)], 457, annotated('④', shape.outerDepth),
        Math.min(y(0) - 22, (y(top) + y(outerSoffit)) / 2));
    }
    measure(ctx, 'x', [x(-radius), y(0)], [x(radius), y(0)], 269, annotated('①', shape.diameter));
    measure(ctx, 'x', [x(radius), y(clearance)], [x(tip), y(pier ? outerSoffit : clearance)], 306, annotated('②', shape.projection));
  }

  function drawFormworkSection(shape, {board, timber, steel}, layout) {
    const values = byId('formwork-section-values');
    const note = byId('formwork-section-note');
    if (!shape.projection) {
      const ctx = canvas('formwork-section', '梁突出長度為 0，無外伸梁底模板。', 660, 340);
      text(ctx, '目前無外伸梁底模板', 330, 170);
      values.replaceChildren();
      values.hidden = true;
      note.hidden = true;
      return;
    }
    values.hidden = false;
    note.hidden = false;
    const beamWidth = shape.width / 1000;
    const extension = window.TowerSupport.extensionWidth;
    const totalWidth = beamWidth + 2 * extension;
    const mm = value => detailFormat.format(value * 1000);
    const rows = [
      ['beam-width', '⑤ 梁寬', mm(beamWidth) + ' mm'],
      ['extension', '兩側外延', '各 ' + mm(extension) + ' mm'],
      ['total-width', '模板總寬', mm(totalWidth) + ' mm'],
      ['board', '模板厚度', board ? mm(board.height) + ' mm' : '待輸入'],
      ['timber', '木角材寬 × 高', timber ? mm(timber.width) + ' × ' + mm(timber.height) + ' mm' : '待輸入'],
      ['steel', '型鋼 H × B × 腹板厚 × 翼板厚',
        steel ? [steel.height, steel.width, steel.web, steel.flange].map(mm).join(' × ') + ' mm' : '待選規格'],
      ['support-gaps', '型鋼中心間距', layout ? layout.frameAcross.gaps.map(mm).join(' ＋ ') + ' mm' : '待自動配置']
    ];
    values.replaceChildren(...rows.map(([key, label, value]) => {
      const item = document.createElement('div');
      const term = document.createElement('dt');
      const detail = document.createElement('dd');
      term.textContent = label;
      detail.dataset.detail = key;
      detail.textContent = value;
      item.append(term, detail);
      return item;
    }));
    note.textContent = layout ? '圖示截取梁底局部，垂直比例放大，顯示至 H 型鋼。型鋼位置依自動配置結果標示。'
      : '圖示截取梁底局部，顯示至 H 型鋼。完成自動配置後會顯示型鋼位置。';

    const ctx = canvas('formwork-section', '梁底模板橫斷面。' +
      rows.map(([, label, value]) => label + ' ' + value).join('，'), 660, 340);
    const scale = 408 / totalWidth;
    const x = value => 42 + (value + extension) * scale;
    const [left, innerLeft, innerRight, right] = [-extension, 0, beamWidth, beamWidth + extension].map(x);
    const deck = 136;
    const sectionScale = 99 / ((board?.height ?? 0) + (timber?.height ?? 0) + (steel?.height ?? 0) || 1);
    const boardBottom = deck + (board ? Math.max(8, board.height * sectionScale) : 0);
    const timberBottom = boardBottom + (timber ? Math.max(15, timber.height * sectionScale) : 0);
    const steelBottom = timberBottom + (steel && layout ? Math.max(24, steel.height * sectionScale) : 0);
    const rectangle = (a, b, top, bottom, fill) => polygon(ctx, [[a, top], [b, top], [b, bottom], [a, bottom]], fill);
    function leader(from, y, labelY, label) {
      line(ctx, [from, y], [464, y]);
      line(ctx, [464, y], [492, labelY]);
      ctx.save();
      ctx.textAlign = 'left';
      ctx.fillStyle = ink;
      ctx.fillText(label, 501, labelY);
      ctx.restore();
    }

    rectangle(innerLeft, innerRight, 91, deck, '#cbe7e0');
    if (board) rectangle(left, right, deck, boardBottom, '#edc299');
    else {
      ctx.setLineDash([5, 3]);
      line(ctx, [left, deck], [right, deck]);
      ctx.setLineDash([]);
    }
    if (timber) rectangle(left, right, boardBottom, timberBottom, '#c49870');
    if (layout && steel) {
      const halfFlange = Math.max(7, steel.width * scale / 2);
      const halfWeb = Math.max(1, steel.web * scale / 2);
      const flange = Math.max(3, (steelBottom - timberBottom) * steel.flange / steel.height);
      for (const row of layout.frameAcross.positions) {
        const center = x(row);
        rectangle(center - halfFlange, center + halfFlange, timberBottom, timberBottom + flange, '#637691');
        rectangle(center - halfWeb, center + halfWeb, timberBottom + flange, steelBottom - flange, '#637691');
        rectangle(center - halfFlange, center + halfFlange, steelBottom - flange, steelBottom, '#637691');
      }
      const last = x(layout.frameAcross.positions.at(-1));
      leader(last + halfFlange, (timberBottom + steelBottom) / 2, 221, 'H 型鋼');
    }
    leader(innerRight, 111, 111, '大梁（局部）');
    if (board) leader(right, (deck + boardBottom) / 2, 144, '模板');
    if (timber) leader(right, (boardBottom + timberBottom) / 2, 179, '木角材');
    measure(ctx, 'x', [left, 90], [right, 90], 30, '模板總寬 ' + mm(totalWidth) + ' mm');
    measure(ctx, 'x', [innerLeft, 90], [innerRight, 90], 64, '⑤ ' + mm(beamWidth));
    if (innerLeft - left >= 33) {
      measure(ctx, 'x', [left, 90], [innerLeft, 90], 64, mm(extension));
      measure(ctx, 'x', [innerRight, 90], [right, 90], 64, mm(extension));
    }
  }

  function showMember(member) {
    const inspection = member?.inspection;
    inspector.hidden = !inspection;
    const announcement = byId('member-announcement');
    if (!inspection) {
      announcement.textContent = '';
      return;
    }
    const {category, arm, facts, catalogCode} = inspection;
    const {name, color} = memberCategories[category];
    const title = byId('member-title');
    title.style.setProperty('--swatch', color);
    title.textContent = [name, catalogCode].filter(Boolean).join(' · ') + (arm ? '（' + arm + '）' : '');
    let {loads = [], note = '此構件的個別載重尚未計算。'} = inspection;
    if (category === 'beam' && currentShape && [supportLoads.concrete, supportLoads.impact, supportLoads.live].every(Number.isFinite)) {
      const {concrete, impact, live} = supportLoads;
      loads = [
        ['梁內緣面載重估算', concrete * currentShape.innerDepth / 1000 + impact + live, 'tf/m²'],
        ['梁外緣面載重估算', concrete * currentShape.outerDepth / 1000 + impact + live, 'tf/m²']
      ];
      note = '面載重包含混凝土自重、澆注衝擊及活載重。';
    }
    const items = [...facts, ...loads].map(([label, value, unit]) => {
      const item = document.createElement('div');
      const term = document.createElement('dt');
      term.textContent = label;
      const detail = document.createElement('dd');
      detail.textContent = (typeof value === 'number' ? detailFormat.format(value) : value) + ' ' + unit;
      item.append(term, detail);
      return item;
    });
    byId('member-values').replaceChildren(...items);
    byId('member-note').textContent = note;
    announcement.textContent = title.textContent + '。' + items.map(
      item => item.firstChild.textContent + ' ' + item.lastChild.textContent).join('，') + '。' + note;
  }

  function showLegend(model) {
    const active = new Set(model.members.map(member => member.inspection?.category));
    const items = Object.entries(memberCategories).filter(([key]) => active.has(key)).map(([, {name, color}]) => {
      const item = document.createElement('li');
      item.textContent = name;
      item.style.setProperty('--swatch', color);
      return item;
    });
    legend.replaceChildren(...items);
  }

  const viewer = window.ScaffoldViewer3D.create(byId('model'), {
    label: '電塔基座支撐 3D 模型',
    surfaceSelection: true,
    onSelect: showMember,
    onError(failure) {
      modelError.textContent = failure.message;
      modelError.hidden = false;
    }
  });
  byId('member-clear').addEventListener('click', () => {
    viewer.clearSelection();
    byId('model').querySelector('canvas')?.focus({preventScroll: true});
  });
  const buttons = Array.from(byId('views').querySelectorAll('button'));
  function selectView(view) {
    viewer.setView(view);
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }

  function updateLoads() {
    function loadValue(id, positive = false) {
      const field = byId(id);
      const value = field.valueAsNumber;
      const valid = field.validity.valid && Number.isFinite(value) && (!positive || value > 0);
      field.setAttribute('aria-invalid', String(!valid));
      return valid ? value : NaN;
    }
    function showResult(id, value) {
      byId(id).value = Number.isFinite(value) ? numberFormat.format(value) : '—';
    }

    const concrete = loadValue('concrete-weight', true);
    const impact = loadValue('impact-load');
    const live = loadValue('live-load');
    const testLoad = loadValue('test-load', true);
    const safetyFactor = loadValue('safety-factor');
    loadError.hidden = [concrete, impact, live, testLoad, safetyFactor].every(Number.isFinite);

    for (const [edge, depth] of [['inner', inputs.innerDepth], ['outer', inputs.outerDepth]]) {
      const dead = depth.validity.valid ? concrete * (depth.valueAsNumber / 1000) : NaN;
      showResult(edge + '-dead', dead);
      showResult(edge + '-load', dead + impact + live);
    }
    const legsPerTestedFrame = 4;
    const legCapacity = testLoad / safetyFactor / legsPerTestedFrame;
    showResult('test-capacity', legCapacity);
    supportLoads = {concrete, impact, live, legCapacity};
  }

  function setupMaterials() {
    const sectionFormat = new Intl.NumberFormat('zh-TW', {maximumSignificantDigits: 7});
    const steelSize = byId('steel-size');
    const profileOptions = new Map(steelProfiles.map(profile => [profile.slice(0, 4).join('×'), profile]));
    for (const size of profileOptions.keys()) steelSize.add(new Option('H ' + size, size));
    const woodOptions = new Map(woodMaterials.map(material => [material.id, material]));
    const boardNote = byId('formwork-board-note');
    const sectionUpdates = [];
    let refreshSteelStress;

    function readPositiveValue(input) {
      const value = input.valueAsNumber;
      const valid = Number.isFinite(value) && value > 0;
      input.setAttribute('aria-invalid', String(input.validity.badInput || (input.value !== '' && !valid)));
      return valid ? value : NaN;
    }

    const calculateSection = {
      formwork: () => rectangleSection(1000, readPositiveValue(byId('formwork-thickness'))),
      timber: () => rectangleSection(readPositiveValue(byId('timber-width')), readPositiveValue(byId('timber-height'))),
      steel: () => steelSection(profileOptions.get(steelSize.value))
    };
    const properties = [['e', '彈性係數（E）'], ['fb', '容許應力（Fb）'], ['fv', '容許剪力（Fv）']];
    const metrics = [['Z', 'cm³'], ['I', 'cm⁴'], ['A', 'cm²']];
    for (const fieldset of materialFields.querySelectorAll('[data-material]')) {
      const key = fieldset.dataset.material;
      const name = fieldset.querySelector('legend').textContent;
      const title = document.createElement('p');
      title.className = 'tower-material-label';
      title.id = 'tower-' + key + '-properties';
      title.textContent = name + '材料性質（kgf/cm²）';
      const propertyFields = document.createElement('div');
      propertyFields.className = 'tower-material-properties';
      propertyFields.setAttribute('role', 'group');
      propertyFields.setAttribute('aria-labelledby', title.id);
      const steel = key === 'steel';
      const fields = steel ? [properties[0], ['fy', '降伏應力（fy）'], ...properties.slice(1)] : properties;
      const propertyInputs = fields.map(([code, text]) => {
        const label = document.createElement('label');
        label.textContent = text;
        const input = document.createElement('input');
        input.type = 'number';
        input.id = 'tower-' + key + '-' + code;
        input.min = '0';
        input.step = 'any';
        label.append(input);
        propertyFields.append(label);
        return [code, input];
      });

      if (steel) {
        const {e, fy, fb, fv} = Object.fromEntries(propertyInputs);
        e.value = '2040000';
        fy.value = '2520';
        fy.setAttribute('aria-describedby', 'tower-steel-stress-note');
        for (const result of [fb, fv]) {
          result.readOnly = true;
          result.placeholder = '—';
          result.setAttribute('aria-describedby', 'tower-steel-stress-note');
        }
        function updateSteelStress() {
          const yieldStress = readPositiveValue(fy);
          fb.value = Number.isFinite(yieldStress) ? Number((yieldStress * 0.60).toPrecision(15)) : '';
          fv.value = Number.isFinite(yieldStress) ? Number((yieldStress * 0.40).toPrecision(15)) : '';
        }
        fy.addEventListener('input', updateSteelStress);
        refreshSteelStress = updateSteelStress;
        updateSteelStress();
      }

      const woodSelect = byId(key + '-wood');
      if (woodSelect) {
        const solidWood = document.createElement('optgroup');
        solidWood.label = '實木';
        for (const material of woodOptions.values()) solidWood.append(new Option(material.label, material.id));
        woodSelect.insertBefore(solidWood, woodSelect.children[1] ?? null);
        woodSelect.addEventListener('change', () => {
          const material = woodOptions.get(woodSelect.value);
          for (const [code, input] of propertyInputs) input.value = material?.[code] ?? '';
          if (key === 'formwork') boardNote.hidden = !woodSelect.value || Boolean(material);
        });
      }

      const summary = document.createElement('dl');
      summary.className = 'tower-material-results';
      const outputs = metrics.map(([symbol, unit]) => {
        const item = document.createElement('div');
        const term = document.createElement('dt');
        term.textContent = symbol + '（' + unit + '）';
        const detail = document.createElement('dd');
        const result = document.createElement('output');
        result.id = 'tower-' + key + '-' + symbol.toLowerCase();
        result.setAttribute('aria-label', name + ' ' + term.textContent);
        detail.append(result);
        item.append(term, detail);
        summary.append(item);
        return [symbol, result];
      });
      fieldset.append(title, propertyFields, summary);

      function updateSection() {
        const section = calculateSection[key]();
        for (const [symbol, result] of outputs) result.value = section ? sectionFormat.format(section[symbol]) : '—';
      }
      fieldset.addEventListener('input', updateSection);
      sectionUpdates.push(updateSection);
      updateSection();
    }

    function material(key, dimensions, shearArea) {
      const section = calculateSection[key]();
      if (!section) return null;
      const strengths = Object.fromEntries(properties.map(([code]) => [code, byId(key + '-' + code).valueAsNumber]));
      return {...section, ...strengths, ...dimensions, shearArea: shearArea ?? section.A / 1.5};
    }
    return () => {
      refreshSteelStress();
      for (const updateSection of sectionUpdates) updateSection();
      const profile = profileOptions.get(steelSize.value);
      let steel = null;
      if (profile) {
        const [height, width, web, flange, fillet] = profile.map(value => value / 1000);
        steel = material('steel', {height, width, web, flange, fillet, fy: byId('steel-fy').valueAsNumber,
          webSlenderness: (height - 2 * flange - 2 * fillet) / web}, height * web * 10000);
      }
      return {steel, board: material('formwork', {height: byId('formwork-thickness').valueAsNumber / 1000}),
        timber: material('timber', {height: byId('timber-height').valueAsNumber / 1000,
          width: byId('timber-width').valueAsNumber / 1000})};
    };
  }

  function queueSupport() {
    if (supportUpdate) return;
    supportUpdate = window.requestAnimationFrame(() => {
      supportUpdate = 0;
      configureSupport();
    });
  }

  function configureSupport(manual = false) {
    let layout;
    let model = baseModel;
    let materials;
    try {
      updateDimensions();
      updateLoads();
      materials = readMaterials();
      model = baseModel;
      platformLoad.placeholder = Number.isFinite(supportLoads.live) ? numberFormat.format(supportLoads.live) : '';
      const platformPressure = !platformLoad.validity.valid ? NaN
        : platformLoad.value === '' ? supportLoads.live : platformLoad.valueAsNumber;
      platformLoad.setAttribute('aria-invalid', String(!platformLoad.validity.valid));
      layout = currentShape
        ? window.TowerSupport.plan(currentShape, {...supportLoads, ...materials,
          castPedestals: castPedestals.checked, platformPressure}, getCatalog(), buildFrame)
        : {message: '請先修正梁的尺寸設定。'};
      if (!layout.message) model = window.TowerSupport.addToModel(baseModel, layout);
      if (viewer.available && model) viewer.setModel(model);
    } catch (failure) {
      layout = {message: '支撐架模型無法產生。' + failure.message};
      model = baseModel;
      if (viewer.available && model) {
        try {
          viewer.setModel(model);
        } catch (fallbackFailure) {
          modelError.textContent = fallbackFailure.message;
          modelError.hidden = false;
        }
      }
    }
    const hasLayout = !layout.message;
    window.TowerMemberSchedule.render(byId('member-schedule'), layout);
    if (byId('calculation-details')) window.TowerCalculationReport.render(byId('calculation-details'), {
      layout, materials, shape: currentShape, loads: supportLoads, castPedestals: castPedestals.checked,
      testLoad: byId('test-load').valueAsNumber, safetyFactor: byId('safety-factor').valueAsNumber
    });
    if (currentShape && materials) drawFormworkSection(currentShape, materials, hasLayout ? layout : null);
    supportStatus.textContent = layout.message ?? (manual ? '已依目前輸入重新配置四臂梁下支撐架。' : '已產生四臂梁下的初估配置。');
    previewStatus.textContent = layout.message ?? ('支撐配置已更新。四臂共 ' +
      detailFormat.format(layout.legCount * 4) + ' 支腳，木角材中心間距 ' +
      detailFormat.format(layout.joistPitch * 100) + ' cm。');
    previewStatus.hidden = false;
    supportResults.hidden = !hasLayout;
    supportIssues.textContent = hasLayout ? layout.frame.issues.join(' ') : '';
    supportIssues.hidden = !supportIssues.textContent;
    if (hasLayout) {
      function formatBays(gaps) {
        const runs = [];
        for (const gap of gaps) {
          if (runs.at(-1)?.gap === gap) runs.at(-1).count++;
          else runs.push({gap, count: 1});
        }
        return runs.map(({gap, count}) => count + ' 跨 × ' + detailFormat.format(gap) + ' m').join(' → ');
      }
      byId('support-longitudinal').textContent = formatBays(layout.x.gaps);
      const sideBay = detailFormat.format(layout.platformWidth) + ' m 延伸';
      byId('support-transverse').textContent = sideBay + ' ＋ ' + formatBays(layout.y.gaps) + ' ＋ ' + sideBay;
      byId('extension-width').textContent = '兩側各 ' + detailFormat.format(layout.platformWidth) +
        ' m；梁端 ' + detailFormat.format(layout.endPlatformWidth) + ' m；模板總長 ' +
        detailFormat.format(layout.length) + ' m、總寬 ' + detailFormat.format(layout.width + 2 * layout.platformWidth) + ' m';
      byId('support-joist-pitch').textContent = detailFormat.format(layout.joistPitch * 100) + ' cm';
      byId('support-pressure').textContent = detailFormat.format(layout.pressure) + ' tf/m²';
      byId('support-count').textContent = detailFormat.format(layout.legCount * 4) + ' 支';
      byId('support-leg-load').textContent = detailFormat.format(layout.peakLegLoad) + '／' + detailFormat.format(layout.legCapacity) + ' tf／支';
    }
    if (model) {
      showLegend(model);
      showMember(null);
    }
  }

  function fillSupportExample() {
    for (const [id, value] of Object.entries({
      'formwork-thickness': '21', 'timber-width': '90', 'timber-height': '150',
      'steel-size': '200×100×5.5×8', 'steel-e': '2040000', 'steel-fy': '2520'
    })) {
      const field = byId(id);
      field.value = value;
      field.dispatchEvent(new Event('input', {bubbles: true}));
    }
    for (const id of ['formwork-wood', 'timber-wood']) {
      const field = byId(id);
      field.value = 'chinese-fir';
      field.dispatchEvent(new Event('change', {bubbles: true}));
    }
  }

  function updateDimensions() {
    const values = Object.fromEntries(dimensions.map(({key}) => [key, inputs[key].valueAsNumber]));
    for (const {key} of dimensions) inputs[key].setAttribute('aria-invalid', String(!inputs[key].validity.valid));
    if (values.width > values.diameter) inputs.width.setAttribute('aria-invalid', 'true');
    let shape;
    try {
      shape = calculate(values);
    } catch (failure) {
      currentShape = null;
      error.textContent = failure.message + ' 圖面保留上一組有效尺寸。';
      error.hidden = false;
      return;
    }
    error.hidden = true;
    output.value = numberFormat.format(shape.length);
    if (!currentShape || dimensions.some(({key}) => shape[key] !== currentShape[key])) {
      drawPlan(shape);
      drawSection(shape);
      baseModel = makeModel(shape);
    }
    currentShape = shape;
  }

  function reset() {
    for (const {key} of dimensions) inputs[key].value = example[key];
    queueSupport();
  }

  form.addEventListener('submit', event => event.preventDefault());
  loadForm.addEventListener('submit', event => event.preventDefault());
  byId('reset').addEventListener('click', reset);
  for (const button of buttons) {
    button.disabled = !viewer.available;
    button.addEventListener('click', () => selectView(button.dataset.view));
  }
  const readMaterials = setupMaterials();
  for (const element of [form, loadForm, materialFields, castPedestals, platformLoad]) {
    element.addEventListener('input', queueSupport);
    element.addEventListener('change', queueSupport);
  }
  byId('configure-support').addEventListener('click', () => {
    window.cancelAnimationFrame(supportUpdate);
    supportUpdate = 0;
    configureSupport(true);
  });
  byId('support-example').addEventListener('click', fillSupportExample);
  reset();
  selectView('iso');
  return queueSupport;
};
