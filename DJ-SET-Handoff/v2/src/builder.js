const $ = s => document.querySelector(s),
  main = $('main'),
  names = ['Low Tide', 'Glass Steps', 'Drift Signal', 'Night Fold', 'Arc Light', 'Red Shift', 'Soft Focus', 'Blue Hour'],
  all = names.map((_, i) => i),
  f = (x, n = 1) => x == null ? '—' : x.toFixed(n).replace('.', ','),
  sign = x => (x > 0 ? '+' : '') + f(x),
  time = x => Math.floor(x / 60) + ':' + String(Math.floor(x % 60)).padStart(2, '0'),
  bpm = i => Math.round(D[i][18]),
  mean = a => a.reduce((x, y) => x + y, 0) / a.length,
  icon = i => `<svg class="icon" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[i]}</svg>`,
  btn = (t, act, c = '', title = '', dis = false) => `<button type="button" class="${c}" onclick="${act}" ${dis ? 'disabled' : ''} ${title ? 'title="' + title + '" aria-label="' + title + '"' : ''}>${t}</button>`,
  ib = (i, a, t, d = false) => btn(icon(i), a, 'sq', t, d),
  tabs = (list, k, fun) => '<div class="tabs">' + list.map((v, i) => `<button type="button" aria-pressed="${i === k}" onclick="${fun(i)}">${v}</button>`).join('') + '</div>',
  range = (a, b, v, act) => `<input type="range" min="${a}" max="${b}" value="${v}" onchange="${act}">`,
  title = (i, t, r = '') => `<div class="title"><h2><span class="num">0${i}</span>${t}</h2>${r}</div>`;
let theme = 'dark';
try {
  theme = localStorage.getItem('djset-temp') || theme;
} catch {}
function header() {
  document.documentElement.dataset.theme = theme;
  $('header').innerHTML = `<div class="row logo">${logo} DJ Track Similarity</div><nav class="grow">${['DJ SET', 'Дизайн-система', 'Поля Sonara', 'Модели', 'Внедрение', 'Ручки DSP'].map((v, i) => `<a class="${i === page ? 'on' : ''}" href="${['index', 'system', 'fields', 'models', 'plan', 'dsp'][i]}.html">${v}</a>`).join('')}</nav><span class="chip optional">Локальный прототип</span>${ib(theme === 'dark' ? 'sun' : 'moon', 'toggleTheme()', 'Сменить тему')}`;
}
function toggleTheme() {
  theme = theme === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem('djset-temp', theme);
  } catch {}
  header();
  if (page === 1) docs();
}
let audio = new Audio(),
  playing = 2,
  end = 128,
  next = null;
function play(i, start = 0, until = 128, cb = null) {
  audio.pause();
  next = cb;
  playing = i;
  audio.src = i + '.wav';
  audio.currentTime = start;
  end = until;
  audio.play().catch(e => {
    if (e.name !== 'AbortError') $('#clock').textContent = 'Нет WAV · распакуйте архив';
  });
  dock();
}
function transport() {
  if (!audio.src) play(playing);else if (audio.paused) {
    if (audio.currentTime >= end - .1) play(playing);else audio.play();
  } else audio.pause();
}
function finish() {
  let n = next;
  next = null;
  if (n) n();else audio.pause();
}
audio.onended = finish;
audio.ontimeupdate = () => {
  if (audio.currentTime >= end && end < 128 && !audio.paused) finish();
  if ($('#clock')) {
    $('#clock').textContent = time(audio.currentTime) + ' / 2:08';
    $('#pos').value = audio.currentTime;
    $('#played').setAttribute('width', audio.currentTime * 4);
  }
};
function dock() {
  let a = D[playing],
    path = a[24].map((v, i) => `M${i} ${20 - v / 380}v${v / 190}`).join('');
  $('footer').innerHTML = `${btn(icon(audio.paused ? 'play' : 'pause'), 'transport()', 'primary sq', audio.paused ? 'Слушать' : 'Пауза')}<div><b>${names[playing]}</b><small>Пример · ${bpm(playing)} BPM</small></div><div class="seek"><svg viewBox="0 0 512 40" preserveAspectRatio="none"><defs><clipPath id="fill"><rect id="played" width="${audio.currentTime * 4}" height="40"/></clipPath></defs><path d="${path}" stroke="var(--dim)" stroke-width=".7"/><path d="${path}" stroke="var(--a)" clip-path="url(#fill)"/></svg><input aria-label="Позиция" id="pos" type="range" min="0" max="128" step=".1" value="${audio.currentTime}" oninput="next=null;end=128;if(!audio.src)play(playing,+this.value);else audio.currentTime=+this.value"></div><span id="clock">${time(audio.currentTime)} / 2:08</span><span class="dockmeta">${f(a[0])} LUFS</span><input style="max-width:84px" class="dockmeta" type="range" aria-label="Громкость" value="${audio.volume * 100}" oninput="audio.volume=this.value/100">`;
}
audio.onplay = audio.onpause = dock;
audio.volume = .48;
let pool = [...all],
  order = [0, 1, 2, 3, 4, 5, 6],
  at = 2,
  tab = 0,
  mode = 0,
  state = 0,
  shape = 0,
  span = 8,
  relative = 0,
  strict = 0,
  count = 6,
  adv = false,
  dirty = false,
  timer,
  manual = false,
  done = false;
const states = ['Готовый расчёт', 'Пусто', 'Идёт расчёт', 'Нет данных', 'Слабая сетка', 'Ошибка'],
  pct = (i, k) => all.filter(j => D[j][k] < D[i][k]).length / 7,
  activity = i => D[i][19] < .7 ? pct(i, 15) : rank(perBeat, perBeat[i]),
  target = (j, n) => goal(j, n);
