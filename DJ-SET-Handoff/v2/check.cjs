// node check.cjs — no npm dependencies or network required.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const Engine=require('./src/engine.js');
const read=file=>fs.readFileSync(__dirname+'/src/'+file+'.js','utf8');
const D=vm.runInNewContext(read('measurements')+';D');
let checked=0;
for(const span of [4,8,16]) for(const relative of [0,1]) for(const A of D) for(const B of D){
  if(A===B) continue;
  const result=Engine.candidates(A,B,{span,relative,strict:false});
  assert.equal(result.length,9);
  for(const p of result){
    assert.equal(p.a.bars.length,span);
    assert.equal(p.b.bars.length,span);
    assert.ok(p.a.first>=64 && p.a.last<=128 && p.b.first>=0 && p.b.last<=64);
    assert.ok(Math.abs(p.rel-p.abs-A[0]+B[0])<1e-8);
    assert.ok(Number.isFinite(p.cost)&&p.cost>=result[0].cost);
    assert.equal(p.delta,relative?p.rel:p.abs);
    assert.equal(p.perBar.length,span);
    checked++;
  }
}
assert.deepEqual(Engine.windows(Object.assign([...D[0]],{19:.1}),true,4),[]);
assert.equal(Engine.paths([1,2],3,()=>0).length,0);
assert.equal(Engine.paths([1,2],2,()=>Infinity).length,0);
const best=Engine.paths([0,1,2],3,(a,b)=>a==null?0:Math.abs(a-b),2);
assert.deepEqual(best[0].path,[2,1,0]);
console.log('OK · '+checked+' window comparisons, weak grid, impossible paths and opener');
const stub={Audio:class{},document:{querySelector:()=>({})},page:0};
vm.createContext(stub);
vm.runInContext([read('measurements'),read('engine'),read('builder').split('\nheader();')[0]].join('\n'),stub);
const run=code=>vm.runInContext(code,stub);
for(const bars of [4,8,16]){
  run('span='+bars+';order=solve()');
  const rows=run('audit()');
  assert.equal(new Set(rows.map(r=>r.id)).size,6);
  assert.ok(Math.abs(rows.reduce((s,r)=>s+r.score.total,0)-run('choices[0].c'))<1e-7);
  console.log(bars+' bars · '+rows.map(r=>r.track).join(' → '));
}
assert.equal(run('pin=3;solve()[0]'),3);
assert.equal(run('rules=[{where:0,when:0,what:0,v:1,hard:1}];solve().length'),0);
console.log('OK · route cost, no repeats, pin and hard rule');

