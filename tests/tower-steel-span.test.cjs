const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const context = vm.createContext({});
for (const file of ['tower-foundation.js','tower-support-2026112301.js','tower-calculation-report-2026112301.js']) vm.runInContext(readFileSync(join(__dirname,'..',file),'utf8'),context);
const {TowerSupport:S,TowerFoundation:F,TowerCalculationReport:R}=context;
const steel={...F.steelSection([200,100,5.5,8,8]),e:2040000,fy:2520,fb:1512,fv:1008,height:0.2,width:0.1,web:0.0055,flange:0.008,fillet:0.008,shearArea:11,webSlenderness:(200-16-16)/5.5};
const near=(a,b)=>assert.ok(Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)),`${a} != ${b}`);
test('zero offset agrees with analytical uniform beam span limits',()=>{
  const w=25,k=1.2,c=S.steelSpanCheck(steel,w,1,k,0);
  near(c.limits[0],Math.sqrt(8*steel.fb*steel.Z/(2*w))/(100*k));
  near(c.limits[1],2*steel.fv*steel.shearArea/(2*w)/(100*k));
  near(c.limits[2],Math.cbrt(384*steel.e*steel.I/(5*240*2*w))/(100*k));
});
for (const [criterion, overrides] of [['彎矩',{fb:10}],['剪力',{fv:100}],['撓度',{e:10000}]]) {
  test(`span boundary is governed by ${criterion} and rejects a larger span`,()=>{
    const m={...steel,...overrides}; const c=S.steelSpanCheck(m,20,1,1.1,0.1);
    assert.equal(c.criterion,criterion);
    const at=S.steelSpanCheck(m,20,c.maximum,1.1,0.1);
    const over=S.steelSpanCheck(m,20,c.maximum*1.001,1.1,0.1);
    const ratio=v=>Math.max(v.moment/v.momentCapacity,v.shear/v.shearCapacity,v.deflection/v.deflectionCapacity);
    near(ratio(at),1); assert.ok(ratio(over)>1);
  });
}
test('more load or overhang reduces allowable span; slope is converted to horizontal',()=>{
  const a=S.steelSpanCheck(steel,20,1,1,0.1);
  assert.ok(S.steelSpanCheck(steel,40,1,1,0.1).maximum<a.maximum);
  assert.ok(S.steelSpanCheck(steel,20,1,1,0.3).maximum<a.maximum);
  assert.ok(S.steelSpanCheck(steel,20,1,1.2,0.1).maximum<a.maximum);
  assert.equal(S.steelSpanCheck({...steel,fv:1},20,1,1,0.3).maximum,0);
});
function fixture(legCapacity=8.084, build=()=>({members:[],issues:[],products:[]}), options={}) {
  const shape=F.calculate({...F.example,...options.shape}), wood={e:70000,fb:75,fv:6};
  const board={...F.rectangleSection(1000,21),...wood,height:0.021};board.shearArea=board.A/1.5;
  const timber={...F.rectangleSection(90,150),...wood,height:0.15,width:0.09};timber.shearArea=timber.A/1.5;
  const materials={board,timber,steel}, loads={concrete:2.4,impact:0.2,live:0.2,legCapacity};
  const catalog=[0.6,0.9,1.5,1.8,2.4].flatMap(size=>[{kind:'rail',size},{kind:'brace',size,rise:1.5}]);
  const layout=S.plan(shape,{...materials,...loads,castPedestals:true,...options.loads},catalog,build);
  return {layout,materials,loads,shape,castPedestals:true,testLoad:80.84,safetyFactor:2.5};
}
test('planner chooses the largest feasible candidate and report matches explicit checks',()=>{
  const input=fixture(),l=input.layout;assert.equal(l.message,undefined);
  assert.ok(l.x.nominal<=l.screening.steelCheck.maximum+1e-8);
  const seen=[];
  fixture(8.084,(x)=>{seen.push(Math.max(...x));const error=new Error('test height rejection');error.towerFrameFit=true;throw error;});
  assert.ok(seen.length>0);near(l.x.nominal,Math.max(...seen));
  const rows=R.sections(input).flatMap(g=>Array.from(g.rows));
  assert.ok(rows.some(row=>row.name==='型鋼方向間距選定'));
  assert.ok(rows.some(row=>row.name==='彎矩' && row.formula.includes('Ma')));
  assert.ok(rows.filter(row=>row.result).every(row=>row.result.endsWith('・符合')));
  assert.ok(!JSON.stringify(rows).includes('NaN'));
  const limited=fixture(4).layout;
  if (!limited.message) assert.ok(limited.peakLegLoad<=4+1e-8);
  else assert.ok(limited.message.includes('組合'));
});
test('end platform adds a 90 cm bay and conserves separate beam and platform loads',()=>{
  const {layout:l}=fixture(); assert.equal(l.message,undefined);
  near(l.length,l.beamLength+0.9);
  assert.ok(l.x.gaps.includes(0.9));
  assert.ok(l.x.gaps.every((gap,i)=>i===0 || gap>=l.x.gaps[i-1]));
  assert.ok(l.x.positions.at(-1)>l.beamLength);
  near(l.x.beamTributaries.reduce((a,b)=>a+b,0),l.beamLength);
  near(l.x.platformTributaries.reduce((a,b)=>a+b,0),0.9);
  assert.ok(l.x.positions[0]<=l.x.gaps[0]/2+1e-8);
  assert.ok(l.x.endMargin<=0.45+1e-8);
  const expected=l.beamLength*(l.width*l.pressure+1.8*l.platformPressure)+0.9*(l.width+1.8)*l.platformPressure;
  near([...l.legLoadsByPoint.values()].reduce((a,b)=>a+b,0),expected);
  assert.equal(l.legCount,l.x.positions.length*l.frameAcross.positions.length);
  assert.ok(l.screening.timberChecks.some(c=>c.zone==='梁端平台'));
});
test('all assembled candidate runs sort short bays toward the well and retain their platform extent',()=>{
  let checked=0;
  for (const projection of [3800,4500,5725,6500,7200]) {
    const input=fixture(20,(x)=>{
      assert.ok(x.every((gap,i)=>i===0 || gap>=x[i-1]));
      checked++;
      return {members:[],issues:[],products:[]};
    },{shape:{projection}});
    if (input.layout.message) continue;
    const l=input.layout;
    near(l.x.positions[0]+l.x.gaps.reduce((a,b)=>a+b,0)+l.x.endMargin,l.length);
    assert.ok(l.x.positions.at(-1)>l.beamLength);
    assert.ok(l.x.positions[0]>=0.1-1e-8);
    assert.ok(l.x.endMargin>=0.1-1e-8);
  }
  assert.ok(checked>=3);
});
for (const depths of [[2300,1900],[1900,2300],[2000,2000]]) {
  test(`platform frame and material endpoints follow slope ${depths.join('/')}`,()=>{
    let built;
    const input=fixture(20,(x,y,start,end)=>{built={x,y,start,end};return {members:[],issues:[],products:[]};},
      {shape:{innerDepth:depths[0],outerDepth:depths[1]}});
    const l=input.layout; assert.equal(l.message,undefined);
    const layer=l.board.height+l.timber.height+l.steel.height;
    near(built.end,l.soffit(l.x.positions.at(-1))-layer);
    near(built.end-built.start,(depths[0]-depths[1])/input.shape.projection*(l.x.positions.at(-1)-l.x.positions[0]));
    const model=S.addToModel({members:[],colors:{}},l);
    const panel=model.members.find(m=>m.code==='tower-form-panel' && m.inspection.arm==='＋X');
    const tipVertices=panel.triangles.flat().filter(p=>Math.abs(p[0]-(l.radius+l.length))<1e-8);
    assert.ok(tipVertices.length>0);
    near(Math.max(...tipVertices.map(p=>p[2])),l.soffit(l.length));
  });
}
test('high platform pressure governs the steel envelope and updates reported loads',()=>{
  const input=fixture(100,undefined,{loads:{platformPressure:12}}),l=input.layout;
  assert.equal(l.message,undefined);
  assert.ok(l.frameAcross.steelLineLoads.every((value,i)=>value>=l.frameAcross.platformLineLoads[i]));
  const text=JSON.stringify(R.sections(input));
  assert.ok(text.includes('梁端施工平台'));
  assert.ok(text.includes('梁端平台分攤長'));
  assert.ok(!text.includes('NaN'));
});
test('new HTML uses isolated scripts and original HTML keeps previous behavior',()=>{
  const old=readFileSync(join(__dirname,'../ACT20261123.html'),'utf8');
  const current=readFileSync(join(__dirname,'../ACT2026112301.html'),'utf8');
  assert.ok(old.includes('src="tower-support.js"'));
  assert.ok(!old.includes('tower-support-2026112301.js'));
  assert.ok(current.includes('src="tower-support-2026112301.js"'));
  assert.ok(current.includes('src="tower-calculation-report-2026112301.js"'));
});