const cache = new Map();
function windowsFor(i, j) {
  const key = [i, j, relative, span, strict].join('/');
  if (!cache.has(key)) cache.set(key, Engine.candidates(D[i], D[j], {
    relative,
    span,
    strict
  }));
  return cache.get(key);
}
function evaluateSlot(prev, i, j, n) {
  let arc = Math.abs(activity(i) - target(j, n)),
    controls = 0;
  for (let k = 1; k <= 3; k++) if (settings[k]) controls += .65 * Math.abs(vals[i][k] - desired(k, settings[k]));
  const lab = ab ? 0 : labCost(i, j, n);
  const cuts = prev == null ? [null] : windowsFor(prev, i);
  const rows = cuts.map(p => {
    const results = rules.map(r => verdict(r, j, n, i, p, prev));
    const blocked = rejects(i).length > 0 || j === 0 && pin >= 0 && pin !== i || !!(p && (tempoRule && (p.weak || p.tempo > 3) || joinRule && Math.abs(p.delta) > p.limit)) || results.some((v, k) => v === false && rules[k].hard);
    const soft = .75 * results.filter(v => v === false).length;
    const transition = Engine.weights[mix] * (p ? p.cost : 0);
    const cost = arc + controls + soft + transition + lab;
    return {
      p,
      arc,
      controls,
      lab,
      soft,
      transition,
      cost,
      blocked
    };
  });
  rows.sort((x, y) => Number(x.blocked) - Number(y.blocked) || x.cost - y.cost);
  return rows;
}
function pair(i, j, slot = order.indexOf(j)) {
  if (slot > 0 && order[slot - 1] === i) return evaluateSlot(i, j, slot, order.length)[0].p;
  return windowsFor(i, j)[0];
}
function solve() {
  const ids = pool.filter(i => !rejects(i).length),
    n = Math.min(count, pool.length);
  const memo = new Map();
  function step(prev, i, j, n) {
    const key = [prev, i, j].join('/');
    if (!memo.has(key)) {
      const row = evaluateSlot(prev, i, j, n)[0];
      memo.set(key, !row || row.blocked ? Infinity : row.cost);
    }
    return memo.get(key);
  }
  choice = 0;
  choices = Engine.paths(ids, n, step, pin);
  return choices.length ? choices[0].path.slice() : [];
}
function audit() {
  return order.map((i, j) => {
    const result = evaluateSlot(order[j - 1], i, j, order.length)[0],
      p = result.p;
    return {
      position: j + 1,
      track: names[i],
      id: i,
      arcGoal: target(j, order.length),
      actual: activity(i),
      score: {
        arc: result.arc,
        controls: result.controls,
        rules: result.soft,
        transition: result.transition,
        lab: result.lab,
        total: result.cost
      },
      transition: p ? {
        from: names[order[j - 1]],
        exit: [p.a.first, p.a.last],
        entry: [p.b.first, p.b.last],
        speedB: p.rate,
        rawLU: p.abs,
        relativeLU: p.rel,
        gridMs: p.drift,
        attackDifference: p.perBar,
        terms: p.parts
      } : null
    };
  });
}
function report() {
  const rows = audit();
  const request = {
    version: 2,
    demo: true,
    pool,
    count,
    spanBars: span,
    pin,
    points: points(),
    settings,
    locks,
    rules,
    mono,
    tempoRule,
    joinRule,
    relative,
    strict,
    mix,
    lab: mode && !ab ? lanes : [],
    variant: choice + 1
  };
  const blob = new Blob([JSON.stringify({
    request,
    rows,
    total: rows.reduce((v, r) => v + r.score.total, 0)
  }, (k, v) => typeof v === 'number' ? Engine.round(v) : v, 2)], {
    type: 'application/json'
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'DJ-SET-v2.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
const knobs = ['Плотность ритма', 'Контраст пиков', 'Окраска', 'Пространство'],
  ends = [['Свободнее', 'Плотнее'], ['Сжато', 'Контрастно'], ['Темнее', 'Светлее'], ['Уже', 'Шире']],
  settings = [0, 0, 0, 0],
  locks = [false, false, false, false];
let mono = false,
  tempoRule = false,
  joinRule = false,
  bright = false,
  impossible = false,
  libraryOpen = false,
  selectedKnob = 0,
  applied = [0, 0, 0, 0];
const rank = (data, v) => data.filter(x => x < v).length / (data.length - 1);
function mel(i) {
  let a = D[i][14],
    hz = a.map((_, k) => {
      let m = (15 + Math.log(11025 / 1000) * 27 / Math.log(6.4)) * (k + 1) / 129;
      return m <= 15 ? m * 200 / 3 : 1000 * 6.4 ** ((m - 15) / 27);
    });
  return [[0, 150], [150, 4000], [4000, 12000]].map(([a0, a1]) => mean(a.filter((_, j) => hz[j] >= a0 && hz[j] < a1)) - mean(a));
}
const contrasts = all.map(i => mel(i)[2] - mel(i)[0]);
const perBeat = D.map(a => 60 * a[15] / a[18]),
  bass = all.map(i => mel(i)[0] - mel(i)[1]);
const vals = all.map(i => [activity(i), (pct(i, 5) + pct(i, 6)) / 2, (pct(i, 12) + rank(contrasts, contrasts[i])) / 2, pct(i, 8), pct(i, 17), pct(i, 7), rank(bass, bass[i]), pct(i, 13)]);
function desired(k, v) {
  return .5 + v * .2;
}
function rejects(i) {
  let r = knobs.filter((_, k) => locks[k] && settings[k] && Math.sign(settings[k]) * (vals[i][k] - .5) < .15 * Math.abs(settings[k]));
  if (mono && D[i][9] > .01) r.push('Низ не по центру');
  return r;
}
function knobText(k, v) {
  return !v ? 'Свободно' : (Math.abs(v) === 2 ? 'Сильно · ' : '') + ends[k][+(v > 0)];
}
function ruleSummary() {
  return settings.map((v, k) => v ? knobs[k] + ' · ' + knobText(k, v) + (locks[k] ? ' (обязательно)' : '') : '').filter(Boolean).concat([mono ? 'Низ в центре' : '', tempoRule ? 'Шаг ≤ 3 BPM' : '', joinRule ? 'Без скачков' : ''].filter(Boolean)).join(' / ') || 'Только план ритма и плавность стыков';
}
function updateKnob(k, v) {
  if (k === 0 && custom) {
    custom = custom.map(x => Math.min(1, Math.max(0, x + .17 * (v - settings[0]))));
  }
  selectedKnob = k;
  settings[k] = +v;
  if (!settings[k]) locks[k] = false;
  change();
}
function dial(k) {
  let v = settings[k],
    a = v * 60;
  return `<div class="dial"><div class="row spread"><b>${knobs[k]}</b>${btn(locks[k] ? 'Правило' : 'Мягко', 'locks[' + k + ']=!locks[' + k + '];selectedKnob=' + k + ';change()', 'join ' + (locks[k] ? 'on' : ''), 'Обязательное условие', !v)}</div><div class="row"><svg width="50" height="50" viewBox="0 0 50 50" style="flex:none" aria-hidden="true"><path d="M10 39A20 20 0 1 1 40 39" stroke="var(--border)" fill="none" stroke-width="4" stroke-linecap="round"/><circle cx="25" cy="25" r="15" fill="var(--soft)" stroke="var(--border)"/><path d="M25 23V9" transform="rotate(${a} 25 25)" stroke="var(--a)" stroke-width="3" stroke-linecap="round"/><circle cx="25" cy="25" r="3" fill="var(--a)"/></svg><div class="grow"><div class="row spread"><small>${ends[k][0]}</small><small>${ends[k][1]}</small></div><input type="range" min="-2" max="2" value="${v}" aria-label="${knobs[k]}" oninput="this.closest('.dial').querySelector('path[transform]').setAttribute('transform','rotate('+this.value*60+' 25 25)');this.nextElementSibling.textContent=knobText(${k},+this.value)" onchange="updateKnob(${k},this.value)"><small class="cyan">${knobText(k, v)}</small></div></div></div>`;
}
function left() {
  let ok = pool.filter(i => !rejects(i).length).length,
    n = Math.min(pool.length, count);
  return `<section id="controls">${title(1, 'Подбор', btn(icon('list-music') + ' Треки · ' + pool.length, 'library()'))}<div class="pad stack"><div class="row spread"><b>Длина сета</b><div class="row">${btn('−', 'count=Math.max(2,Math.min(pool.length,count)-1);change()', 'sq', 'Меньше', n <= 2)}<b>${n}</b>${btn('+', 'count=Math.min(count,pool.length)+1;change()', 'sq', 'Больше', count >= pool.length)}</div></div><div class="row spread"><label>Старт</label><select aria-label="Первый трек" onchange="pin=+this.value;change()"><option value="-1">Автоматически</option>${pool.map(i => `<option value="${i}" ${pin === i ? "selected" : ""}>${names[i]}</option>`).join("")}</select></div>${ruleList()}<div hidden>${tabs(['Волна', 'Подъём', 'Ровно'], shape, i => 'shape=' + i + ';change()')}</div>${[0, 1, 2].map(dial).join('')}<details ${adv ? 'open' : ''} ontoggle="adv=this.open"><summary>Правила и переходы</summary><div class="stack" style="margin-top:8px">${dial(3)}${[['mono', 'Низ по центру · до 1% сбоку', mono], ['tempoRule', 'Шаг не больше 3 BPM', tempoRule], ['joinRule', 'Без скачков громкости', joinRule]].map(([k, v, on]) => `<label class="row"><input type="checkbox" ${on ? 'checked' : ''} onchange="${k}=this.checked;change()">${v}</label>`).join('')}<label>Приоритет сводимости</label>${tabs(['Ниже', 'Обычно', 'Выше'], mix, k => 'mix=' + k + ';change()')}<label>Длина сведения</label>${tabs(['4 такта', '8 тактов', '16 тактов'], [4, 8, 16].indexOf(span), i => 'span=' + [4, 8, 16][i] + ';change()')}<label>Допуск громкости</label>${tabs(['3 LU', '1,5 LU'], strict, i => 'strict=' + i + ';change()')}</div></details><a class="small" href="dsp.html">Как ручки связаны со звуком →</a></div><div class="line stack action"><div class="row spread"><b class="${ok < n ? 'warn' : 'cyan'}">Доступно ${ok} из ${pool.length}</b>${btn('Сбросить', 'clearRules()', 'join')}</div>${btn(state === 2 ? 'Считаем…' : order.length ? 'Пересобрать сет' : 'Собрать сет', 'build()', 'primary', '', pool.length < 2 || state === 2)}<small>${pool.length < 2 ? 'Выберите минимум два трека.' : ok < n ? 'Сократите сет или смягчите правила.' : dirty ? 'План изменён. Пересоберите для сравнения.' : 'Пороги и веса предварительные.'}</small></div></section>`;
}
function clearRules() {
  rules = [];
  pin = -1;
  custom = null;
  settings.fill(0);
  locks.fill(false);
  mono = tempoRule = joinRule = false;
  span = 8;
  shape = strict = relative = 0;
  impossible = false;
  change();
}
function library() {
  let dialog = document.createElement('dialog');
  document.body.append(dialog);
  dialog.setAttribute('aria-label', 'Выбор треков');
  let chosen = [...pool];
  function show() {
    dialog.innerHTML = title(1, 'Выберите треки', ib('x', 'this.closest(\'dialog\').close()', 'Закрыть')) + `<div class="pad stack"><small>Синтетические примеры · измерены Sonara · 2:08 каждый</small>${all.map(i => `<div class="row"><label class="row grow"><input class="choose" type="checkbox" value="${i}" ${chosen.includes(i) ? 'checked' : ''}><div><b>${names[i]}</b><small class="warn">${rejects(i).join(' · ')}</small></div></label><span>${bpm(i)} BPM</span>${ib('play', 'play(' + i + ')', 'Слушать ' + names[i])}</div>`).join('')}<div class="row spread"><button type="button" id="every">Все / снять</button><button type="button" id="apply" class="primary">Применить</button></div></div>`;
    dialog.querySelectorAll('.choose').forEach(el => el.onchange = () => chosen = all.filter(i => dialog.querySelectorAll('.choose')[i].checked));
    $('#every').onclick = () => {
      chosen = chosen.length === 8 ? [] : [...all];
      show();
    };
    $('#apply').onclick = () => {
      pool = chosen;
      if (!pool.includes(pin)) pin = -1;
      dialog.close();
      if (!pool.length) reset(1);else change();
    };
  }
  dialog.onclose = () => dialog.remove();
  show();
  dialog.showModal();
}
function reasons(i) {
  return `<div class="box stack"><b>Как трек отвечает настройкам</b>${ruleExplain()}${knobs.map((s, k) => `<div class="row spread"><span>${s}</span><span>${f(vals[i][k] * 100, 0)} / 100</span><small>${settings[k] ? knobText(k, settings[k]) : 'Без цели'}</small></div>`).join('')}<small>${rejects(i).length ? 'Не проходит · ' + rejects(i).join(', ') : 'Проходит условия трека. Стыки проверяются отдельно.'}</small></div>`;
}
function reset(k) {
  if (k === 1) {
    ab = false;
    lanes = [];
    mode = 0;
    strict = relative = 0;
    mix = 1;
    span = 8;
    custom = null;
    pin = -1;
    rules = [];
    settings.fill(0);
    locks.fill(false);
    shape = 0;
    mono = tempoRule = joinRule = false;
    editArc = false;
    dirty = false;
  }
  impossible = false;
  clearTimeout(timer);
  state = k;
  done = false;
  if (k === 1) {
    pool = [];
    order = [];
  } else if (!order.length) {
    pool = [...all];
    order = all.slice(0, 6);
    at = 2;
    dirty = true;
  }
  if (k === 2) timer = setTimeout(() => reset(0), 2600);
  draw();
}
function build() {
  state = 2;
  clearTimeout(timer);
  draw();
  timer = setTimeout(() => {
    ab = false;
    if (mode) {
      mode = 0;
      baseline = solve();
      mode = 1;
    }
    let result = solve();
    if (!result.length) {
      impossible = true;
      state = 5;
      draw();
      return;
    }
    impossible = false;
    order = result;
    at = Math.min(Math.max(1, at), order.length - 1);
    editArc = manual = dirty = done = false;
    state = tab = 0;
    draw();
  }, 550);
}
function change() {
  if (state === 2) {
    clearTimeout(timer);
    state = order.length ? 0 : 1;
  }
  if (impossible) {
    impossible = false;
    state = order.length ? 0 : 1;
  }
  dirty = true;
  done = false;
  draw();
}
function pick(i) {
  pool = pool.includes(i) ? pool.filter(x => x !== i) : [...pool, i];
  if (!pool.length) reset(1);else change();
}
function focusRow(j, t) {
  at = j;
  tab = t;
  draw();
  if (innerWidth <= 1050) $('#inspect').scrollIntoView({
    behavior: 'smooth'
  });
}
function move(d) {
  if (tempoRule || joinRule || pin >= 0 || rules.some(r => r.hard)) return;
  let j = at + d;
  if (j < 0 || j >= order.length) return;
  [order[at], order[j]] = [order[j], order[at]];
  at = j;
  manual = true;
  done = false;
  draw();
}
function save() {
  let a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['#EXTM3U\n' + order.map(i => '#EXTINF:128,' + names[i] + '\n' + i + '.wav').join('\n')], {
    type: 'audio/x-mpegurl'
  }));
  a.download = 'DJTS-example.m3u8';
  a.click();
  done = true;
  draw();
}
function plot() {
  let n = order.length,
    x = j => 24 + j * 372 / (n - 1),
    y = v => 115 - 94 * v,
    pts = order.map((i, j) => x(j) + ',' + y(activity(i))).join(' ');
  return `<svg class="plot" viewBox="0 0 420 146"><defs><linearGradient id="grad" x2="0" y2="1"><stop stop-color="var(--a)" stop-opacity=".24"/><stop offset="1" stop-color="var(--a)" stop-opacity="0"/></linearGradient></defs>${[21, 68, 115].map(v => `<path d="M12 ${v}H410" stroke="var(--border)"/>`).join('')}<polygon points="24,120 ${pts} 396,120" fill="url(#grad)"/><polyline id="arcLine" points="${coordinates()}" fill="none" stroke-dasharray="5 5" stroke="var(--b)" stroke-width="1.6"/><polyline points="${pts}" fill="none" stroke="var(--a)" stroke-width="2.4"/>${order.map((i, j) => `<g onclick="focusRow(${j},1)">${j === at ? `<rect x="${x(j) - 15}" y="4" width="30" height="137" rx="5" fill="var(--a)" opacity=".1"/>` : ''}<circle cx="${x(j)}" cy="${y(activity(i))}" r="${at === j ? 6 : 4}" fill="${j === at ? 'var(--a)' : 'var(--base)'}" stroke="var(--a)" stroke-width="2"/><text x="${x(j)}" y="134" text-anchor="middle">0${j + 1}</text><title>${names[i]} · ${f(activity(i) * 100, 0)}/100</title></g>`).join('')}${editArc ? handles() : ""}</svg>`;
}
function center() {
  return `<section id="middle">${title(2, 'Развитие сета', '<span class="chip">' + order.length + ' треков · ' + time(order.length * 128) + '</span>')}<div class="pad">${arcUI()}</div>${mode ? labUI() : ''}${order.map((i, j) => {
    let p = j ? pair(order[j - 1], i) : null;
    return `<div class="track ${at === j ? 'selected' : ''}"><small>0${j + 1}</small>${ib('play', 'play(' + i + ')', 'Слушать ' + names[i])}<button type="button" class="info grow" onclick="focusRow(${j},1)"><b>${names[i]}</b><small>${bpm(i)} BPM · ${f(D[i][15])} атак/с</small></button><div class="right"><b>${f(D[i][0])}</b><small>LUFS</small></div>${p ? btn((p.bad ? '△ ' : '↗ ') + sign(p.delta) + ' LU', 'focusRow(' + j + ',0)', 'join ' + (p.bad ? 'warn' : 'cyan'), 'Разобрать стык ' + j + ' → ' + (j + 1)) : '<span class="chip">Старт</span>'}</div>`;
  }).join('')}<div class="line row spread wrap"><small>${done ? 'Файл скачан · рядом с WAV' : manual ? 'Ручной порядок' : dirty ? 'Предыдущий порядок' : 'Вариант ' + (choice + 1) + ' / ' + choices.length}</small>${btn('Другой вариант', 'alternate()', '', 'Близкий по качеству путь', dirty || choices.length < 2)}${btn('JSON', 'report()', '', 'Сохранить задание и расчёты', dirty)}${btn(icon('download') + ' Плейлист', 'save()', '', 'Скачать M3U8', dirty)}</div></section>`;
}
function barPlot(p) {
  const a = p.a,
    b = p.b,
    A = order[at - 1],
    B = order[at],
    curves = [a, b].map((w, k) => w.curve.map(([t, v]) => [t / w.duration, v - (relative ? D[k ? B : A][0] : 0)]));
  const levels = curves.flat().map(t => t[1]),
    lo = Math.floor(Math.min(...levels)) - 1,
    hi = Math.ceil(Math.max(...levels)) + 1;
  const y = v => 98 - 77 * (v - lo) / (hi - lo),
    x = t => 36 + 354 * t;
  return `<svg class="plot" viewBox="0 0 400 234" aria-label="Громкость, атаки и сетка по тактам">
  <text x="3" y="12">${relative ? 'LU' : 'LUFS'}</text>
  ${Array.from({
    length: span
  }, (_, k) => `<rect x="${x(k / span)}" y="18" width="${354 / span}" height="196" fill="var(--dim)" opacity="${k % 2 ? .025 : .08}"/><text x="${x((k + .5) / span)}" y="231" text-anchor="middle">${k + 1}</text>`).join('')}
  ${[hi, (hi + lo) / 2, lo].map(v => `<text x="0" y="${y(v) + 4}">${f(v, v % 1 ? 1 : 0)}</text><path d="M36 ${y(v)}H390" stroke="var(--border)"/>`).join('')}
  ${[a, b].map((w, k) => {
    const c = k ? 'var(--b)' : 'var(--a)',
      h = 119 + 52 * k,
      X = t => x(t / w.duration);
    return `<polyline points="${curves[k].map(([t, v]) => x(t) + ',' + y(v)).join(' ')}" stroke="${c}" stroke-width="2.1" fill="none"/>
    ${curves[k].map(([t, v]) => `<circle cx="${x(t)}" cy="${y(v)}" r="2.3" fill="${c}"><title>${time(w.first + t * w.duration)} · ${f(v)}</title></circle>`).join('')}
    <text x="9" y="${h + 16}">${k ? 'B' : 'A'}</text>
    ${w.hits.map(t => `<path d="M${X(t)} ${h}v13" stroke="${c}" stroke-width="1.2"/>`).join('')}
    ${state === 4 ? '' : w.beats.map(t => `<path d="M${X(t)} ${h + 16}v6" stroke="var(--dim)"/>`).join('') + w.down.map(t => `<path d="M${X(t)} ${h + 15}v9" stroke="${c}" stroke-width="3"/>`).join('')}
    ${w.bars.map((q, l) => `<text x="${x((l + .5) / span)}" y="${h + 37}" text-anchor="middle" style="fill:${c}">${q.count}</text>`).join('')}`;
  }).join('')}</svg>`;
}
function windowCard(p) {
  return `<div class="grid2">${[p.a, p.b].map((w, k) => `<button type="button" class="cut ${k ? 'orange' : 'cyan'}" onclick="play(${order[at - 1 + k]},${w.first},${w.last})">${icon('play')} ${k ? 'B' : 'A'} · ${names[order[at - 1 + k]]}<small>${time(w.first)} — ${time(w.last)} · ${f(w.avg)} LUFS</small></button>`).join('')}</div>`;
}
function seam(i) {
  if (!at) return '<p>Первый трек открывает сет. Выберите величину перепада в следующей строке.</p>';
  const j = order[at - 1],
    rows = evaluateSlot(j, i, at, order.length),
    p = rows[0].p;
  if (state === 3 || state === 4) return `<div class="notice warn">${state === 3 ? 'Не хватает кривой B' : 'Слабая сетка'} · пример<p>${state === 3 ? 'Не оцениваем перепад.' : 'Не привязываем стык к тактам и не оцениваем дрейф.'} Прослушайте края вручную. Сценарий не меняет результаты анализа.</p></div>${btn('▷ Последние 8 с A', 'play(' + j + ',120,128)')}${btn('▷ Первые 8 с B', 'play(' + i + ',0,8)')}`;
  const why = [Math.abs(p.delta) > p.limit ? 'Скачок больше ' + f(p.limit) + ' LU' : '', p.tempo > 4 ? 'Разница темпа больше 4 BPM' : '', p.weak ? 'Сетки разной длины' : p.drift > 120 ? 'Доли расходятся более чем на 120 мс' : '', Math.abs(p.hits) > 3 || p.parts.pulse > 1 ? 'Сильно меняются атаки' : ''].filter(Boolean);
  return `<div class="row spread wrap"><b>Длина сведения</b>${tabs(['4 такта', '8 тактов', '16 тактов'], [4, 8, 16].indexOf(span), k => 'span=' + [4, 8, 16][k] + ';change()')}</div>
  ${windowCard(p)}
  ${tabs(['Исходный уровень', 'Относительно трека'], relative, k => 'relative=' + k + ';change()')}
  ${barPlot(p)}
  <small>Кривые громкости и атаки. Под каждой сеткой — число атак за такт. Внизу — номер такта. Окна растянуты до одной ширины.</small>
  <div class="grid2">${[['Исходный Δ', p.abs], ['Относительный Δ', p.rel]].map(([s, v], k) => `<div class="box"><small>${s}</small><span class="metric ${k === relative ? 'cyan' : ''}">${sign(v)} LU</span></div>`).join('')}</div>
  <div class="notice ${p.bad || rows[0].blocked ? 'warn' : 'good'}">${icon(p.bad || rows[0].blocked ? 'triangle-alert' : 'circle-check')} <b>${rows[0].blocked ? 'Конфликт условий' : p.bad ? 'Проверьте вручную' : 'Подходит для пробы'}</b>
  <p>${why.length ? why.join('. ') + '. ' : 'В пределах допусков. '}Скорость B ${sign((p.rate - 1) * 100)}%. Остаточное расхождение ${p.drift == null ? 'неизвестно' : p.drift + ' мс'}. Изменение ритма ${sign(p.hits)} атак/с.</p></div>
  ${btn(icon('headphones') + ' Слушать A → B подряд', 'play(' + j + ',' + p.a.first + ',' + p.a.last + ',()=>play(' + i + ',' + p.b.first + ',' + p.b.last + '))')}
  ${btn('Разобрать расчёт · ' + rows.length + ' окон', 'detailsView()', 'on')}
  <small>Оригинальная скорость и громкость. Без наложения. Пороги предварительные.</small>`;
}
function detailsView() {
  const i = order[at],
    j = order[at - 1],
    rows = evaluateSlot(j, i, at, order.length),
    r = rows[0],
    p = r.p;
  const d = document.createElement('dialog');
  d.className = 'analysis';
  d.setAttribute('aria-label', 'Разбор расчёта');
  document.body.append(d);
  d.innerHTML = title(3, names[j] + ' → ' + names[i], ib('x', 'this.closest(\'dialog\').close()', 'Закрыть')) + `<div class="pad stack">
  <p>Сначала исключаем нарушения правил. Из оставшихся окон выбираем самое дешёвое для текущей позиции. Меньше — лучше. Это не процент сходства.</p>
  <div class="breakdown">${Object.entries(p.parts).map(([k, v], idx) => `<div class="box"><small>${['Уровень', 'Атаки', 'Темп', 'Сетка', 'Отступ'][idx]}</small><b class="metric">${f(v, 3)}</b></div>`).join('')}</div>
  <div class="notice cyan">Стык ${f(p.cost, 3)} × ${f(Engine.weights[mix], 2)} = ${f(r.transition, 3)}<p>Арка ${f(r.arc, 3)} + ручки ${f(r.controls, 3)} + правила ${f(r.soft, 3)} + стык ${f(r.transition, 3)} + пример ML ${f(r.lab, 3)} = ${f(r.cost, 3)} за позицию.</p></div>
  ${table(['Окно A → B', 'Δ LU', 'Атаки/с Δ', 'Сетка', 'Стык', 'Позиция'], rows.map(({
    p: q,
    cost,
    blocked
  }, k) => [(k ? '' : '✓ ') + time(q.a.first) + ' → ' + time(q.b.first), sign(q.delta), sign(q.hits), q.drift == null ? '—' : q.drift + ' мс', f(q.cost, 3), blocked ? 'Отсев' : f(cost, 3)]))}
  <h3>Ритм внутри выбранного окна</h3>
  ${table(['Такт', 'A · атак', 'B · атак', 'A · LUFS', 'B · LUFS'], p.a.bars.map((x, k) => [k + 1, x.count, p.b.bars[k].count, f(x.level), f(p.b.bars[k].level)]))}
  <small>LUFS — среднее показаний трёхсекундных окон, центры которых попали в такт. Время в таблице показано до целой секунды. JSON сохраняет миллисекунды.</small>
  <a href="plan.html">Как устроен поиск →</a></div>`;
  d.onclose = () => d.remove();
  d.showModal();
}
function draw() {
  let ms = $("#middle")?.scrollTop || 0;
  let sc = $('#controls')?.scrollTop || 0;
  let m = state === 1 || state === 2 || state === 5,
    i = order[at],
    notice = mode ? '<div class="box"><b>Пример · с моделями</b><p>SheetSage2 · выход с 1:52, вокальных нот не найдено. MuQ · близкая фактура. Оценки Rhythm Lab доступны на графике.</p><a href="models.html">Как это повлияет на выбор →</a><small>Оценки Rhythm Lab вымышлены. Остальные модели показаны для пояснения.</small></div>' : '';
  main.innerHTML = `<div class="top row wrap"><div class="grow row"><h1>DJ SET <span class="chip cyan">02</span></h1>${btn('Удиви меня', 'surprise()', 'on')}${btn('Задание', 'requestView()')}<span class="chip">Примеры · 8 × 2:08</span></div>${tabs(['Только Sonara', 'Модели · пример'], mode, k => 'switchMode(' + k + ')')}<select aria-label="Сценарий" onchange="reset(+this.value)">${states.map((s, k) => `<option value="${k}" ${state === k ? 'selected' : ''}>Сценарий · ${s}</option>`).join('')}</select>${btn('Начать заново', 'reset(1)')}</div><div class="board">${left()}${m ? `<section class="empty stack" style="grid-column:2/-1"> <span class="${state === 2 ? 'busy' : ''}">${icon(state === 1 ? 'list-music' : state === 2 ? 'loader-circle' : 'triangle-alert')}</span><h2>${state === 1 ? 'С чего начнём?' : state === 2 ? 'Сравниваем соседние треки…' : 'Не удалось собрать сет'}</h2><p>${state === 1 ? 'Выберите способ старта или настройте подбор слева.' : state === 2 ? 'Проверяем до девяти окон каждой пары.' : impossible ? 'Нет пути для заданной длины. Уменьшите число треков или ослабьте условие.' : 'Пример сбоя чтения. Выбранные треки сохранены.'}</p>${state === 1 ? startsUI() : state === 5 ? impossible ? btn('Снять ограничения', 'clearRules()') : btn('Повторить', 'build()') : btn('Отменить', 'reset(0)')}</section>` : center() + `<section id="inspect">${title(3, tab ? 'Карточка трека' : 'Стык ' + (at ? String(at).padStart(2, '0') + ' → ' + String(at + 1).padStart(2, '0') : '· старт'), tabs(['Стык', 'Трек'], tab, k => 'tab=' + k + ';draw()'))}<div class="pad stack">${tab ? card(i) : seam(i)}${notice}</div></section>`}</div>`;
  $("#controls").scrollTop = sc;
  if ($("#middle")) $("#middle").scrollTop = ms;
}
const groups = ['Громкость', 'Динамика', 'Стерео', 'Тембр', 'Атаки и ударные', 'Темп и сетка', 'Границы звука'],
  starts = [0, 5, 8, 12, 15, 18, 22, 24],
  fields = [['Уровень всего трека', 'Как громко в среднем звучит запись', 'LUFS · выше громче', 'База относительного стыка · выбор, переход', 'Только исходная кривая'], ['Самые громкие 3 секунды', 'Насколько выступает громкий участок', 'дБ · максимум', 'Подсказка о запасе · выбор', 'Убрать отметку максимума'], ['Мгновенный максимум', 'Короткий всплеск может перекричать соседний трек', 'LUFS · максимум', 'Предупреждение · выбор', 'Не оценивать всплеск'], ['Истинный пик', 'Межсемпловый пик, возможна перегрузка', 'dBTP · отметка 0', 'Предупреждение · запас уровня, без отсева', 'Запас неизвестен'], ['Ход громкости', 'Конец затихает или держит напор?', 'LUFS · окно 3 с, шаг 1 с', 'Окно и способ сравнения · переход', 'Без кривой нет вывода об уровне стыка'], ['Общий пик / среднее', 'Меньше — звук обычно плотнее, меньше запас для удара', 'дБ · меньше плотнее', 'Контраст · выбор, Rhythm Lab', 'Оставить покадровый с пометкой'], ['Пик / среднее по кадрам', 'Средний контраст коротких ударов с фоном', 'дБ · меньше плотнее', 'Контраст · выбор, Rhythm Lab', 'Оставить общий показатель отдельно'], ['Разброс громкости', 'Насколько расходятся тихие и громкие фрагменты', 'LU · от 0', 'Условие · развитие', 'Не предсказывать контраст'], ['Ширина', 'Сколько звука расположено по сторонам', 'Доля 0–1 · 0 моно', 'Сравнение треков · выбор', 'Ширина неизвестна'], ['Ширина низа', 'Держится ли бас в центре ниже 150 Гц', 'Доля 0–1', 'Предупреждение для моно · выбор', 'Предложить моно-прослушивание'], ['Средняя корреляция', 'Согласованность каналов в целом', '−1…+1', 'Диагностика · выбор, без второго веса', 'Оставить ширину'], ['Корреляция p05', 'У 5% окон согласованность ещё ниже. Возможен провал в моно', '−1…+1 · риск ниже 0', 'Предупреждение · выбор', 'Не подтверждать моносовместимость'], ['Яркость', 'Куда смещён центр спектра', 'Гц · выше ярче', 'Сравнение · развитие, Rhythm Lab', 'Скрыть яркость'], ['Шумность', 'От выраженного тона к шумовой фактуре', '0…1 · выше шумнее', 'Контекст · выбор, Rhythm Lab', 'Не описывать шумность'], ['Баланс полос', 'Что выступает относительно общего фона', '128 × дБ · после центрирования', 'Скрытый расчёт · выбор и развитие', 'Если длина не 128, убрать баланс'], ['Частота атак', 'Насколько часто появляются новые звуки', 'атак/с · от 0', 'План плотности · развитие, Rhythm Lab', 'Отключить оценку плотности'], ['Метки атак', 'Где именно звук получает новый толчок', 'кадр → с', 'Разница атак в секунду · переход', 'Без меток не подставлять среднее трека'], ['Доля ударных', 'Сколько энергии приходится на ударную составляющую', '0…1', 'Отдельное условие · развитие, Rhythm Lab', 'Скрыть правило ударных'], ['Темп', 'Скорость основного пульса', 'BPM · больше 0', 'Шаг темпа · выбор и переход', 'Убрать шаг темпа из сравнения'], ['Уверенность темпа', 'Насколько надёжен найденный пульс', '0…1 · порог 0,70 предварительный', 'Предупреждение · переход', 'Как при слабой сетке'], ['Доли', 'Где пульс совпадает или расходится', 'кадр → с', 'Метки сетки · переход', 'Оставить атаки, совмещать вручную'], ['Сильные доли', 'Где начинаются такты', 'кадр → с', 'Акценты сетки · переход', 'Показать только доли без нумерации тактов'], ['Тишина до входа', 'Как долго ждать начала звука', 'секунды ≥ 0', 'Служебное · начало окна B', 'Взять начало файла и пометить границу'], ['Тишина после выхода', 'Какой хвост исключить из сравнения', 'секунды ≥ 0', 'Служебное · конец окна A', 'Взять конец файла и пометить границу']];
const table = (heads, rows, c = '') => `<div class="scroll"><table class="${c}"><thead><tr>${heads.map(h => '<th>' + h + '</th>').join('')}</tr></thead><tbody>${rows.map(r => '<tr>' + r.map(t => '<td>' + t + '</td>').join('') + '</tr>').join('')}</tbody></table></div>`,
  article = (title, content, id = '') => `<article class="anchor stack" id="${id}"><h2>${title}</h2>${content}</article>`,
  intro = (t, s) => `<h1>${t}</h1><p class="intro">${s}</p>`;
function samples(k) {
  let ids = all.slice().sort((a, b) => D[a][k] - D[b][k]);
  return `<div class="row spread wrap"><b>Сравнить · ${fields[k][0]}</b><small>Примеры · 2:08 · ${fields[k][2]}</small></div><div class="samples">${[ids[0], ids[3], ids[7]].map((i, j) => btn(`<small>${['Низкое', 'Середина', 'Высокое'][j]}</small><div class="row spread">${icon('play')} ${names[i]} <span class="cyan">${f(D[i][k], k === 13 ? 4 : k === 8 ? 3 : 2)}</span></div>`, 'play(' + i + ')')).join('')}</div>`;
}
function fieldPage() {
  return intro('Что слышно в числах', '24 поля · 6 групп и две служебные границы. Все значения ниже измерены на синтетических WAV. В облаке нет database/database.sqlite. Записей из вашей библиотеки здесь нет.') + `<div class="row wrap">${[...groups, 'Сочетания'].map((s, i) => `<a class="link" href="#g${i}">${s}</a>`).join('')}</div>` + article('Как читать примеры', '<p>В каждой группе три записи по одному показателю. Середина — четвёртое значение из восьми. На громкости оставьте одинаковое усиление. В остальных сравнениях вручную выровняйте слышимую громкость. Сигналы меняются сразу по нескольким признакам, поэтому это демонстрация, не изолированный эксперимент.</p><p>Из sonara_timeline берём loudness_curve, onsets, beats и downbeats. Только последние три переводим в секунды по формуле кадр × hop_length / sample_rate_hz той же строки. Остальное относится ко всему треку из sonara_features. Пустое значение обозначаем «—». Ноль остаётся измерением.</p>') + groups.map((g, i) => article('0' + (i + 1) + ' · ' + g, (i < 6 ? samples(starts[i]) : '') + table(['Поле', 'На слух', 'Шкала', 'Роль и влияние', 'Если пусто'], fields.slice(starts[i], starts[i + 1]).map(([n, ...a], j) => [n + '<br><code>' + K[j + starts[i]] + '</code>', ...a])) + ['Сравниваем среднее показаний LUFS в каждом окне. Это описание кривой, а не повторный расчёт integrated LUFS. Относительный уровень = среднее края минус integrated своего трека.', 'Не складываем crest и LUFS в балл. Громкость отвечает за перепад, crest объясняет характер удара. Оба crest остаются в карточке, без повторного штрафа.', 'Ширина — основной показатель. Среднюю корреляцию смотрим для проверки, p05 ниже нуля даёт предупреждение. Положение проблемного участка неизвестно.', 'Для каждого трека вычитаем среднее 128 полос в дБ из каждой полосы. Группируем по центральным частотам фильтров Sonara, предварительно до 150 Гц, 150–4000 Гц и выше. Показываем среднее отклонение каждой зоны в дБ. Проверяем на двух версиях одного сигнала с разным усилением. Ограничение снизу в дБ может исказить тихие полосы.', 'Арка опирается на частоту атак в пересчёте на долю. Ударные можно усилить отдельным условием. Для стыка считаем только события onsets внутри окна. Изменение ударной доли на концах неизвестно.', 'Если уверенность хотя бы одного трека ниже 0,70 или неизвестна, не штрафуем за темп и не обещаем совмещения долей. Оставляем сравнение громкости и атак и просим проверить пульс на слух. Порог требует проверки.', 'Отступаем от краёв файла на указанные интервалы. Если полезного звука меньше окна, сокращаем оба окна до общей длины. Если нет полного измерения, оставляем ручную проверку. Границы не настраиваются.'][i].replace(/^/, '<p>') + '</p>', 'g' + i)).join('') + article('Какие поля работают вместе', table(['Вопрос', 'Сочетание', 'Решение'], [['Провалится ли вход?', 'Кривая + общий LUFS + тишина', 'Сопоставить два Δ. При разных знаках прослушать с исходным и согласованным уровнем.'], ['Громче или плотнее?', 'Общий LUFS + два crest + диапазон', 'Проверить контраст без добавочного голоса в рейтинге.'], ['Останется ли запас?', 'Оба максимума + true peak', 'Проверить усиление. Не исключать трек.'], ['Не исчезнет ли бас в моно?', 'Ширина низа + p05 + средняя корреляция', 'Пометить запись для проверки всего трека в моно.'], ['Станет ли верх резче?', 'Центр спектра + шумность + относительные mel', 'Разделить общий наклон и шумовую фактуру. Сравнивать записи целиком.'], ['Ритм уплотняется или просто ускоряется?', 'Частота атак + доля ударных + надёжный BPM', 'Сверить атаки на долю при уверенном темпе.'], ['Где проверить вход?', 'Атаки + доли + сильные доли + кривая', 'Сопоставить края по времени. Совпадение быстрых атак не доказывает совпадение фраз.']]), 'g7');
}
function models() {
  return intro('Sonara и модели', 'Только план. Все роли моделей ниже — примеры будущей интеграции. В текущем расчёте участвует одна Sonara.') + refined() + article('Кто отвечает на вопрос', table(['Вопрос', 'Sonara', 'Модель · пример', 'Объединение', 'При споре', 'Без модели'], [['Где выходить?', 'Громкость и атаки на краях', 'SheetSage2 · границы частей', 'Проверять также окно от начала концовки', 'Структура задаёт место, Sonara проверяет звук. Если там скачок, дать соседнее окно.', 'Края без тишины'], ['Перекроются ли партии?', 'Метки атак, без распознавания партий', 'SheetSage2 · мелодия и вокал', 'Измерить наложение ведущих нот в окне сведения', 'Модель для партий, диджей подтверждает на слух', 'Неизвестно, без штрафа'], ['Похож ли музыкальный материал?', 'Пульс и динамика', 'MERT-v2 · поиск по референсу', 'Предлагать соседей по одному проверенному слою', 'MERT для сходства, стык проверяется отдельно', 'Отбор по плану'], ['Сохранится ли фактура?', 'Яркость, шумность и mel', 'MuQ · близость звучания', 'Сортировать равноценные варианты по близости к референсу', 'MuQ предлагает, Sonara показывает отличие спектра', 'Сравнить только тембр треков'], ['Что подходит под описание?', 'Проверка физического темпа и плотности', 'MuQ-MuLan · музыкальный запрос', 'Сформировать дополнительную выборку из текста', 'Явные условия диджея главнее сходства', 'Выбор вручную'], ['Какая нужна атмосфера?', 'Ширина и спектр всего трека', 'CLAP · текстуры и звуковая среда', 'Показать альтернативу MuLan и дать сравнить', 'При расхождении списки рядом, без среднего балла', 'Убрать текстовый поиск'], ['Остаться в стиле?', 'Контроль изменений ритма', 'MAEST · стили и соседство', 'Мягкая подсказка о смене стиля', 'Метка уступает выбору диджея', 'Не угадывать жанр'], ['Как меняется ощущение сета?', 'Атаки, доля ударных, динамика', 'Rhythm Lab · энергия, танцевальность, настроение, агрессия', 'По одной дополнительной линии с показом покрытия', 'Для субъективной оси — проверенный классификатор. Не суммировать с его входами.', 'Остаётся измеряемая плотность ритма'], ['Совместима ли тональность?', 'Нет в выбранных данных', 'Источник не выбран', 'Зарезервировать поле происхождения и уверенности', 'Ручная проверка до выбора источника', 'Не участвует в порядке']], 'matrix')) + article('Подключать по одному слою', '<p>Связываем результаты по каталогу, track_id и track_uuid, проверяем актуальность файла, версию анализа, модель и слой. Для интервалов переводим обе шкалы в секунды от начала одного файла. При несовпадении версии или сдвиге времени отключаем подсказку и показываем причину.</p><p>Сначала строим самостоятельный вариант Sonara. Модели предлагают кандидатов, окна и пояснения. Сходство сравниваем внутри одной модели и слоя, сырые оценки разных моделей не складываем. Отсутствующая оценка не равна нулю. Сохраняем исходный вариант для A/B. Для Rhythm Lab используем только входы, указанные в манифесте конкретного классификатора.</p>') + article('Пример · начало концовки', '<p>SheetSage2 отмечает 1:52. Сравниваем 1:52–2:00 и 2:00–2:08 исходящего трека с первыми восемью секундами следующего. Если в первом окне заканчивается вокал, а во втором резко уходит громкость, предлагаем послушать оба. Разметке структуры доверяем по вашей проверке. Интервалы вокальных нот есть в данных, полноту распознавания голоса нужно проверить на слух.</p>');
}
let pin = -1,
  rules = [{
    where: 2,
    when: 0,
    what: 0,
    v: 1,
    hard: 0
  }, {
    where: 3,
    when: 0,
    what: 2,
    v: 0,
    hard: 0
  }];
const places = ['Весь сет', 'Начало', 'Середина', 'Финал', 'Первый трек', 'Последний трек'],
  conditions = ['Всегда', 'После 120 BPM и выше', 'После темпа ниже 120', 'После плотного ритма', 'После яркого трека'],
  params = [...knobs, 'Темп', 'Громкость на входе', 'Атаки на входе', 'Тембр рядом', 'Бас в центре', 'Ударность', 'Перепады внутри', 'Вес низа', 'Фактура'],
  options = [...knobs.map((s, k) => [ends[k][0], ends[k][1]]), ['До 120 BPM', 'От 120 BPM', 'Шаг ≤ 3 BPM'], ['В пределах допуска', 'Без провала', 'Без подъёма'], ['Больше', 'Меньше', 'Разница ≤ 2/с'], ['Близкий', 'Контрастный'], ['До 1% сбоку'], ['Меньше ударных', 'Больше ударных'], ['Ровнее', 'Больше перепадов'], ['Легче', 'Больше низа'], ['Тональнее', 'Шумнее']];
function applies(r, j, n, prev) {
  return [true, j < n / 3, j >= n / 3 && j < 2 * n / 3, j >= 2 * n / 3, j === 0, j === n - 1][r.where] && (!r.when || prev != null && [false, bpm(prev) >= 120, bpm(prev) < 120, activity(prev) > .6, vals[prev][2] > .6][r.when]);
}
function matches(r, i, p, prev) {
  let v = r.v,
    k = r.what;
  if (k < 4) return v ? vals[i][k] >= .65 : vals[i][k] <= .35;
  if (k === 4) return [bpm(i) <= 120, bpm(i) >= 120, p && p.tempo <= 3][v];
  if (k >= 9) return v ? vals[i][k - 5] >= .65 : vals[i][k - 5] <= .35;
  if (k === 8) return D[i][9] <= .01;
  if (!p) return null;
  if (k === 5) return [Math.abs(p.delta) <= p.limit, p.delta >= -p.limit, p.delta <= p.limit][v];
  if (k === 6) return [p.hits > 0, p.hits < 0, Math.abs(p.hits) <= 2][v];
  let distance = Math.abs(vals[i][2] - vals[prev][2]);
  return v ? distance >= .4 : distance <= .25;
}
function verdict(r, j, n, i, p, prev) {
  if (!applies(r, j, n, prev)) return null;
  return matches(r, i, p, prev);
}
function phrase(r) {
  return places[r.where] + ' · ' + (r.when ? conditions[r.when] + ' · ' : '') + params[r.what] + ' · ' + options[r.what][r.v];
}
function ruleList() {
  return `<div class="row spread"><b>Правила · ${rules.length}</b>${btn('＋ Условие', 'editor(-1)', 'join cyan')}</div><div>${rules.map((r, k) => `<div class="row rule"><button class="info grow" type="button" onclick="editor(${k})"><small class="${r.hard ? 'warn' : 'cyan'}">${r.hard ? 'Обязательно' : 'Желательно'} · ${places[r.where]}</small>${params[r.what]} · ${options[r.what][r.v]}${r.when ? '<small>' + conditions[r.when] + '</small>' : ''}</button>${ib('x', 'rules.splice(' + k + ',1);change()', 'Убрать правило')}</div>`).join('')}</div>`;
}
function ruleExplain() {
  let j = at,
    i = order[j],
    prev = j ? order[j - 1] : null,
    p = j ? pair(prev, i) : null;
  return rules.map(r => {
    let v = verdict(r, j, order.length, i, p, prev);
    return `<small class="${v == null ? 'muted' : v ? 'good' : 'warn'}">${v == null ? 'Вне условия' : v ? 'Выполнено' : r.hard ? 'Нарушено' : 'Компромисс'} · ${phrase(r)}</small>`;
  }).join('');
}
function editor(idx) {
  let r = {
      ...(rules[idx] || {
        where: 0,
        when: 0,
        what: 0,
        v: 1,
        hard: 0
      })
    },
    dialog = document.createElement('dialog');
  dialog.setAttribute('aria-label', 'Правило');
  document.body.append(dialog);
  function show() {
    let select = (k, t, list) => `<label class="stack">${t}<select data-key="${k}">${list.map((l, j) => `<option value="${j}" ${r[k] === j ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
    let pairs = r.what >= 5 && r.what <= 7 || r.what === 4 && r.v === 2 || r.when,
      valid = 0,
      total = 0;
    for (let i of pool) for (let j of pairs ? pool : [null]) {
      if (i === j) continue;
      if (r.when && !applies({
        ...r,
        where: 0
      }, 1, 3, j)) continue;
      total++;
      if (matches(r, i, j == null ? null : pair(j, i), j)) valid++;
    }
    dialog.innerHTML = title(1, 'Собрать правило', ib('x', 'this.closest(\'dialog\').close()', 'Закрыть')) + `<div class="pad stack">${select('where', 'Где действует', places)}${select('when', 'Когда', conditions)}${select('what', 'Что меняем', params)}${select('v', 'Как именно', options[r.what])}${select('hard', 'Приоритет', ['Желательно · можно отступить', 'Обязательно · иначе не брать'])}<div class="notice cyan"><b>${phrase(r)}</b><p>${pairs ? 'Подходит пар' : 'Подходит треков'} · ${valid} из ${total} до остальных правил. ${pairs ? 'На первом треке условие не действует.' : ''}</p></div><small>${r.what < 4 || r.what >= 9 ? 'Низкие значения до 35, высокие от 65 из 100.' : r.what === 7 ? 'Сравним окраску целых треков.' : 'Пороги предварительные.'}</small><button type="button" id="commit" class="primary" ${pairs && r.where === 4 ? 'disabled' : ''}>${idx < 0 ? 'Добавить правило' : 'Сохранить правило'}</button></div>`;
    dialog.querySelectorAll('select').forEach(e => e.onchange = () => {
      r[e.dataset.key] = +e.value;
      if (e.dataset.key === 'what') r.v = 0;
      show();
    });
    $('#commit').onclick = () => {
      if (idx < 0) rules.push(r);else rules[idx] = r;
      dialog.close();
      change();
    };
  }
  dialog.onclose = () => dialog.remove();
  show();
  dialog.showModal();
}
function startFrom(k) {
  ab = false;
  lanes = [];
  mode = 0;
  mix = 1;
  custom = null;
  clearTimeout(timer);
  pin = -1;
  rules = [];
  settings.fill(0);
  locks.fill(false);
  state = 1;
  order = [];
  pool = [...all];
  shape = strict = relative = 0;
  span = 8;
  impossible = mono = tempoRule = joinRule = false;
  count = 6;
  dirty = true;
  if (k === 1) {
    draw();
    library();
    return;
  }
  if (k === 2) {
    pin = 0;
    shape = 1;
  }
  if (k === 3) {
    shape = 1;
    rules = [{
      where: 1,
      when: 0,
      what: 2,
      v: 0,
      hard: 0
    }, {
      where: 2,
      when: 0,
      what: 0,
      v: 1,
      hard: 0
    }, {
      where: 3,
      when: 0,
      what: 1,
      v: 1,
      hard: 0
    }];
  }
  if (k === 4) {
    shape = 2;
    rules = [{
      where: 0,
      when: 0,
      what: 7,
      v: 0,
      hard: 0
    }, {
      where: 0,
      when: 0,
      what: 5,
      v: 0,
      hard: 1
    }];
  }
  draw();
  if (k === 0) editor(-1);
}
function startsUI() {
  return `<div class="grid2 startgrid">${[['Из подборки', 'Отберите записи вручную'], ['С первого трека', 'Закрепите открытие'], ['От тихого к плотному', 'Три мягких условия'], ['Ровные переходы', 'Окраска и перепад уровня']].map(([a, b], k) => btn('<b>' + a + '</b><small>' + b + '</small>', 'startFrom(' + (k + 1) + ')')).join('')}</div>${btn('С чистого листа · создать правило', 'startFrom(0)', 'primary')}<small>После выбора настройте характер слева и нажмите «Собрать сет».</small>`;
}
const presets = [[.12, .47, .89, .69, .36], [.1, .25, .45, .72, .9], [.5, .5, .5, .5, .5], [.27, .83, .33, .92, .5], [.91, .68, .6, .3, .1]];
let custom = null,
  editArc = false;
function points() {
  return custom || presets[shape].map(v => Math.min(1, Math.max(0, v + settings[0] * .17)));
}
function goal(j, n) {
  let x = 4 * j / (n - 1),
    i = Math.min(3, Math.floor(x)),
    a = points();
  return a[i] + (x - i) * (a[i + 1] - a[i]);
}
function chooseShape(k) {
  shape = k;
  custom = null;
  change();
}
function presetsUI() {
  return `<div class="arcs">${['Волна', 'Разгон', 'Ровно', 'Два пика', 'Спад'].map((t, i) => btn(`<svg viewBox="0 0 60 20"><polyline stroke="currentColor" stroke-width="2" fill="none" points="${presets[i].map((x, j) => 2 + 14 * j + ',' + (19 - x * 18)).join(' ')}"/></svg>${t}`, 'chooseShape(' + i + ')', shape === i && !custom ? 'on' : '')).join('')}</div>`;
}
function handles() {
  return points().map((v, j) => `<circle class="handle" tabindex="0" role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(v * 100)}" aria-label="Цель ${j + 1}" cx="${24 + j * 93}" cy="${115 - 94 * v}" r="7" stroke="var(--b)" stroke-width="2.4" fill="var(--base)" onpointerdown="drag(event,${j})" onkeydown="nudge(event,${j})"><title>${Math.round(v * 100)} / 100</title></circle>`).join('');
}
function drag(e, j) {
  e.preventDefault();
  let el = e.currentTarget,
    svg = el.ownerSVGElement;
  el.setPointerCapture(e.pointerId);
  custom = [...points()];
  el.onpointermove = ev => {
    let y = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(svg.getScreenCTM().inverse()).y;
    custom[j] = Math.round(Math.min(1, Math.max(0, (115 - y) / 94)) * 100) / 100;
    el.setAttribute('cy', 115 - 94 * custom[j]);
    $('#arcLine').setAttribute('points', coordinates());
    $('#readout').textContent = custom.map(v => Math.round(v * 100)).join(' · ');
  };
  el.onlostpointercapture = () => change();
}
function coordinates() {
  return points().map((v, i) => 24 + 93 * i + ',' + (115 - 94 * v)).join(' ');
}
function nudge(e, j) {
  if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  custom = [...points()];
  custom[j] = Math.min(1, Math.max(0, custom[j] + (e.shiftKey ? .05 : .01) * (e.key === 'ArrowUp' ? 1 : -1)));
  change();
  document.querySelectorAll('.handle')[j].focus();
}
function arcUI() {
  return `<div class="stack">${presetsUI()}<div class="row spread wrap small"><span class="cyan">━ В сете</span><span class="orange">┄ План ритма</span>${btn(editArc ? 'Готово' : 'Править точки', 'editArc=!editArc;draw()', 'join ' + (editArc ? 'on' : ''))}</div></div>${plot()}<small id="readout">${editArc ? 'Тяните точки или ↑ ↓ · ' + points().map(v => Math.round(v * 100)).join(' · ') : 'Плотность ритма · 0–100 · атаки на долю'}</small>`;
}
let choices = [],
  choice = 0,
  mix = 1,
  randomPlan = false;
function surprise() {
  if (pool.length < 2) pool = [...all];
  shape = (shape + 1 + Math.floor(Math.random() * 4)) % 5;
  custom = null;
  settings.forEach((v, k) => {
    if (!locks[k]) settings[k] = Math.floor(Math.random() * 3) - 1;
  });
  randomPlan = true;
  build();
}
function alternate() {
  ab = false;
  choice = (choice + 1) % choices.length;
  order = choices[choice].path.slice();
  manual = done = false;
  draw();
}
function requestView() {
  let d = document.createElement('dialog');
  d.setAttribute('aria-label', 'Запрос к билдеру');
  document.body.append(d);
  let data = {
    version: 'prototype-1',
    tracks: pool.map(i => names[i]),
    length: Math.min(count, pool.length),
    opener: names[pin] || null,
    arc: points().map(v => Math.round(v * 100)),
    preferences: settings.map((v, k) => ({
      parameter: knobs[k],
      position: v,
      required: locks[k]
    })),
    rules: rules.map(r => ({
      if: conditions[r.when],
      scope: places[r.where],
      parameter: params[r.what],
      value: options[r.what][r.v],
      required: !!r.hard
    })),
    transition: {
      priority: mix,
      windowBars: span,
      level: relative ? 'relative' : 'absolute',
      limitLU: strict ? 1.5 : 3,
      requireLevel: joinRule,
      maxBpmStep: tempoRule ? 3 : null
    },
    centerBass: mono,
    source: mode && !ab ? 'sonara + example' : 'sonara',
    lines: mode && !ab ? lanes : [],
    variant: choice + 1
  };
  d.innerHTML = title(1, 'Задание для билдера', ib('x', 'this.closest(\'dialog\').close()', 'Закрыть')) + `<div class="pad stack"><b>${ruleSummary()}</b><p>${rules.map(phrase).join('<br>')}</p><p>Вес стыков · ${['ниже', 'обычный', 'выше'][mix]}. Сведение на ${span} тактов. ${dirty ? 'Есть изменения.' : 'Вариант ' + (choice + 1) + ' из ' + choices.length + '.'}</p><small>Пример контракта · расчёт локальный. В рабочей системе вместо названий нужны идентификаторы библиотеки и треков.</small><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${JSON.stringify(data, null, 2)}</pre></div>`;
  d.onclose = () => d.remove();
  d.showModal();
}
function rulesPage() {
  return article('Ручки → условия → порядок', `<p>Диджей задаёт характер, а программа переводит его в проверяемые условия. Все формулы, пороги и веса здесь предварительные. Место трека на шкале — доля других примеров ниже него. Для сравнения используем фиксированный пул восьми записей. В библиотеке понадобится стабильная шкала по всей базе.</p>` + table(['Управление', 'Из чего получаем', 'Как влияет', 'Граница интерпретации'], [['Плотность ритма', 'Место по числу атак на долю при уверенном темпе. Доля ударных вынесена в отдельную настройку.', 'Сдвиг всей арки на 17 пунктов за шаг. Сравниваем с целью конкретного места.', 'Плотность событий не доказывает танцевальность.'], ['Контраст пиков', 'Среднее мест по общему crest и среднему crest кадров', 'От сжатого к контрастному. Приоритет трека ближе к цели.', 'Разброс секций — отдельная настройка. LUFS сюда не входит.'], ['Окраска', 'Поровну центр спектра и место по разнице верхних и нижних mel. Шумность служит пояснением.', 'Светлее или темнее для участка сета. Соседям можно задать похожую окраску или контраст.', 'Сравнение всего трека. Не предсказывает частотный конфликт в точке сведения.'], ['Пространство', 'Место по доле бокового сигнала. Корреляция даёт независимое предупреждение без веса.', 'Уже или шире. Отдельное правило для низа ограничивает его боковую долю 1%.', 'Центрированный низ не гарантирует моносовместимость.'], ['Сводимость', 'Окна громкости и атак, шаг темпа, расхождение сетки', 'Меняет выбор соседей даже при одинаковой траектории. Правила задают допустимый перепад и шаг.', 'Без фразировки, сведения эквалайзером и оценки тональности.'], ['Высокий пик', 'Истинный пик и максимумы громкости', 'Сигнал проверить запас на пульте.', 'Не исключаем громкие мастера.']]) + `<p><b>Мягко.</b> Четыре ненулевые позиции ручки задают ориентиры 10, 30, 70 и 90. Ноль оставляет выбор свободным. У плотности вместо постоянной цели сдвигается линия.</p><p><b>Правило.</b> Для обычного отклонения оставляем значения не выше 35 или не ниже 65. Для сильного — до 20 или от 80. Фильтр применяется до поиска. Если нельзя набрать длину, смягчение решает диджей.</p><p><b>Условие.</b> Выберите часть сета, контекст предыдущей записи, параметр, направление и приоритет. Например, «в финале после яркого трека желательно темнее». Предыдущий трек считается ярким или плотным выше 60. Условие на пару действует только со второй позиции. Неактивное условие не даёт бонуса. Для «близкого» тембра разница до 25 пунктов, для контраста от 40.</p>`, 'rules');
}
function systemPage() {
  let colors = ['app-bg', 'surface', 'surface-muted', 'border', 'text', 'text-muted', 'accent', 'cluster-f1', 'warning-text', 'danger-text'];
  return intro('Рабочее место DJ SET · 02', 'Выбран один экран с общей линией времени. Пока диджей правит правила слева, в центре остаётся порядок, справа можно проверить конкретную пару. Внизу всегда доступно прослушивание.') + article('Отбор → ход сета → сведение', `<div class="samples"><div class="box"><b>01 · Отбор</b><p>Стартовый трек, длина, три ручки и редактор условий. Внутри правил — пространство, центр низа, ограничения и окна.</p></div><div class="box"><b>02 · Развитие</b><p>Пять силуэтов, пять подвижных точек, фактическая линия. Нажмите трек для объяснения, число LU для стыка.</p></div><div class="box"><b>03 · Стык</b><p>Обе кривые в одной шкале, раздельные события и вывод словами. Нажатие на A → B воспроизводит фрагменты подряд.</p></div></div><a href="index.html">Проверить в макете →</a>`) + article('Цвет и типографика', `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(144px,1fr));gap:12px">${colors.map(k => `<div><div class="swatch" style="background:var(--${k})"></div><b>${k}</b><small>${getComputedStyle(document.documentElement).getPropertyValue('--' + k)}</small></div>`).join('')}</div><p>Значения из frontend/src/styles.css. Смените тему в шапке. Акцент отмечает выбор и трек A, оранжевый — B или пунктир плана. Предупреждение всегда дополнено текстом.</p><div class="row wrap"><h2>Панель · 16/600</h2><b>Трек · 13/600</b><label>Настройка · 12</label><small>Метаданные · 11</small><span class="metric">124 BPM</span></div><p>Inter с системным запасным шрифтом. Цифры табличной ширины. Интервалы 4, 8, 12 и 16 px, радиус элементов 6 px. Базовый контрол DJTS 34 px, в макете плотные кнопки 32 px, основные 36 px. До 1050 px панели идут одна под другой.</p>`) + article('Компоненты', `<div class="track selected">${ib('play', 'play(2)', 'Слушать Drift Signal')}<div class="grow"><b>Drift Signal</b><small>120 BPM · 5,8 атак/с</small></div><span class="chip">−15,9 LUFS</span><a class="link" href="index.html">К сету</a></div><div class="row wrap"><span class="chip cyan">Выбрано</span><span class="chip warn">△ Проверьте моно</span><span class="chip">— Нет кривой</span><span class="bad">Ошибка чтения</span></div><p>Повторяем шапку, панели, строки результатов, переключатели, кнопки Lucide, метки, диалоги и док по DESIGN.md. Берём механику редактирования точек мышью и клавишами из DjSetArc. В версии 2 добавлены сравнение девяти окон, число атак за такт, остаточное расхождение сетки и экспорт расчёта в JSON. Новое — ручки с ограничениями, редактор условий, два измерения стыка, дорожки событий и варианты маршрута.</p>` + table(['Группа', 'Представление', 'Подпись'], groups.map((g, i) => [g, ['Две кривые и два числа LU, пик с предупреждением', 'Шкала контраста и дБ', 'Шкала ширины и значок риска', 'Шкала яркости, три относительные полосы в подробностях', 'Импульсы и число в секунду', 'BPM, штрихи долей и широкие метки тактов', 'Временные отступы без ручки'][i], ['Вход тише на 2 LU', 'Удары контрастнее', 'Проверьте в моно', 'В целом ярче', 'Вход плотнее', 'Проверьте сетку на слух', 'Тишина исключена'][i]]))) + article('Состояния и текст', '<p>В списке «Сценарий» можно открыть пустой экран, расчёт, отсутствие кривой, слабую сетку и ошибку. Нет данных — пишем, какой вывод недоступен. При ошибке сохраняем отбор и предлагаем повтор. При конфликте правил объясняем, что изменить. Числа никогда не заменяем нулём. У кнопок есть названия, у точек работают стрелки и Shift, диалоги закрываются Escape.</p>');
}
function planPage() {
  return intro('От идеи к проверяемому сету', 'Это предложение для новой реализации. Прототип работает локально на восьми примерах. Код приложения и его действующий построитель не менялись.') + article('Как работает подбор', `<p><b>1. Вход.</b> Выберите подборку, зафиксируйте первый трек, возьмите заготовку или нажмите «Удиви меня». Последний вариант меняет пресет и свободные ручки. Сохраняются обязательные условия и старт. Кнопка «Задание» показывает текущие исходные параметры.</p><p><b>2. План.</b> Пять точек задают желаемый ритм на 0, 25, 50, 75 и 100% пути. Между ними линейная интерполяция по номеру позиции. В прототипе все записи одной длины. Для реальных сетов добавить режим по времени после оценки длительности сведения. Сравниваем с фактической линией.</p><p><b>3. Направленные стыки.</b> Для A → B взять 4, 8 или 16 полных тактов. Отступить от последнего доступного начала такта A и первого B на 0, 2 или 4 такта. Получаем до 9 пар окон на направление. Среднее показаний кривой B минус A — исходный скачок. Для относительного сначала вычесть из каждой кривой LUFS своего трека. В расчёт входит один выбранный вариант. Считаем атаки внутри каждого такта. Оцениваем скорость B как BPM A / BPM B. После совмещения первых сильных долей измеряем максимальную ошибку всех соответствующих долей при такой скорости. При разном числе долей ставим штраф за неопределённость.
</p><p><b>4. Маршрут.</b> Сначала исключить нарушения жёстких правил. Без повторов записей. Для оставшихся путей считаем отклонение от арки плюс мягкие требования и стоимость стыков. Восемь записей позволяют перебрать пути с отсечением. На большой базе сначала формировать кандидатов для каждой позиции, затем держать несколько лучших частичных путей с разными последними треками. Отдельно проверять достижимость обязательных позиций и выход из каждой пары.</p><p><b>5. Варианты.</b> До пяти путей не дальше 0,8 от минимальной стоимости. «Другой вариант» меняет маршрут без изменения задания. Если вариант один, кнопку отключаем. Для рабочей версии отбирать пути с разными соседями и показывать самый проблемный стык каждого. M3U8 хранит порядок, без точек сведения. Положите файл рядом с WAV.</p>`) + article('Предварительная математика · не оценка вкуса', `<p>Все значения шкал здесь от 0 до 1. Цена позиции — модуль ошибки плотности плюс 0,65 × сумма расстояний до активных целей остальных ручек. Каждое невыполненное мягкое правило добавляет 0,75. Веса ещё не откалиброваны.</p><p>Цена перехода = |Δ уровня| / допуск + среднее абсолютных различий числа атак по тактам / 6 + |Δ BPM| / 4 + min(2, остаток сетки в мс / 100) + 0,05 × суммарный отступ в тактах. Предварительный множитель стыка 0,09 / 0,22 / 0,46. Предупреждаем при превышении допуска 1,5 или 3 LU, 3 атак/с, 6 атак за такт в среднем, 4 BPM или 120 мс.
</p><p>Все восемь примеров имеют уверенную сетку. При уверенности ниже 0,70 движок не предлагает тактовые окна. Нужен ручной разбор в секундах. Сценарии отсутствующих данных в интерфейсе имитируются. В реальной библиотеке сравнивать только доступные признаки с поправкой на покрытие.
</p>`) + article('Порядок внедрения', table(['Этап', 'Проверить расчётом', 'Сравнить на слух'], [['1 · Входные данные', 'Открыть database/database.sqlite с mode=ro. Проверить актуальность, пропуски, размеры mel, единицы времени. Равномерная выборка из нижней, средней и верхней части каждой шкалы.', 'По три реальных трека на группу. Не подменять их примерами при калибровке.'], ['2 · Ручки', 'Проверить монотонность рангов, центрирование mel при изменении gain, стабильность на одном и том же пуле.', 'При согласованной громкости отличить «контрастнее», «светлее» и «плотнее».'], ['3 · Пары', 'Повторить статистику на 400 направленных парах с фиксированным seed, без повторов внутри пары. Записать долю пропусков и влияние 4/8/16 тактов.', 'Слепое A/B исходного и согласованного уровня. Проверить двойной удар, провал и удобство входа.'], ['4 · Правила и арка', 'Ноль нарушений и повторов. На маленькой выборке сверить с полным перебором. Сравнить среднюю ошибку плана и худший стык с сортировкой только по арке.', 'Сравнить один и тот же пул при разных приоритетах стыка. Удерживается ли развитие после пика?'], ['5 · Модели', 'По одной добавлять структуру, сходство, затем классификаторы. Проверять покрытие и возврат к исходному порядку при отключении.', 'На одном задании вслепую сравнить Sonara, Sonara со структурой и затем со стилем.'], ['6 · Библиотека', 'Замерить задержку и расход памяти. Проверить ограниченный поиск на эталонных пулах и экспорт.', 'Разобрать реальные пары, которые пришлось заменить вручную.']])) + article('Что проверено и что остаётся гипотезой', `<p>Проверено на восьми сгенерированных стерео WAV по 128 секунд. DJTS просканировал 8 и Sonara обработала 8 без ошибок. Измерения прочитаны из отдельной временной SQLite в режиме mode=ro. Исходная библиотека отсутствует. Сценарии неполных данных, ошибки и показания моделей — примеры.</p><p>Ваши исходные наблюдения требуют повторной проверки. Для ширины и средней корреляции (−0,88), LUFS и общего crest (−0,72) посчитать Pearson и Spearman по полным парам значений. Для true peak проверить долю выше нуля (ранее около половины). Для стыков посчитать долю |Δ исходный − Δ относительный| &gt; 2 LU (ранее 45% из 400). При одинаковых окнах эта разница равна по модулю разнице integrated LUFS самих треков. Отдельно считать изменение знака и вердикта — они важнее для выбора окна.</p><p>Основания — DESIGN.md, frontend/src/styles.css, DjSetTab.tsx, DjSetArc.tsx, djset/builder.py, db/ddl.py и analysis/sonara_results.py ветки rework-stage1. Взяты механика проверки соседей и идея редактирования арки. Цели, формулы и правила предложены заново.</p>`);
}
function docs() {
  main.className = 'pages stack';
  main.innerHTML = page === 5 ? dspPage() : page === 1 ? systemPage() : page === 2 ? fieldPage() + rulesPage() : page === 3 ? models() + labPlan() : planPage();
  if (page === 3) joint();
}
const labNames = ['Ломаный ритм', 'Атмосферность', 'Абстрактность'],
  exampleScores = [[.17, .27, .85, .39, .92, .14, .24, .76], [.91, .73, .36, .24, .38, .14, .62, .87], [.42, .86, .53, .21, .14, .83, .4, .16]];
let lanes = [],
  baseline = [],
  ab = false;
function addLane(k) {
  if (!lanes.some(l => l.k === k)) lanes.push({
    k,
    v: [10, 20, 85, 55, 15],
    strength: 75
  });
  change();
}
function laneTarget(l, j, n) {
  let x = 4 * j / (n - 1),
    i = Math.min(3, Math.floor(x));
  return (l.v[i] + (x - i) * (l.v[i + 1] - l.v[i])) / 100;
}
function labCost(i, j, n) {
  return mode ? lanes.reduce((s, l) => s + 1.4 * l.strength / 100 * Math.abs(exampleScores[l.k][i] - laneTarget(l, j, n)), 0) : 0;
}
function switchMode(k) {
  if (mode === k) return;
  mode = k;
  if (k && !lanes.length) lanes.push({
    k: 0,
    v: [10, 20, 85, 55, 15],
    strength: 75
  });
  if (order.length) build();else change();
}
function abSwitch() {
  ab = !ab;
  order = (ab ? baseline : choices[choice].path).slice();
  at = Math.min(at, order.length - 1);
  manual = done = false;
  draw();
}
function labUI() {
  return `<div class="lab stack"><div class="row spread wrap"><b>Rhythm Lab · пример</b>${!dirty && baseline.length && choices.length ? btn(ab ? 'B · С линиями' : 'A · Только Sonara', 'abSwitch()', 'join cyan') : ''}</div>${lanes.map((l, k) => `<div class="box stack"><div class="row spread"><b>${labNames[l.k]}</b><small>Влияние ${l.strength}%</small>${ib('settings-2', 'laneEdit(' + k + ')', 'Изменить линию ' + labNames[l.k])}${ib('x', 'lanes.splice(' + k + ',1);change()', 'Убрать линию')}</div><svg viewBox="0 0 400 46" class="plot"><polygon points="8,45 ${l.v.map((v, j) => 8 + 96 * j + ',' + (43 - v * .4)).join(' ')} 392,45" fill="var(--tint)"/><polyline points="${l.v.map((v, j) => 8 + 96 * j + ',' + (43 - v * .4)).join(' ')}" fill="none" stroke="var(--b)" stroke-width="2" stroke-dasharray="4 4"/><polyline points="${order.map((i, j) => 8 + 384 * j / (order.length - 1) + ',' + (43 - exampleScores[l.k][i] * 40)).join(' ')}" fill="none" stroke="var(--a)" stroke-width="2"/></svg></div>`).join('')}<div class="row wrap">${labNames.map((s, k) => lanes.some(l => l.k === k) ? '' : btn('+ ' + s, 'addLane(' + k + ')', 'join')).join('')}</div><small>${dirty ? 'Пересоберите после настройки.' : ab ? 'A · Без классификаторов' : 'B · Изменено позиций относительно A: ' + order.filter((x, j) => baseline[j] !== x).length} Оценки вымышлены.</small></div>`;
}
function laneEdit(k) {
  let l = lanes[k],
    copy = {
      ...l,
      v: [...l.v]
    },
    d = document.createElement('dialog');
  document.body.append(d);
  d.setAttribute('aria-label', 'Линия классификатора');
  function show() {
    d.innerHTML = title(1, labNames[l.k], ib('x', 'this.closest(\'dialog\').close()', 'Закрыть')) + `<div class="pad stack"><b>Rhythm Lab · пример</b><p>Задайте желаемый характер по ходу сета. Влияние определяет, насколько важна эта линия среди остальных.</p><div class="tabs">${['К середине', 'К финалу', 'Весь сет'].map((s, i) => `<button type="button" data-s="${i}">${s}</button>`).join('')}</div>${[...copy.v, copy.strength].map((v, j) => `<label><div class="row spread">${['Начало', 'Четверть', 'Середина', 'Три четверти', 'Финал', 'Влияние'][j]}<b>${v}%</b></div><input type="range" value="${v}" aria-label="${j === 5 ? 'Влияние' : 'Цель ' + j}"></label>`).join('')}<button class="primary" type="button" id="accept">Применить и собрать</button></div>`;
    d.querySelectorAll('[data-s]').forEach((e, j) => e.onclick = () => {
      copy.v = [[10, 20, 85, 55, 15], [0, 15, 45, 75, 95], [75, 75, 75, 75, 75]][j];
      show();
    });
    d.querySelectorAll('input').forEach((e, j) => e.oninput = () => {
      if (j === 5) copy.strength = +e.value;else copy.v[j] = +e.value;
      e.parentElement.querySelector('b').textContent = e.value + '%';
    });
    $('#accept').onclick = () => {
      lanes[k] = copy;
      d.close();
      build();
    };
  }
  show();
  d.onclose = () => d.remove();
  d.showModal();
}
function labPlan() {
  return article('Собственный классификатор как линия сета', `<p><b>Пример «Уйти в брейксы и вернуться».</b> На четверти сета цель ломаного ритма 20, в середине 85, на трёх четвертях 55, к финалу 15. Рисунок атак при этом можно держать ровным. Плотность ритма не позволяет надёжно отличить брейксы от прямой бочки. Предпочтение жанрового рисунка приходит из вашей разметки.</p><p>В макете нажмите «Модели · пример», затем кнопку настройки у линии. Добавьте вторую, например атмосферность. Задайте её максимум в конце. У каждой линии свой профиль и влияние от 0 до 100%. Пунктир — цель, сплошная линия — выбранные записи. Кнопка A/B сравнивает с теми же правилами без классификаторов. Вымышленные баллы демонстрируют механику и ничего не говорят о жанре этих WAV.</p><p><b>Будущий контракт.</b> Любой опубликованный в Rhythm Lab классификатор передаёт ключ, версию, понятное название, описание обоих полюсов, направление, покрытие и проверку калибровки. Один и тот же балл разных моделей нельзя сравнивать напрямую. Проверить соответствие на отложенных примерах диджея. Без калибровки использовать ранги внутри одной версии, без трактовки как вероятность.</p><p>Можно хранить шаблон из нескольких линий, условий и арки отдельно от конкретных треков. При загрузке показать отсутствующие версии. Для мягкой линии без достаточного покрытия сохранить базовый вариант и предложить оценить недостающие треки. Для обязательной — пометить неопределённые позиции. Если два классификатора дублируют один вход, ограничить их общий вес и проверить вклад каждого удалением из эксперимента.</p><p>В прототипе стоимость линии — расстояние до цели × влияние × 1,4, предварительно. Она меняет предпочтения только допустимых маршрутов. Ни один классификатор не отменяет обязательный допуск перехода.</p>`);
}
const axes = [['Плотность ритма', 'Реже', 'Чаще', 'Сколько событий укладывается в одну долю?', '60 × атаки/с ÷ BPM. Затем ранг среди записей.', 'У фоновых щелчков тоже есть атаки. Если уверенность ниже 0,70, отдельное сравнение по атакам/с без обещания сетки.', 'Уплотнить середину при почти неизменном BPM.', i => f(perBeat[i], 2) + ' на долю · ' + bpm(i) + ' BPM'], ['Контраст пиков', 'Сгладить', 'Выделить пики', 'Насколько пики выступают над основным звуком?', 'Среднее двух рангов crest. Общий описывает запись, покадровый — локальный контраст.', 'Если ранги расходятся больше чем на 40 пунктов, показываем оба. Единичный пик не доказывает сильную бочку.', 'После сжатого участка добавить контраста без роста громкости.', i => f(D[i][5]) + ' / ' + f(D[i][6]) + ' дБ'], ['Окраска', 'Темнее', 'Светлее', 'Как изменится яркость всей записи?', 'Поровну ранг центра спектра и ранг разницы верх − низ по mel.', 'Узкий громкий хай-хэт может поднять центр. Если признаки спорят, сравнить полосы.', 'К финалу приглушить верх. Не обещать исчезновение тарелок в точке входа.', i => f(D[i][12], 0) + ' Гц · ' + sign(contrasts[i]) + ' дБ'], ['Пространство', 'У́же', 'Шире', 'Откроется ли стереопанорама?', 'Ранг stereo_side_ratio. Средняя корреляция не получает вторую долю веса.', 'Проверять p05 отдельно. При значении ниже нуля послушать в моно. Ширина низа — отдельное условие.', 'Расширить панораму после узкого трека, сохраняя собранный низ.', i => f(D[i][8] * 100, 1) + '% сбоку · p05 ' + f(D[i][11], 2)], ['Ударность', 'Меньше ударных', 'Больше ударных', 'Какую часть звучания занимают ударные?', 'Ранг hpss_percussive_ratio. Сравнить с плотностью, не смешивая их.', 'Разделение на ударную и остальную части приближённое. Малый физический разброс не стоит растягивать на всю шкалу без проверки.', 'Больше ударных при том же количестве событий. Не выдавать это за брейксы.', i => f(D[i][17] * 100, 1) + '% · ' + f(D[i][15]) + ' атак/с'], ['Перепады внутри', 'Ровнее', 'Больше перепадов', 'Насколько различаются тихие и громкие места?', 'Ранг loudness_range_lu. Это размер перепада, частоту смен он не измеряет.', 'Короткие всплески проверяем отдельно по максимумам. Момент провала виден только на кривой.', 'В начале оставить больше перепадов, в середине держать уровень.', i => f(D[i][7]) + ' LU · ' + f(D[i][0]) + ' LUFS'], ['Вес низа', 'Легче', 'Больше низа', 'Насколько выражен низ относительно середины?', 'Вычесть среднее по 128 mel-полосам в дБ. Сравнить среднее низ − середина. Ранжировать разницу.', 'Это баланс записи, не громкость саба на конкретном участке. Окраска и вес низа могут пересекаться.', 'К концу сделать звук легче. Если уже задана окраска, проверить, не выбраны ли одни и те же записи.', i => sign(bass[i]) + ' дБ · низ − середина'], ['Фактура', 'Больше тона', 'Больше шума', 'Что преобладает — выраженные тоны или шумовой слой?', 'Ранг spectral_flatness. Яркость показывается рядом только для контекста.', 'Шумность не равна агрессии или атмосферности. В узком диапазоне проверять различимость вслепую.', 'Постепенно добавлять шумовую фактуру без резкого роста яркости.', i => f(D[i][13], 4) + ' · ' + f(D[i][12], 0) + ' Гц']];
let axis = 0,
  side = 1,
  scope = 2,
  hard = 0;
function dspPage() {
  let a = axes[axis],
    ids = all.slice().sort((i, j) => (vals[j][axis] - vals[i][axis]) * (side ? 1 : -1)),
    yes = i => side ? vals[i][axis] >= .65 : vals[i][axis] <= .35,
    ok = ids.filter(yes).length;
  return intro('Из измерения в правило', 'Поверните ручку, сравните треки, затем перенесите условие в сет. Измерены восемь синтетических примеров по 2:08. Все пороги и веса предварительные.') + `<div class="labgrid"><article><h2>01 · Что изменить</h2><div class="stack">${axes.map((a, k) => btn(`<div class="row spread"><span>${a[0]}</span>${icon('chevron-right')}</div><small>${a[1]} → ${a[2]}</small>`, 'axis=' + k + ';docs()', axis === k ? 'on' : '')).join('')}</div></article><article class="stack"><h2>02 · ${a[0]}</h2><b>${a[3]}</b>${tabs(a.slice(1, 3), side, k => 'side=' + k + ';docs()')}<div class="box stack"><b>Как считаем</b>${a[4]}<small>0–100 — положение в этой подборке. Смотрите и на физические значения справа.</small></div><div class="notice warn">Граница вывода<p>${a[5]}</p></div><p>${a[6]}</p><label class="stack">На каком участке<select onchange="scope=+this.value;docs()">${places.map((s, k) => `<option value="${k}" ${k === scope ? 'selected' : ''}>${s}</option>`).join('')}</select></label>${tabs(['Предпочитать', 'Требовать'], hard, k => 'hard=' + k + ';docs()')}<a class="link on" href="index.html?axis=${axis}&side=${side}&scope=${scope}&hard=${hard}">Собрать сет с этим правилом →</a><small>Откроется новый пример на 6 позиций. Если отбор слишком узкий, обязательное правило остановит сборку.</small></article><article><h2>03 · Подходят ${ok} из 8</h2><p class="muted">${hard ? 'Остальные исключены для выбранной части.' : 'Остальные допустимы с меньшим приоритетом.'}</p>${ids.map(i => `<div class="track">${ib('play', 'play(' + i + ')', 'Слушать ' + names[i])}<div class="grow"><div class="row spread"><b>${names[i]}</b><span class="${yes(i) ? 'cyan' : 'muted'}">${yes(i) ? '✓ ' : ''}${f(vals[i][axis] * 100, 0)}</span></div><div class="bar"><i style="width:${vals[i][axis] * 100}%"></i></div><small>${a[7](i)}</small></div></div>`).join('')}</article></div>` + article('Какие сочетания услышит диджей', table(['Задача', 'Правило', 'Что проверить'], [['Больше движения без ускорения', 'В середине больше атак на долю. Шаг темпа ограничить 3 BPM.', 'Трек не просто быстрее. Условие на шаг не исключает медленного разгона всего сета.'], ['Плотно, но без лишней суеты', 'Ударность высокая, плотность событий низкая.', 'Тяжёлый редкий удар или ошибка разделения? Не угадывать жанр.'], ['Раскрыть верх, не потерять низ', 'Светлее и тот же относительный вес низа.', 'Слушать весь трек. Изменение баланса в момент перехода неизвестно.'], ['Дать передышку без ямы', 'Меньше атак на входе, но не допускать падения относительного уровня больше 1,5 LU.', 'В начале B меньше событий, при этом нет ощущения выключенного звука.'], ['Сделать шире, оставить фундамент', 'Пространство выше 65, боковая доля низа до 1%.', 'Сравнить в стерео и моно. Порог для низа требует калибровки.'], ['Не менять громкость ради контраста', 'Перепад уровня в допуске, растёт crest.', 'Действительно ли лучше различимы удары?']])) + article('Сводимость — свойство пары A → B', table(['Настройка', 'Что проверяем', 'Что значит для диджея'], [['Сохранить уровень', 'Среднее показаний кривой в начале B минус конец A. Сравнить с тем же Δ после вычитания общего уровня каждого трека.', 'Без подстройки усиления важен первый вариант. При выравнивании по трекам — второй. Не усреднять.'], ['Сохранить пульс', 'Число атак в каждом окне / длина. Для увеличения — знак плюс, для удержания — |Δ| ≤ 2/с.', 'Помогает выбрать более свободное или насыщенное вступление. Совпадение атак не означает совпадение ритма.'], ['Насколько поправлять темп', 'Шаг BPM и сдвиг долей после совмещения первых сильных долей.', 'Шаг описывает необходимое изменение скорости. Убираем влияние постоянной разницы темпа. В версии 2 измеряем остаток после масштабирования времени B на BPM B / BPM A.'], ['Проверить запас', 'true peak и максимум короткой громкости относительно integrated.', 'Проверка уровня, без отсева. Суммарный пик двух сигналов из этих данных неизвестен.']])) + article('Что оставить скрытым', '<p>Тишина задаёт края. Уверенность темпа определяет допустимость сравнения. Пики и отрицательная корреляция предупреждают. Ни один из них не является самостоятельным критерием вкуса. По DSP не определяем брейксы, настроение, атмосферность или стиль. Для этого предусмотрены независимые линии Rhythm Lab.</p><p>Сравнение с порогом 35/65 — гипотеза. Перед включением в рабочий отбор проверить разницу на слух при равной громкости, устойчивость по подвыборкам и повторяемость при изменении уровня. Если шкала разделяет числа, а человек устойчиво не слышит разницы, оставить её диагностикой.</p><a href="fields.html">Все поля и пропуски →</a>');
}
function refined() {
  return article('SheetSage2-Refined · что DJTS уже получает', '<p><b>Проверено по коду rework-stage1.</b> Ритм, структура, ведущая мелодия и тональности привязаны ко времени. DJTS рассчитывает 65 сводных полей. Веса модели здесь отсутствуют, качество вывода на музыке не проверено.</p>' + table(['Слой', 'Что есть', 'Что важно для построителя'], [['Ритм', 'Доли, начала тактов, размер и его изменения. Сводка темпа и длительностей размеров.', 'Сопоставить с сеткой Sonara. При расхождении проверить половинный и двойной темп и начало такта. Не усреднять две сетки.'], ['Структура', 'silence, intro, verse, pre-chorus, chorus, bridge, interlude, outro. У каждого участка есть начало и конец.', 'Соседние фразы бывают с одной меткой. Сохранять внутренние границы. Сводки intro_end_s и outro_start_s относятся к первому совпадению. Для сведения проверять последовательность событий.'], ['Мелодия', 'Одна ведущая линия. Начало и конец ноты, MIDI, длительность, vocal или instrumental. Ноты не привязаны принудительно к сетке.', 'Покрытие, частота, высота, длительности и интервалы отдельно для двух источников и всей линии. Бэк-вокал, речь и вторые голоса могут не попасть.'], ['Гармония', 'Интервалы тональностей, 12 тоник, 9 ладов. Есть сводка смен.', 'Источник тональности для билдера пока открыт. Аккорды используются внутри модели, отдельной последовательности аккордов DJTS не получает.'], ['Сходство', '24 нормализованных вектора по 1024 числа, по одному на слой за трек.', 'Проверять на слух выбор соседей. Векторы усреднены за трек и не описывают конкретную концовку.']]) + '<small>Источники · models/sheetsage2-refined/contract.json, embedding/sheetsage2_runtime.py, embedding/sheetsage2.py, analysis/sheetsage2_features.py, db/ddl.py и интерфейс SheetSage2Features.</small>') + article('Новые ручки · предложение для проверки', table(['Настройка', 'Что меняет диджей', 'Расчёт на выбранных окнах', 'Что делать без модели'], [['Передача партии', 'Пауза → по очереди → наложение', 'Совместить окна на общей шкале после подстройки скорости. Измерить зазор от конца последней ведущей фразы A до первой B. Отдельно считать долю одновременных нот по объединению интервалов каждого трека. По Sonara проверить уровень и атаки во время зазора.', 'Оставить громкость и пульс. Партии неизвестны.'], ['Вокал в сете', 'Инструментально → больше голоса', 'Доля времени с вокальными нотами в реально проигрываемой части. Дополнительно ограничить наложение голосов на стыке. Отделять наличие двух вокальных треков от одновременного пения.', 'Отключить линию. Отсутствие разметки не считать отсутствием голоса.'], ['Длина сведения', 'Короткая смена → длинное наложение', 'Искать параллельные окна 4, 8, 16 или 32 такта. Отсечь тишину. Выбрать самый длинный участок в пределах допуска по уровню, атакам, наложению партий и сетке. Учитывать смену размера.', 'Предлагать окна по надёжным сильным долям Sonara либо в секундах.'], ['Сохранить пульс', 'Дать выдох → держать движение', 'Разбить вход и выход на такты. Найти одновременное падение атак и относительной громкости у обеих записей. Проверять длительность совпадения, а не только средние.', 'При надёжной сетке Sonara работает самостоятельно.'], ['Контраст возврата', 'Незаметно → резко', 'На границе секций сравнить 4 такта до и после по изменению LUFS и атак на долю. Рост обоих сигналов даёт кандидата на возврат. Chorus не означает дроп.', 'Искать кандидатов по кривой и атакам без названий секций.'], ['Мелодическое движение', 'Протяжно → дробно', 'Сопоставить число нот на долю, медиану длины нот и покрытие. При одинаковой плотности атак Sonara различать длинную линию и частые смены нот. Не суммировать нотные и звуковые атаки.', 'Оставить только общую плотность атак.'], ['Скорость развития', 'Длинные фразы → частая смена', 'Медиана длины секций в тактах и число выраженных изменений на 32 такта. Отдельно показывать, меняется ли при границе громкость или ритм.', 'Показывать изменения DSP без обещания фразировки.']])) + article('Проверить переход · все данные ниже вымышлены', '<p>Пример с двумя вокальными треками, 4/4 и 120 BPM. В исходящем треке голос до конца 6-го такта, с 13-го такта пульс слабеет. У следующего голос входит после четырёх тактов. Меняйте момент запуска B.</p><div id="joint"></div><p>При подборе сначала сдвигаем окно. Если ни одно окно не подходит, ищем другой трек. Внутри сета вход и выход одной записи должны оставлять ей достаточно времени для звучания. При отсутствии разметки возвращаемся к Sonara.</p>');
}
function joint(offset = 2) {
  let overlap = Math.max(0, 6 - (offset + 4)),
    gap = Math.max(0, offset + 4 - 6);
  let lane = (name, start, end, c) => '<div class="row"><b style="width:100px">' + name + '</b><div class="grow" style="display:grid;grid-template-columns:repeat(16,1fr);gap:2px">' + Array.from({
    length: 16
  }, (_, i) => '<div style="border-radius:3px;padding-block:6px;text-align:center;color:var(--app-text);background:' + (i >= start && i < end ? 'color-mix(in srgb,var(--' + c + ') 38%,var(--base))' : 'var(--soft)') + '">' + (i + 1) + '</div>').join('') + '</div></div>';
  $('#joint').innerHTML = '<div class="stack">' + tabs(['Ранний вход', 'Передача', 'С паузой'], offset / 2, i => 'joint(' + i * 2 + ')') + '<div class="scroll"><div class="stack" style="min-width:570px">' + lane('Голос A', 0, 6, 'a') + lane('Пульс A', 0, 12, 'a') + lane('Пульс B', offset, 16, 'b') + lane('Голос B', offset + 4, 16, 'b') + '</div></div><div class="notice ' + (overlap ? 'warn' : 'cyan') + '">Старт B · такт ' + (offset + 1) + '<p>' + (overlap ? 'Два голоса вместе 4 секунды. Попробуйте запустить B позже.' : gap ? 'Пауза между голосами 4 секунды. Пульс продолжается.' : 'Один голос заканчивается, второй входит сразу. Пульс сохраняется.') + '</p></div></div>';
}
header();
dock();
let qs = new URLSearchParams(location.search);
if (!page && qs.has('axis')) {
  let k = +qs.get('axis');
  if (Number.isInteger(k) && k >= 0 && k < 8) rules = [{
    where: Math.max(0, Math.min(5, +qs.get('scope') || 0)),
    when: 0,
    what: k < 4 ? k : k + 5,
    v: +!!Number(qs.get('side')),
    hard: +!!Number(qs.get('hard'))
  }];
}
order = solve();
if (!page) {
  if (!order.length) {
    impossible = true;
    state = 5;
  }
  draw();
} else docs();
function card(i) {
  let d = D[i],
    j = at,
    goal = target(j, order.length),
    delta = activity(i) - goal;
  return `<div class="row spread"><h2>${names[i]}</h2>${ib('arrow-up', 'move(-1)', 'Раньше', pin >= 0 || rules.some(r => r.hard) || tempoRule || joinRule || !at)}${ib('arrow-down', 'move(1)', 'Позже', pin >= 0 || rules.some(r => r.hard) || tempoRule || joinRule || at === order.length - 1)}</div><div class="notice cyan"><b>${manual ? 'После перестановки' : 'Почему здесь'}</b><p>План ${f(goal * 100, 0)} из 100, трек ${f(activity(i) * 100, 0)}. ${Math.abs(delta) < .15 ? 'Близко к заданной плотности.' : delta > 0 ? 'Плотнее плана.' : 'Свободнее плана.'} ${j ? 'От предыдущего ' + sign(d[15] - D[order[j - 1]][15]) + ' атак/с и ' + sign(d[18] - D[order[j - 1]][18]) + ' BPM.' : 'Задаёт начальный пульс.'}</p></div>${[['Громкость', 0, ' LUFS'], ['Пик / среднее', 5, ' дБ'], ['Ширина', 8, ''], ['Яркость', 12, ' Гц'], ['Атаки', 15, ' /с'], ['Ударные', 17, ''], ['Темп', 18, ' BPM']].map(([t, k, u]) => `<div><div class="row spread"><span>${t}</span><b>${f(d[k], k === 8 || k === 17 ? 3 : 1)}${u}</b></div><div class="bar"><i style="width:${pct(i, k) * 100}%"></i></div></div>`).join('')}<small>Шкалы показывают место среди 8 примеров. Тембр и стерео относятся ко всему треку.</small>${reasons(i)}${d[11] < 0 ? '<div class="warn">△ Проверьте моно · p05 ' + f(d[11], 2) + '</div>' : ''}${d[3] > 0 ? '<div class="warn">△ Пик выше 0 dBTP · оставьте запас.</div>' : ''}${btn('Слушать трек', 'play(' + i + ')')}`;
}