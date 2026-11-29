const sections = [
  ['현금성자산','현금성 자산','#48d9b5'],
  ['주식','주식 계정','#58b8ff'],
  ['불가용자산','시트상 불가용 자산','#f5a873'],
  ['부동산','부동산','#b8a2ff'],
];
const valid = Number.isFinite;
const diff = (a,b) => valid(a)&&valid(b) ? a-b : null;
const ratio = (a,b) => valid(a)&&valid(b)&&b>0 ? a/b : null;
const sum = xs => xs.every(valid) ? xs.reduce((a,b)=>a+b,0) : null;
const pc = n => valid(n) ? (n*100).toLocaleString('ko-KR',{maximumFractionDigits:1})+'%' : '—';
const won = n => valid(n) ? Math.round(n).toLocaleString('ko-KR')+'원' : '—';
const sign = n => !valid(n) ? '—' : (n>0?'+':n<0?'−':'')+won(Math.abs(n));
const date = d=>d ? [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('.') : '—';
const tone = n => !valid(n)||n===0 ? 'neutral' : n>0 ? 'pos' : 'neg';
const debt = r => valid(r?.부채합계) ? Math.abs(r.부채합계) : null;
export function analyze(a,b) {
  const get=(r,k)=>r?.[k]??null;
  const delta=k=>diff(get(a,k),get(b,k));
  const total=get(a,'자산합계'), net=get(a,'순자산합계'), cash=get(a,'현금성자산'), goal=get(a,'목표순자산');
  const assets=sections.map(([key,label,color])=>({key,label,color,current:get(a,key),change:delta(key)}));
  const debtChange=diff(debt(b),debt(a));
  const netChange=delta('순자산합계');
  const subtotal=sum([...assets.map(x=>x.change),debtChange]);
  const residual=diff(netChange,subtotal);
  const validMix=assets.every(x=>valid(x.current)&&x.current>=0)&&valid(total)&&total>0;
  const other=validMix ? diff(total,sum(assets.map(x=>x.current))) : null;
  const comparableMix=validMix&&other>=-1;
  const mix=comparableMix ? [...assets,...(other>1?[{key:'other',label:'기타 잔액 차이',color:'#74839a',current:other}]:[])].map(x=>({...x,share:ratio(x.current,total)})) : [];
  return { net, netChange, netRate:ratio(netChange,get(b,'순자산합계')), total, cash,
    cashShare:ratio(cash,total), available:get(a,'가용자산 합'), availableChange:delta('가용자산 합'),
    propertyShare:ratio(get(a,'부동산'),total), property:get(a,'부동산'), debt:debt(a),
    goal, goalRatio:ratio(net,goal), goalGap:diff(net,goal), assets, debtChange, residual, mix,
    full:valid(subtotal)&&valid(netChange) };
}
export function baselines(records) {
  const latest=records.at(-1);
  if(!latest) return [];
  const prev=records.findLast(r=>r.date<latest.date);
  const distinct=[...new Map(records.map(r=>[+r.date,r])).values()];
  const options=prev?[{id:'prev',label:'직전 기록',record:prev}]:[];
  for(const months of [3,12]){
    const d=new Date(latest.date), day=d.getDate();
    d.setDate(1);d.setMonth(d.getMonth()-months);
    d.setDate(Math.min(day,new Date(d.getFullYear(),d.getMonth()+1,0).getDate()));
    const candidate=distinct.findLast(r=>r.date<=d);
    if(candidate) options.push({id:String(months),label:months+'개월 전',record:candidate});
  }
  return options;
}
const css=`
.fi{max-width:1250px;margin:auto;display:grid;gap:16px;color:#f4f7fd}
.fi *{box-sizing:border-box}.fi p{margin:0}.fi h1,.fi h2,.fi h3{margin:0;line-height:1.28}
.fi-hero{border:1px solid #284661;border-radius:18px;padding:clamp(18px,3.5vw,34px);background:radial-gradient(ellipse at top right,#163552,transparent 65%),#101a2a}
.fi-kicker{color:#81ddf0;font-weight:800;font-size:11px;letter-spacing:.11em;margin-bottom:9px!important}
.fi-hero h2{font-size:clamp(24px,4vw,36px);letter-spacing:-.045em}
.fi-muted,.fi small{color:#a6b5cb;line-height:1.55}.fi-hero .fi-muted{margin-top:9px}
.fi-controls{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:18px}
.fi-controls button{cursor:pointer;background:#18263a;color:#c6d5e9;border:1px solid #354b66;border-radius:9px;padding:8px 11px;font:inherit;font-size:13px}
.fi-controls button[aria-pressed=true]{background:#163e50;color:#adf2fa;border-color:#59cadb;font-weight:800}
.fi button:focus-visible,.fi summary:focus-visible{outline:2px solid #81ddf0;outline-offset:3px}
.fi-meta{font-size:12px;color:#afc4da;margin:10px 0 0!important}.fi-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.fi-card,.fi-panel{padding:18px;border:1px solid #253750;border-radius:15px;background:#101928;min-width:0}
.fi-card h3{font-size:13px;color:#b9c9de}.fi-number{font-size:clamp(17px,2.7vw,27px);font-weight:850;letter-spacing:-.045em;margin:6px 0 4px!important;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.fi-sub{font-size:12px;color:#abbcd3;line-height:1.5}.fi-pos{color:#5be4bd}.fi-neg{color:#ff9fa9}.fi-neutral{color:#b8c9e0}
.fi-columns{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:12px;align-items:start}.fi-panel h3{font-size:17px;margin-bottom:6px}
.fi-rows{display:grid;gap:12px;margin-top:16px}.fi-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 12px;align-items:center;font-size:13px}
.fi-row strong{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.fi-track{grid-column:1 / -1;height:6px;background:#1c2b40;border-radius:5px;overflow:hidden}
.fi-track i{height:100%;display:block;border-radius:5px}.fi-diverge{position:relative}.fi-diverge:after{content:'';position:absolute;left:50%;top:0;height:100%;width:1px;background:#627893}.fi-diverge i{position:absolute;top:0}
.fi-foot{border-top:1px solid #283951;margin-top:15px;padding-top:12px;font-size:13px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px}
.fi-stack{display:flex;width:100%;height:11px;border-radius:8px;overflow:hidden;background:#1c2b40;margin-top:16px}
.fi-details summary{cursor:pointer;font-weight:750}.fi-details p{margin-top:8px;font-size:13px;line-height:1.65}
@media(max-width:740px){.fi-columns,.fi-grid{grid-template-columns:1fr}.fi-card,.fi-panel{padding:14px}.fi{gap:12px}}
`;
export function makeInsights(React,J){
  const h=J.jsx, hs=J.jsxs;
  const p=(content,cls)=>h('p',{className:cls,children:content});
  const card=(label,value,desc,cls='')=>hs('section',{className:'fi-card',children:[h('h3',{children:label}),p(value,'fi-number '+cls),p(desc,'fi-sub')]});
  const sub=(text)=>p(text,'fi-sub');
  return function Insights({records}){
    const latest=records.at(-1);
    const options=React.useMemo(()=>baselines(records),[records]);
    const [id,setId]=React.useState('prev');
    const previous=(options.find(o=>o.id===id)??options[0])?.record;
    const m=analyze(latest,previous);
    const rows=[...m.assets,{key:'debt',label:'부채 감소 효과',change:m.debtChange}];
    if(m.full&&Math.abs(m.residual)>1) rows.push({key:'res',label:'미분류·집계 차이',change:m.residual});
    rows.sort((a,b)=>(valid(b.change)?Math.abs(b.change):-1)-(valid(a.change)?Math.abs(a.change):-1));
    const lead=rows.find(x=>x.key!=='res'&&valid(x.change)&&x.change!==0);
    const max=Math.max(1,...rows.filter(x=>valid(x.change)).map(x=>Math.abs(x.change)));
    const caption=!valid(m.netChange)?'비교 가능한 순자산 기록이 부족해요.':m.netChange===0?'비교 기간 동안 기록된 순자산은 같아요.':`순자산이 ${won(Math.abs(m.netChange))} ${m.netChange>0?'늘었어요':'줄었어요'}.`;
    const desc=lead?`가장 크게 움직인 확인 항목: ${lead.label} ${sign(lead.change)}.`:'변동, 유동성, 집중도를 한 화면에서 확인하세요.';
    return hs('section',{className:'fi','aria-label':'자산 인사이트',children:[
      h('style',{children:css}),
      hs('header',{className:'fi-hero',children:[p('FAMILY WEALTH / 자산 인사이트','fi-kicker'),h('h2',{children:caption}),p(desc,'fi-muted'),
        options.length>0&&h('div',{className:'fi-controls',role:'group','aria-label':'비교 기준',children:options.map((o,i)=>h('button',{type:'button','aria-pressed':id===o.id||!options.some(x=>x.id===id)&&i===0,onClick:()=>setId(o.id),children:o.label},o.id))}),
        p(previous?`${date(previous.date)} → ${date(latest.date)} · 시트 기록 기준`:`${date(latest?.date)} · 최신 시트 기록`,'fi-meta')]}),
      hs('div',{className:'fi-grid',children:[
        card('가족 순자산',won(m.net),valid(m.netChange)?`${sign(m.netChange)}${valid(m.netRate)?' ('+(m.netRate>0?'+':'')+pc(m.netRate)+')':''} · 비교 기간`:'비교값 없음','fi-'+tone(m.netChange)),
        card('현금성 자산',won(m.cash),valid(m.cashShare)?'총자산의 '+pc(m.cashShare)+' · 시트 분류 기준':'총자산 비중 계산 불가'),
        card('부동산 집중도',pc(m.propertyShare),valid(m.property)?'총자산 중 부동산 '+won(m.property):'부동산 기록 없음'),
      ]}),
      hs('div',{className:'fi-columns',children:[
        hs('section',{className:'fi-panel',children:[h('h3',{children:'순자산은 왜 바뀌었나'}),sub('자산별 증감과 부채 변화를 나눠 봅니다.'),
          h('div',{className:'fi-rows',children:rows.map(row=>{
            const width=valid(row.change)?50*Math.abs(row.change)/max:0;
            return hs('div',{className:'fi-row',children:[h('span',{children:row.label}),h('strong',{className:'fi-'+tone(row.change),children:sign(row.change)}),h('div',{className:'fi-track fi-diverge','aria-hidden':true,children:h('i',{style:{left:row.change<0?`${50-width}%`:'50%',width:`${width}%`,background:row.change<0?'#ef8192':'#48d9b5'}})})]},row.key);
          })}),
          hs('div',{className:'fi-foot',children:[h('span',{children:'기록된 순자산 증감'}),h('strong',{className:'fi-'+tone(m.netChange),children:sign(m.netChange)})]}),
          !m.full&&p('일부 미기입 값이 있어 순자산 증감과 항목별 합계를 대조할 수 없어요.','fi-sub')]}),
        hs('section',{className:'fi-panel',children:[h('h3',{children:'자산은 어디에 모여 있나'}),sub('부채를 빼기 전 총자산 대비 비중'),
          m.mix.length>0
          ?hs(React.Fragment,{children:[h('div',{className:'fi-stack','aria-hidden':true,children:m.mix.map(x=>h('i',{style:{width:pc(x.share),background:x.color}},x.key))}),
            h('div',{className:'fi-rows',children:[...m.mix].sort((x,y)=>y.share-x.share).map(x=>hs('div',{className:'fi-row',children:[h('span',{style:{color:x.color},children:x.label}),h('strong',{children:pc(x.share)})]},x.key))})]})
          :p('항목이 비어 있거나 합계와 맞지 않아 비중 막대를 표시하지 않았어요.','fi-muted'),
          hs('div',{className:'fi-foot',children:[h('span',{children:'총자산 / 부채'}),h('strong',{children:won(m.total)+' / '+won(m.debt)})]})]}),
      ]}),
      hs('div',{className:'fi-columns',children:[
        card('시트에 적힌 가용자산',won(m.available),valid(m.availableChange)?'비교 기간 '+sign(m.availableChange)+' · 현금성 자산과 다른 지표':'현금성 자산과 다른 지표'),
        card('해당일 순자산 목표 달성률',pc(m.goalRatio),valid(m.goalGap)&&valid(m.goalRatio)?`목표 ${won(m.goal)} · ${m.goalGap<0?won(-m.goalGap)+' 부족':m.goalGap>0?won(m.goalGap)+' 초과':'목표 도달'}`:'유효한 목표 값 없음')
      ]}),
      hs('details',{className:'fi-panel fi-details',children:[h('summary',{children:'계산 기준과 해석 주의'}),p('직전 기록은 다른 날짜의 최신 기록, 3·12개월 비교는 기준일 당일 또는 그 이전 첫 기록을 씁니다. 실제 비교일은 화면에 표시됩니다. 미기입은 0으로 바꾸지 않습니다.','fi-muted'),p('스냅샷 차이에는 납입·인출·평가액 변동과 장부 수정이 섞일 수 있어 투자 수익률로 볼 수 없어요. 현금성·가용자산은 시트 분류이며 실제 인출 가능 금액이나 비상금 자체를 뜻하지 않아요.','fi-muted')]})
    ]});
  };
}
