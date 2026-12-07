(function (root) {
  'use strict';

  const edgeClearance = 0.10;
  const platformWidth = 0.90;
  const deflectionRatio = 240;
  const tolerance = 1e-8;
  const pointKey = ([x, y]) => Math.round(x * 100000) + '/' + Math.round(y * 100000);
  const fixedCategories = {
    V62020: 'base', V62025: 'extension', V62050: 'extension', J48601: 'lowerJack', U48601: 'upperJack'
  };
  const catalogCategories = {frame: 'flat', main: 'post', rail: 'rail', brace: 'brace'};

  // Cross-section units are cm, kgf; candidate spans and tributary widths are m.
  function lineCapacity(section, span) {
    const length = span * 100;
    return Math.min(
      8 * section.fb * section.Z / length ** 2,
      2 * section.fv * section.shearArea / length,
      384 * section.e * section.I / (5 * deflectionRatio * length ** 3)
    );
  }

  // Keep the existing discrete-joist envelope while solving the three span
  // inequalities explicitly. L and a are along the sloping girder in cm.
  function steelSpanCheck(section, lineLoad, horizontalSpan, slopeFactor, offset) {
    const a = offset * slopeFactor * 100;
    const L = horizontalSpan * slopeFactor * 100;
    const momentCapacity = section.fb * section.Z;
    const shearCapacity = section.fv * section.shearArea;
    const rigidity = section.e * section.I;
    function rootLimit(ratio) {
      if (ratio(0) >= 1) return 0;
      let lower = 0, upper = 1;
      while (ratio(upper) < 1 && upper < 1e12) upper *= 2;
      for (let i = 0; i < 80; i++) {
        const middle = (lower + upper) / 2;
        if (ratio(middle) <= 1) lower = middle;
        else upper = middle;
      }
      return lower;
    }
    const momentAt = length => lineLoad * (2 * length ** 2 + 4 * a * length) / 8;
    const shearAt = length => lineLoad * (2 * length + 4 * a) / 2;
    const deflectionRatioAt = length => 5 * lineLoad * deflectionRatio *
      (2 * length ** 3 + 4 * a * length ** 2) / (384 * rigidity);
    const limits = lineLoad === 0 ? [Infinity, Infinity, Infinity] : [
      rootLimit(length => momentAt(length) / momentCapacity),
      rootLimit(length => shearAt(length) / shearCapacity),
      rootLimit(deflectionRatioAt)
    ];
    const maximum = Math.min(...limits);
    return {
      moment: momentAt(L), momentCapacity, shear: shearAt(L), shearCapacity,
      deflection: deflectionRatioAt(L) * L / deflectionRatio,
      deflectionCapacity: L / deflectionRatio,
      limits: limits.map(limit => limit / (100 * slopeFactor)),
      maximum: maximum / (100 * slopeFactor),
      criterion: ['彎矩', '剪力', '撓度'][limits.indexOf(maximum)],
      lineLoad, offset, slopeFactor
    };
  }

  function axisCandidates(length, sizes, shortBaysAtStart = false) {
    const candidates = new Map();
    const usable = length - 2 * edgeClearance;
    for (const primary of sizes) {
      for (const last of sizes) {
        if (last > primary || last > usable + tolerance) continue;
        const repeats = Math.floor((usable - last + tolerance) / primary);
        if (repeats > 150) continue;
        const gaps = Array(repeats).fill(primary);
        const position = shortBaysAtStart && (last === 0.6 || last === 0.9) ? 0 : Math.floor(repeats / 2);
        gaps.splice(position, 0, last);
        const total = repeats * primary + last;
        const free = length - total;
        const minimum = Math.max(edgeClearance, free - gaps.at(-1) / 2);
        const maximum = Math.min(free - edgeClearance, gaps[0] / 2);
        if (minimum > maximum + tolerance) continue;
        const margin = shortBaysAtStart ? Math.max(minimum, Math.min(maximum, free / 2)) : free / 2;
        const endMargin = free - margin;
        if (endMargin > gaps.at(-1) / 2 + tolerance || margin > gaps[0] / 2 + tolerance) continue;
        const nominal = Math.max(...gaps);
        const positions = [margin];
        for (const gap of gaps) positions.push(positions.at(-1) + gap);
        const tributaries = positions.map((_, i) => i === 0 ? margin + gaps[0] / 2 :
          i === gaps.length ? endMargin + gaps.at(-1) / 2 : (gaps[i - 1] + gaps[i]) / 2);
        candidates.set(gaps.join('/'), {gaps, positions, tributaries, nominal, endMargin});
      }
    }
    return [...candidates.values()];
  }

  function extendAcross(across, width, pressure, platformPressure) {
    const positions = [across.positions[0] - platformWidth, ...across.positions, across.positions.at(-1) + platformWidth];
    const gaps = [platformWidth, ...across.gaps, platformWidth];
    const boundaries = [-platformWidth, ...positions.slice(1).map((position, index) => (position + positions[index]) / 2),
      width + platformWidth];
    const lineLoads = positions.map((_, index) => {
      const start = boundaries[index], end = boundaries[index + 1];
      const underBeam = Math.max(0, Math.min(width, end) - Math.max(0, start));
      return underBeam * pressure + (end - start - underBeam) * platformPressure;
    });
    return {gaps, positions, lineLoads};
  }

  // Each timber span is screened against the loads that actually cross it.
  // All loads and moments here apply to a one-metre longitudinal tributary strip.
  function timberPitchLimit(timber, positions, width, pressure, outsidePressure) {
    const loadZones = [[-platformWidth, 0, outsidePressure], [0, width, pressure],
      [width, width + platformWidth, outsidePressure]];
    const overhangs = [positions[0] + platformWidth, width + platformWidth - positions.at(-1)];
    const endMoments = overhangs.map(length => -outsidePressure * length ** 2 / 2);
    const stiffness = timber.e * timber.I;
    let limit = {pitch: Infinity, criterion: '', span: 0};
    const details = [];
    function check(span, moment, shear, deformation, source) {
      details.push({span, moment, shear, deformation, ...source});
      const checks = [
        ['抗彎', timber.fb * timber.Z / (moment * 100000)],
        ['抗剪', timber.fv * timber.shearArea / (shear * 1000)],
        ['撓度', span * 100 / deflectionRatio * stiffness / (deformation * 1e9)]
      ];
      for (const [criterion, pitch] of checks) {
        if (pitch < limit.pitch) limit = {pitch, criterion, span};
      }
    }

    for (const span of overhangs) {
      if (span > tolerance && outsidePressure > 0) {
        check(span, outsidePressure * span ** 2 / 2, outsidePressure * span, outsidePressure * span ** 4 / 8,
          {kind: '端部懸挑', pressure: outsidePressure});
      }
    }
    for (let i = 0; i < positions.length - 1; i++) {
      const left = positions[i], right = positions[i + 1], span = right - left;
      const patches = loadZones.map(([start, end, load]) => ({
        start: Math.max(left, start) - left, end: Math.min(right, end) - left, load
      })).filter(patch => patch.end > patch.start);
      const leftMoment = i === 0 ? endMoments[0] : 0;
      const rightMoment = i === positions.length - 2 ? endMoments[1] : 0;
      let total = 0, firstMoment = 0, maxPressure = 0;
      for (const {start, end, load} of patches) {
        const force = (end - start) * load;
        total += force;
        firstMoment += force * (start + end) / 2;
        maxPressure = Math.max(maxPressure, load);
      }
      let shear = (total * span - firstMoment + rightMoment - leftMoment) / span;
      let moment = leftMoment;
      let maxShear = Math.abs(shear);
      let maxMoment = Math.max(Math.abs(leftMoment), Math.abs(rightMoment));
      for (const {start, end, load} of patches) {
        const length = end - start;
        const nextShear = shear - load * length;
        if (shear > 0 && nextShear < 0) maxMoment = Math.max(maxMoment, Math.abs(moment + shear ** 2 / (2 * load)));
        moment += (shear + nextShear) * length / 2;
        shear = nextShear;
        maxShear = Math.max(maxShear, Math.abs(shear));
        maxMoment = Math.max(maxMoment, Math.abs(moment));
      }
      // Bound deflection by a uniform envelope or the total load at midspan.
      const deformation = Math.min(5 * maxPressure * span ** 4 / 384, total * span ** 3 / 48)
        + (Math.abs(leftMoment) + Math.abs(rightMoment)) * span ** 2 / 8;
      check(span, maxMoment, maxShear, deformation,
        {kind: '支承間跨', patches, leftMoment, rightMoment, total, firstMoment, maxPressure});
    }
    return {...limit, details};
  }

  function legLoads(frame, along, across, parts) {
    const masses = new Map();
    for (const member of frame.members) {
      const halfWeight = (parts.get(member.code)?.weight ?? 0) / 2;
      for (const end of [member.start, member.end]) {
        const point = pointKey(end);
        masses.set(point, (masses.get(point) ?? 0) + halfWeight);
      }
    }
    let maximum = 0;
    const byPoint = new Map();
    for (const [i, x] of along.positions.entries()) {
      for (const [j, y] of across.positions.entries()) {
        const point = pointKey([x - along.positions[0], y - across.positions[0]]);
        const mass = masses.get(point) ?? 0;
        const load = along.beamTributaries[i] * across.lineLoads[j] +
          along.platformTributaries[i] * across.platformLineLoads[j] + mass / 1000;
        byPoint.set(point, load);
        maximum = Math.max(maximum, load);
      }
    }
    return {byPoint, maximum};
  }

  function plan(shape, {concrete, impact, live, legCapacity, board, timber, steel, castPedestals, platformPressure = live}, catalog, buildFrame) {
    if (!(shape.projection > 0)) return {message: '梁突出長度為 0，無需配置外伸梁支撐。'};
    if (![concrete, impact, live, legCapacity].every(Number.isFinite)) return {message: '請填入有效的載重與載重試驗資料。'};
    if (!Number.isFinite(platformPressure) || platformPressure < 0) return {message: '兩側與梁端平台面載重須為大於或等於 0 的數值。'};
    const missingMaterials = [['模板', board], ['木角材', timber], ['型鋼', steel]].flatMap(([name, material]) => {
      if (!material) return [name + '尺寸'];
      const missing = [['e', 'E'], ['fb', 'Fb'], ['fv', 'Fv']]
        .filter(([key]) => !(Number.isFinite(material[key]) && material[key] > 0)).map(([, label]) => label);
      return missing.length ? [name + ' ' + missing.join('、')] : [];
    });
    if (missingMaterials.length) {
      return {message: '請補齊' + missingMaterials.join('；') + '，再產生支撐架。'};
    }

    const beamLength = shape.projection / 1000;
    const length = beamLength + platformWidth;
    const width = shape.width / 1000;
    const radius = shape.radius / 1000;
    if (width / 2 + platformWidth > radius + tolerance) {
      return {message: '目前井桶直徑及梁寬會使井桶旁的 90 cm 延伸區重疊。'};
    }
    const layerDepth = board.height + timber.height + steel.height;
    const slope = (shape.outerSoffit - shape.clearance) / shape.projection;
    const slopeLengthFactor = Math.hypot(1, slope);
    const soffit = distance => shape.clearance / 1000 + slope * distance;
    const extraDepth = castPedestals ? (shape.pier?.height ?? 0) : 0;
    const pressure = concrete * (Math.max(shape.innerDepth, shape.outerDepth) + extraDepth) / 1000 + impact + live;
    if (!Number.isFinite(pressure) || !Number.isFinite(slope)) return {message: '尺寸或載重超出可計算範圍。'};
    if (Math.min(soffit(0), soffit(length)) <= layerDepth) return {message: '梁底淨高不足，無法配置模板、木角材與型鋼。'};
    if (steel.webSlenderness > 100 / Math.sqrt(steel.fy / 1000)) {
      return {message: '所選型鋼腹板深厚比超出基準剪應力的適用範圍，請選擇其他規格或另行檢核。'};
    }
    const braces = new Set(catalog.filter(part => part.kind === 'brace' && part.rise === 1.5).map(part => part.size));
    const sizes = [...new Set(catalog.filter(part => part.kind === 'rail' && braces.has(part.size)).map(part => part.size))]
      .sort((a, b) => b - a);
    if (!sizes.includes(platformWidth)) return {message: '桿件資料庫須有 90 cm 橫桿及對應斜桿，才能配置兩側與梁端平台支撐架。'};
    const along = axisCandidates(beamLength, sizes, true).filter(axis => axis.endMargin <= platformWidth / 2 + tolerance).map(axis => {
      // Include the platform bay in the same ascending run from well to tip.
      const gaps = [...axis.gaps, platformWidth].sort((a, b) => a - b);
      const free = length - gaps.reduce((sum, gap) => sum + gap, 0);
      const minimum = Math.max(edgeClearance, free - Math.min(platformWidth, gaps.at(-1)) / 2);
      const maximum = Math.min(free - edgeClearance, gaps[0] / 2);
      if (minimum > maximum + tolerance) return null;
      const margin = Math.max(minimum, Math.min(maximum, axis.positions[0]));
      const positions = [margin];
      for (const gap of gaps) positions.push(positions.at(-1) + gap);
      const boundaries = [0, ...positions.slice(1).map((position, i) => (position + positions[i]) / 2), length];
      const tributaries = positions.map((_, i) => boundaries[i+1] - boundaries[i]);
      const beamTributaries = positions.map((_, i) => Math.max(0, Math.min(beamLength, boundaries[i+1]) - boundaries[i]));
      return {...axis, positions, gaps, endMargin: free - margin, nominal: Math.max(axis.nominal, platformWidth), tributaries,
        beamTributaries, platformTributaries: tributaries.map((value, i) => value - beamTributaries[i])};
    }).filter(Boolean);
    const across = axisCandidates(width, sizes);
    if (!along.length || !across.length) return {message: '梁底範圍放不下符合邊距的制式橫桿與斜桿跨距。'};

    // Maximum one-way span limits for the 1 m board strip.
    const boardLine = Math.max(pressure, platformPressure) * 10;
    const boardSpan = Math.min(
      Math.sqrt(8 * board.fb * board.Z / boardLine),
      2 * board.fv * board.shearArea / boardLine,
      Math.cbrt(384 * board.e * board.I / (5 * deflectionRatio * boardLine))
    ) / (100 * slopeLengthFactor);
    const centimetres = (value, digits = 1) => (value * 100).toFixed(digits) + ' cm';
    if (boardSpan < timber.width - tolerance) {
      return {message: '目前載重下模板容許板跨上限為 ' + centimetres(boardSpan, 2) +
        '，小於木角材寬 ' + centimetres(timber.width) + '，無法排入角材。'};
    }
    const grids = [];
    let widestTimberPitch = 0;
    let widestTimberCheck;
    for (const y of across) {
      if (y.positions[0] > platformWidth / 2 + tolerance || y.endMargin > platformWidth / 2 + tolerance) continue;
      const frameAcross = extendAcross(y, width, pressure, platformPressure);
      frameAcross.platformLineLoads = extendAcross(y, width, platformPressure, platformPressure).lineLoads;
      frameAcross.steelLineLoads = frameAcross.lineLoads.map((load, i) => Math.max(load, frameAcross.platformLineLoads[i]));
      const longestTimberSpan = Math.max(y.nominal, platformWidth);
      const timberCheck = timberPitchLimit(timber, frameAcross.positions, width, pressure, platformPressure);
      const platformTimberCheck = timberPitchLimit(timber, frameAcross.positions, width, platformPressure, platformPressure);
      timberCheck.details.forEach(check => { check.zone = '梁身'; });
      platformTimberCheck.details.forEach(check => { check.zone = '梁端平台'; });
      timberCheck.details.push(...platformTimberCheck.details);
      if (platformTimberCheck.pitch < timberCheck.pitch) {
        timberCheck.pitch = platformTimberCheck.pitch;
        timberCheck.criterion = platformTimberCheck.criterion;
        timberCheck.span = platformTimberCheck.span;
      }
      const maxTimberPitch = Math.min(boardSpan, timberCheck.pitch);
      if (maxTimberPitch > widestTimberPitch) {
        widestTimberPitch = maxTimberPitch;
        widestTimberCheck = timberCheck;
      }
      const joistSpans = Math.ceil(length / maxTimberPitch);
      if (joistSpans > 400) continue;
      const joistPitch = length / joistSpans;
      if (joistPitch < timber.width - tolerance) continue;
      if (y.positions[0] < steel.width / 2 - tolerance || frameAcross.gaps.some(gap => gap < steel.width - tolerance)) continue;
      const peakTransverseLoad = Math.max(...frameAcross.steelLineLoads);
      const steelLine = peakTransverseLoad * 10;
      for (const x of along) {
        const legCount = x.positions.length * frameAcross.positions.length;
        if (legCount > 400) continue;
        // Envelope a concentrated load from discrete joists by allowing a full pitch at a span boundary.
        const spanOffset = Math.max(joistPitch, x.positions[0], x.endMargin);
        const steelFactor = (x.nominal + 2 * spanOffset) * 2 / x.nominal;
        const steelSpan = x.nominal * slopeLengthFactor;
        const steelCapacity = lineCapacity(steel, steelSpan);
        const steelCheck = steelSpanCheck(steel, steelLine, x.nominal, slopeLengthFactor, spanOffset);
        if (x.nominal > steelCheck.maximum + tolerance ||
            steelCheck.moment > steelCheck.momentCapacity * (1 + tolerance) ||
            steelCheck.shear > steelCheck.shearCapacity * (1 + tolerance) ||
            steelCheck.deflection > steelCheck.deflectionCapacity * (1 + tolerance) ||
            x.positions.some((_, i) => frameAcross.lineLoads.some((load, j) =>
              x.beamTributaries[i] * load + x.platformTributaries[i] * frameAcross.platformLineLoads[j] > legCapacity + tolerance))) continue;
        const boardSpanLength = joistPitch * slopeLengthFactor;
        grids.push({x, y, frameAcross, legCount, joistPitch, joistSpans, screening: {
          boardSpanLength, boardLine, boardCapacity: lineCapacity(board, boardSpanLength),
          timberSpan: longestTimberSpan, timberLine: boardLine * joistPitch, timberLimit: timberCheck.pitch,
          timberChecks: timberCheck.details,
          steelSpan, steelFactor, steelCapacity, steelCheck
        }});
      }
    }
    if (!grids.length && widestTimberPitch > 0 && widestTimberPitch < timber.width - tolerance) {
      return {message: '梁身與延伸區檢核後，木角材間距上限為 ' + centimetres(widestTimberPitch, 2) +
        '，小於角材寬 ' + centimetres(timber.width) + '。控制項為木角材' + widestTimberCheck.criterion +
        '（跨距 ' + centimetres(widestTimberCheck.span) + '）。'};
    }
    const averageSpan = axis => axis.gaps.reduce((sum, gap) => sum + gap, 0) / axis.gaps.length;
    grids.sort((a, b) => b.x.nominal - a.x.nominal || averageSpan(b.x) - averageSpan(a.x) ||
      a.legCount - b.legCount || a.joistSpans - b.joistSpans || b.y.nominal - a.y.nominal);
    const parts = new Map(catalog.map(part => [part.code, part]));
    let failedHeight = false;
    let exceededPreview = false;
    for (const grid of grids) {
      const {x, frameAcross} = grid;
      let frame;
      try {
        frame = buildFrame(x.gaps, frameAcross.gaps, soffit(x.positions[0]) - layerDepth,
          soffit(x.positions.at(-1)) - layerDepth);
      } catch (failure) {
        if (!failure.towerFrameFit) throw failure;
        failedHeight = true;
        continue;
      }
      const {maximum: peakLegLoad, byPoint: legLoadsByPoint} = legLoads(frame, x, frameAcross, parts);
      if (peakLegLoad > legCapacity + tolerance) continue;
      const modelMemberCount = 4 * (frame.members.length + 2 + grid.joistSpans + frameAcross.positions.length) + 9;
      if (modelMemberCount > 6000) {
        exceededPreview = true;
        continue;
      }
      return {...grid, frame, length, beamLength, endPlatformWidth: platformWidth, width, radius, soffit, pressure, platformWidth, platformPressure,
        peakLegLoad, legCapacity, legLoadsByPoint, parts, board, timber, steel};
    }
    return {message: exceededPreview ? '候選配置超出 3D 實體圖可顯示的桿件數量。'
      : failedHeight
      ? '符合材料與載重的候選跨距中，部分支撐高度無法用現有主架與調整座組立，且無其他可用組合。'
      : '目前沒有同時符合材料、單支荷載及制式間距的組合。請檢查材料規格或梁底範圍。'};
  }

  function addToModel(base, layout) {
    const {frame, x, frameAcross, radius, length, width, soffit, board, timber, steel, joistSpans, joistPitch,
      screening, pressure, platformPressure, legLoadsByPoint, legCapacity, parts} = layout;
    const extendedHalfWidth = width / 2 + platformWidth;
    const members = [...base.members];
    const categories = root.TowerFoundation.memberCategories;
    const rotations = [point => point, ([a, b, z]) => [-b, a, z],
      ([a, b, z]) => [-a, -b, z], ([a, b, z]) => [b, -a, z]];
    const local = ([a, b, z]) => [a + radius + x.positions[0], b + frameAcross.positions[0] - width / 2, z];
    const colors = {...base.colors};
    for (const [index, orient] of rotations.entries()) {
      const arm = ['＋X', '＋Y', '－X', '－Y'][index];
      for (const member of frame.members) {
        const part = parts.get(member.code);
        const category = fixedCategories[member.code] ?? catalogCategories[part?.kind] ?? 'other';
        const start = orient(local(member.start));
        const end = orient(local(member.end));
        const modelLength = Math.hypot(...end.map((value, i) => value - start[i]));
        const facts = [];
        if (part?.size > 0) facts.push([category === 'brace' || category === 'rail' ? '制式跨距' : '制式長度', part.size, 'm']);
        if (part?.rise > 0) facts.push(['制式高差', part.rise, 'm']);
        const jack = category === 'upperJack' || category === 'lowerJack';
        facts.push([jack ? '調整座伸出量' : '模型端點距離', modelLength, 'm']);
        if (part?.weight > 0) facts.push(['資料庫單重', part.weight, 'kg']);
        const legLoad = legLoadsByPoint.get(pointKey(member.start));
        const supportedLeg = category !== 'rail' && category !== 'brace' && Number.isFinite(legLoad);
        const loads = supportedLeg ? [
          ['該支腳估算垂直荷載', legLoad, 'tf'], ['單支支撐架容許荷載', legCapacity, 'tf'],
          ['支腳荷載比', legLoad / legCapacity * 100, '%']
        ] : [];
        const note = supportedLeg ? '荷載為整支腳的配置估算。'
          : '桿件用於水平連結或斜撐。個別桿力尚未計算。';
        colors[member.code] = categories[category].color;
        members.push({...member, start, end, inspection: {category, arm, facts, loads, note, catalogCode: member.code}});
      }
      function prism(start, end, left, right, top, depth) {
        const ring = offset => [[start, left], [end, left], [end, right], [start, right]]
          .map(([a, b]) => orient([a + radius, b, soffit(a) - top - offset]));
        const lower = ring(depth), upper = ring(0);
        const triangles = [[lower[0], lower[2], lower[1]], [lower[0], lower[3], lower[2]],
          [upper[0], upper[1], upper[2]], [upper[0], upper[2], upper[3]]];
        for (let i = 0; i < 4; i++) {
          const next = (i + 1) % 4;
          triangles.push([lower[i], lower[next], upper[next]], [lower[i], upper[next], upper[i]]);
        }
        return {start: lower[0], end: upper[2], triangles};
      }
      function addLayer(code, category, mesh, facts, loads) {
        colors[code] = categories[category].color;
        members.push({code, ...mesh, inspection: {category, arm, facts, loads,
          note: '利用率取彎曲、剪力與撓度檢核的控制值。'}});
      }
      addLayer('tower-form-panel', 'formwork',
        prism(0, length, -extendedHalfWidth, extendedHalfWidth, 0, board.height),
        [['厚度', board.height * 1000, 'mm'], ['模板總寬', extendedHalfWidth * 2, 'm'],
          ['板跨', screening.boardSpanLength, 'm']],
        [['梁下估算面載重', pressure, 'tf/m²'], ['延伸區面載重', platformPressure, 'tf/m²'],
          ['板跨最大檢核利用率', screening.boardLine / screening.boardCapacity * 100, '%']]);
      for (let i = 0; i <= joistSpans; i++) {
        const distance = i * joistPitch;
        addLayer('tower-wood-joist', 'timber', prism(Math.max(0, distance - timber.width / 2),
          Math.min(length, distance + timber.width / 2), -extendedHalfWidth, extendedHalfWidth, board.height, timber.height),
        [['斷面寬', timber.width * 1000, 'mm'], ['斷面高', timber.height * 1000, 'mm'],
          ['模型全長', extendedHalfWidth * 2, 'm'], ['採用最大跨距', screening.timberSpan, 'm']],
        [['檢核線載重上限', screening.timberLine / 10, 'tf/m'],
          ['最大檢核利用率', joistPitch / screening.timberLimit * 100, '%']]);
      }
      const girderTop = board.height + timber.height;
      for (const [rowIndex, row] of frameAcross.positions.entries()) {
        const center = row - width / 2;
        const top = prism(0, length, center - steel.width / 2, center + steel.width / 2, girderTop, steel.flange);
        const web = prism(0, length, center - steel.web / 2, center + steel.web / 2,
          girderTop + steel.flange, steel.height - 2 * steel.flange);
        const bottom = prism(0, length, center - steel.width / 2, center + steel.width / 2,
          girderTop + steel.height - steel.flange, steel.flange);
        const lineLoad = frameAcross.steelLineLoads[rowIndex];
        const equivalentLoad = lineLoad * screening.steelFactor;
        const spec = [steel.height, steel.width, steel.web, steel.flange].map(value => Math.round(value * 10000) / 10);
        addLayer('tower-steel-girder', 'steel', {...top, triangles: [...top.triangles, ...web.triangles, ...bottom.triangles]},
          [['H 型鋼規格', spec.join(' × '), 'mm'], ['模型全長', Math.hypot(length, soffit(length) - soffit(0)), 'm'],
            ['採用最大斜向跨距', screening.steelSpan, 'm'],
            ['採用最大水平間距', x.nominal, 'm'],
            ['型鋼容許水平跨距', screening.steelCheck.maximum, 'm'],
            ['跨距控制項', screening.steelCheck.criterion, '']],
          [['分攤線載重', lineLoad, 'tf/m'], ['檢核等效線載重', equivalentLoad, 'tf/m'],
            ['該排最大檢核利用率', equivalentLoad * 10 / screening.steelCapacity * 100, '%']]);
      }
    }
    return {...base, members, products: frame.products, colors};
  }

  root.TowerSupport = Object.freeze({plan, addToModel, steelSpanCheck, extensionWidth: platformWidth});
})(typeof window === 'undefined' ? globalThis : window);
