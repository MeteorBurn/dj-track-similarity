// Pure functions. All timestamps in seconds. The prototype contains eight 128 s clips.
const Engine = (() => {
  const avg = xs => xs.reduce((s, x) => s + x, 0) / xs.length;
  const round = x => Math.round(x * 1000) / 1000;
  const weights = [.09, .22, .46];

  // Convert the four retained Sonara time series to a common origin for each cut.
  function cut(row, marks, skip) {
    const first = marks[0], last = marks.at(-1), duration = last - first;
    const times = k => row[k].filter(t => t >= first && t < last).map(t => t - first);
    const curve = row[4].map((v,k) => [k + 1.5 - first, v])
      .filter(([t]) => t >= 0 && t < duration);
    const hits = times(16), beats = times(20);
    const down = marks.slice(0,-1).map(t => t-first);
    const bars = down.map((t,k) => {
      const end = marks[k+1] - first;
      const inside = x => x >= t && x < end;
      const values = curve.filter(([x]) => inside(x)).map(([,v]) => v);
      return {count:hits.filter(inside).length, level:values.length ? avg(values) : null};
    });
    return {first,last,duration,skip,hits,beats,down,bars,curve,avg:curve.length?avg(curve.map(p=>p[1])):null};
  }

  function windows(row,out,n) {
    const marks = row[21].filter(x => x >= row[22] && x <= 128 - row[23]);
    if (row[19] < .7 || marks.length <= n) return [];
    const result=[];
    for(const skip of [0,2,4]) {
      const k = out ? marks.length-1-n-skip : skip;
      if(k<0 || k+n>=marks.length) continue;
      const w=cut(row,marks.slice(k,k+n+1),skip);
      if(w.avg!==null) result.push(w);
    }
    return result;
  }

  // Compare after one constant speed correction, never warping individual beats.
  function compare(A,B,a,b,{relative,strict}) {
    const tempo = Math.abs(A[18]-B[18]);
    const rate = A[18]/B[18];
    const abs=b.avg-a.avg, rel=abs+A[0]-B[0], delta=relative?rel:abs;
    const hits=b.hits.length*rate/b.duration-a.hits.length/a.duration;
    const weak=a.beats.length!==b.beats.length || a.beats.length<4;
    const drift=weak?null:Math.round(1000*Math.max(...a.beats.map((t,k)=>Math.abs(t-b.beats[k]/rate))));
    const limit=strict?1.5:3;
    const perBar=a.bars.map((x,k)=>Math.abs(x.count-b.bars[k].count));
    const parts={
      level:Math.abs(delta)/limit,
      pulse:avg(perBar)/6,
      speed:tempo/4,
      grid:weak?2:Math.min(2,drift/100),
      trim:(a.skip+b.skip)*.05
    };
    const cost=Object.values(parts).reduce((s,x)=>s+x,0);
    const bad=weak||drift>120||Math.abs(delta)>limit||Math.abs(hits)>3||tempo>4||avg(perBar)>6;
    return {a,b,rate,abs,rel,delta,tempo,hits,weak,drift,limit,perBar,parts,cost,bad};
  }

  function candidates(A,B,options) {
    const exits=windows(A,true,options.span), entries=windows(B,false,options.span);
    return exits.flatMap(a=>entries.map(b=>compare(A,B,a,b,options))).sort((p,q)=>p.cost-q.cost);
  }

  // Exact search for the small demo. All terms are nonnegative, so prefix pruning is safe.
  function paths(ids,n,step,opener=-1) {
    let best=Infinity, solutions=[];
    function visit(path,left,total) {
      if(total>best+.8) return;
      if(path.length===n) {
        best=Math.min(best,total);
        solutions.push({path,c:total});
        return;
      }
      for(const i of left) {
        if(!path.length && opener>=0 && i!==opener) continue;
        const score=step(path.at(-1),i,path.length,n);
        if(!Number.isFinite(score)) continue;
        visit([...path,i],left.filter(x=>x!==i),total+score);
      }
    }
    if(n>=2 && ids.length>=n) visit([],ids,0);
    return solutions.filter(x=>x.c<=best+.8).sort((a,b)=>a.c-b.c).slice(0,5);
  }
  return {windows,candidates,paths,weights,round};
})();
if(typeof module!=='undefined')module.exports=Engine;

