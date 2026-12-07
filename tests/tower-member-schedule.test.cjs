const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const context = vm.createContext({});
vm.runInContext(readFileSync(join(__dirname,'../tower-member-schedule-2026112301.js'),'utf8'),context);
const {summarize,render}=context.TowerMemberSchedule;
const members=[
  {code:'U48601',start:[0,0,2],end:[0,0,2.1]},
  {code:'U48601',start:[1,0,2],end:[1,0,2.3]},
  {code:'H66090',start:[0,0,1],end:[0.9,0,1]},
  {code:'D60915',start:[0,0,1.5],end:[0.9,0,0]}
];
const parts=new Map([
  ['U48601',{kind:'other',weight:5.96}],
  ['H66090',{kind:'rail',size:0.9,weight:3.18}],
  ['D60915',{kind:'brace',size:0.9,rise:1.5,weight:5.98}]
]);
test('schedule conserves member quantities and database weights across four arms',()=>{
  const bill=summarize({frame:{members},parts});
  assert.equal(bill.singleCount,4);
  assert.equal(bill.count,16);
  assert.equal(bill.rows.length,3);
  assert.ok(Math.abs(bill.knownWeight-(2*5.96+3.18+5.98)*4)<1e-10);
  assert.equal(bill.completeWeight,true);
  const jack=bill.rows.find(r=>r.code==='U48601');
  assert.equal(jack.count,8);
  assert.equal(jack.dimensions,'伸出量 100～300 mm');
  const brace=bill.rows.find(r=>r.code==='D60915');
  assert.equal(brace.dimensions,'跨距 900 × 高差 1,500 mm');
  assert.equal(summarize({frame:{members:members.slice(0,1)},parts}).count,4);
});
test('unknown weight is explicitly incomplete and invalid layouts have no stale totals',()=>{
  const bill=summarize({frame:{members:[...members,{code:'custom',start:[0,0,0],end:[0,0,1]}]},parts});
  assert.equal(bill.count,20);
  assert.equal(bill.completeWeight,false);
  assert.equal(bill.rows.find(r=>r.code==='custom').weight,null);
  assert.equal(summarize({message:'無可行配置'}),null);
  assert.equal(summarize(null),null);
});
test('render clears the previous table when the current configuration fails',()=>{
  const node=()=>({children:[],append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;}});
  context.document={createElement:node};
  const container=node();
  render(container,{frame:{members},parts});
  assert.equal(container.children.length,2);
  render(container,{message:'無可行配置'});
  assert.equal(container.children.length,1);
  assert.equal(container.children[0].textContent,'無可行配置');
});
