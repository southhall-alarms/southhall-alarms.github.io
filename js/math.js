/* Fills math.html with the model's live numbers. Text only via textContent. */
(async () => {
  const { DAY } = Model;
  const tz = CONFIG.timezone;
  const m = CONFIG.model;
  const now = Date.now();
  Icons.hydrate();

  const set = (key, value) => {
    for (const node of document.querySelectorAll(`[data-v="${key}"]`)) node.textContent = value;
  };
  const fixed = (x, d = 2) => x.toFixed(d);
  const pct = p => `${Math.round(Model.clamp(p) * 100)}%`;
  const when = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const hourFmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' });

  let alarms = [];
  try {
    const response = await fetch('data/alarms.csv', { cache: 'no-cache' });
    if (!response.ok) throw new Error(response.status);
    alarms = Model.parseCsv(await response.text(), { timezone: tz, now }).alarms;
  } catch {
    const warning = document.getElementById('warning');
    warning.textContent = 'Couldn’t load the alarm log, so the live numbers below are missing.';
    warning.hidden = false;
    return;
  }

  const p = Model.predict(alarms, now, CONFIG);
  const { model } = p;
  const lambda = Model.exposure(model, now, now + DAY);
  const lstar = model.beta * (2 ** (1 / model.alpha) - 1);

  set('a0', m.priorAlpha);
  set('b0', m.priorBetaDays);
  set('half', m.halfLifeDays);
  set('pseudo', m.shapePseudoCount);
  set('alpha', fixed(model.alpha, 3));
  set('beta', fixed(model.beta, 2));
  set('every', fixed(model.beta / model.alpha, 1));
  set('lambda', fixed(lambda, 3));
  set('p24', `${fixed(p.p24 * 100, 1)}%`);
  set('lstar', fixed(lstar, 2));
  set('median', p.median ? when.format(p.median) : 'over a year away');
  set('likeliest', p.likeliest ? hourFmt.format(p.likeliest.t) : 'no pattern yet, because the log is empty');
  CONFIG.fireconThresholds.forEach((t, i) => set(`t${i}`, pct(t)));

  // Step 2: each alarm's weight.
  const decay = Math.LN2 / m.halfLifeDays;
  const rows = alarms.slice().reverse().map(a => {
    const age = (now - a.t) / DAY;
    const tr = document.createElement('tr');
    for (const text of [`${when.format(a.t)}${a.approx ? ' (approx.)' : ''}`, fixed(age, 1), fixed(Math.exp(-decay * age), 3)]) {
      tr.append(Object.assign(document.createElement('td'), { textContent: text }));
    }
    return tr;
  });
  if (!rows.length) {
    const tr = document.createElement('tr');
    tr.append(Object.assign(document.createElement('td'), { colSpan: 3, textContent: 'No alarms logged, so α and β are just the starting hunch.' }));
    rows.push(tr);
  }
  document.getElementById('weights').replaceChildren(...rows);

  // Step 3: the two shape curves.
  const hourLabel = h => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`);
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const draw = () => {
    Charts.line(document.getElementById('hours'), {
      label: 'Hour-of-day multiplier',
      axis: model.hours.map((_, h) => hourLabel(h)),
      formatY: v => v.toFixed(1),
      minMax: 1.5,
      series: [{ name: 'Hour multiplier', cls: 'actual', values: model.hours }],
      tooltip: h => [`${hourLabel(h)}–${hourLabel((h + 1) % 24)}`, `×${model.hours[h].toFixed(2)} the average risk`]
    });
    Charts.line(document.getElementById('days'), {
      label: 'Weekday multiplier',
      axis: DAYS,
      formatY: v => v.toFixed(1),
      minMax: 1.5,
      series: [{ name: 'Weekday multiplier', cls: 'gap', values: model.days }],
      tooltip: d => [DAYS[d], `×${model.days[d].toFixed(2)} the average risk`]
    });
  };
  draw();
  let width = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; draw(); } });
  document.fonts.ready.then(draw);

  // Step 4: how many alarms in the next 7 days.
  const dist = Model.countDistribution(model, Model.exposure(model, now, now + 7 * DAY), 5);
  document.getElementById('dist').replaceChildren(...dist.map((q, k) => {
    const li = document.createElement('li');
    const bar = document.createElement('span');
    bar.className = 'meter';
    bar.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('i');
    fill.style.width = `${(q * 100).toFixed(1)}%`;
    bar.append(fill);
    li.append(Object.assign(document.createElement('span'), { textContent: k === 5 ? '5 or more' : `${k} alarm${k === 1 ? '' : 's'}` }),
      bar, Object.assign(document.createElement('b'), { textContent: `${(q * 100).toFixed(1)}%` }));
    return li;
  }));

  // Step 6: the backtest.
  const test = Model.backtest(alarms, now, CONFIG);
  document.getElementById('backtest').textContent = test
    ? `Over ${test.days} replayed days: model B = ${test.brier.toFixed(4)}, baseline B = ${test.baseline.toFixed(4)}, ` +
      `skill = ${(test.skill * 100).toFixed(1)}%. ${test.skill > 0 ? 'Slightly better than lazy. We take those.' : 'No better than lazy yet. More data, please.'}`
    : 'Not enough history to grade the model yet.';
})();
