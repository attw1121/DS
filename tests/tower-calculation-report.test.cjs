const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = vm.createContext({});
for (const file of ['tower-foundation.js','tower-support.js','tower-calculation-report.js']) vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'), context);
const {TowerFoundation: F, TowerSupport: S, TowerCalculationReport: R} = context;
function fixture() {
  const shape = F.calculate(F.example);
  const wood = {e:70000,fb:75,fv:6};
  const board = {...F.rectangleSection(1000,21),...wood,height:0.021}; board.shearArea=board.A/1.5;
  const timber = {...F.rectangleSection(90,150),...wood,height:0.15,width:0.09}; timber.shearArea=timber.A/1.5;
  const steel = {...F.steelSection([200,100,5.5,8,8]),e:2040000,fy:2520,fb:1512,fv:1008,
    height:0.2,width:0.1,web:0.0055,flange:0.008,fillet:0.008,shearArea:11,webSlenderness:(200-16-16)/5.5};
  const materials={board,timber,steel};
  const loads={concrete:2.4,impact:0.2,live:0.2,legCapacity:80.84/2.5/4};
  const catalog=[0.6,0.9,1.5,1.8,2.4].flatMap(size=>[{kind:'rail',size},{kind:'brace',size,rise:1.5}]);
  const layout=S.plan(shape,{...materials,...loads,castPedestals:true},catalog,()=>({members:[],issues:[],products:[]}));
  assert.equal(layout.message, undefined);
  return {layout,materials,shape,loads,castPedestals:true,testLoad:80.84,safetyFactor:2.5};
}
test('report covers actual chosen layout and all material checks without invalid numbers',()=>{
  const input=fixture(); const groups=R.sections(input);
  const serialized=JSON.stringify(groups);
  assert.ok(!serialized.includes('NaN'));
  assert.ok(!serialized.includes('undefined'));
  assert.ok(!serialized.includes('—'));
  const rows=groups.flatMap(g=>Array.from(g.rows));
  const results=rows.filter(r=>r.result);
  assert.equal(results.length, 1+3+3*input.layout.screening.timberChecks.length+3*input.layout.frameAcross.positions.length+input.layout.legCount);
  assert.ok(results.every(r=>r.result.endsWith('・符合')));
  assert.equal(input.layout.screening.timberChecks.length,input.layout.frameAcross.gaps.length+2);
});
test('timber reported component checks reproduce planner control utilization',()=>{
  const {layout:l}=fixture(); const t=l.timber;
  const ratios=l.screening.timberChecks.flatMap(c=>[
    c.moment*l.joistPitch*100000/(t.Z*t.fb),
    c.shear*l.joistPitch*1000/(t.shearArea*t.fv),
    c.deformation*l.joistPitch*1e9/(t.e*t.I)/(c.span*100/240)
  ]);
  assert.ok(Math.abs(Math.max(...ratios)-l.joistPitch/l.screening.timberLimit)<1e-10);
});
test('invalid layout retains section formulas but does not expose previous span results',()=>{
  const input=fixture(); input.layout={message:'目前無可行配置'};
  const groups=R.sections(input); const text=JSON.stringify(groups);
  assert.ok(text.includes('目前無可行配置'));
  assert.ok(text.includes('A = b × h'));
  assert.ok(!text.includes('4. 模板檢核'));
  assert.doesNotThrow(()=>R.sections({layout:{message:'請填寫材料'}}));
});
