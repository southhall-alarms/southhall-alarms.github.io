/* Rendering. CSV text only ever reaches the page through textContent. */
(() => {
  const { HOUR } = Model;
  const tz = CONFIG.timezone;
  const $ = id => document.getElementById(id);
  const now = () => Date.now();

  let alarms = [];
  let test = null;

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  const formatter = options => {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, ...options });
    return t => f.format(t);
  };
  const dayTime = formatter({ weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const predictDay = formatter({ weekday: 'short', month: 'short', day: 'numeric' });
  const shortDay = formatter({ month: 'short', day: 'numeric' });
  const logDate = formatter({ weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const logTime = formatter({ hour: 'numeric', minute: '2-digit' });
  // For plain YYYY-MM-DD strings, which have no zone of their own.
  const plain = options => {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options });
    return date => f.format(Date.parse(`${date}T00:00:00Z`));
  };
  const shortDate = plain({ month: 'short', day: 'numeric' });
  const weekday = plain({ weekday: 'short', month: 'numeric', day: 'numeric' });

  const percent = p => `${Math.round(Model.clamp(p) * 100)}%`;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const days = d => (d < 10 ? Math.round(d * 10) / 10 : Math.round(d));

  /* ---------- Hero ---------- */

  function renderClock() {
    const s = Model.stats(alarms, now(), CONFIG);
    const building = CONFIG.buildingName;
    if (!s.total) {
      $('sign-before').textContent = `${building} has gone`;
      $('days').textContent = '??';
      $('sign-after').textContent = 'days without a fire alarm';
      $('timer').textContent = 'No alarms yet. Suspicious.';
      $('record').textContent = 'The clock starts when the first alarm is logged.';
      return;
    }
    const n = Math.floor(s.current);
    const left = Math.max(0, Math.floor((now() - s.last.t) / 1000));
    const pad = x => String(x).padStart(2, '0');
    $('sign').classList.toggle('panic', n === 0);
    $('sign-before').textContent = `${building} has gone`;
    $('days').textContent = n;
    $('sign-after').textContent = `${n === 1 ? 'day' : 'days'} without a fire alarm`;
    $('timer').textContent =
      `${n}d ${pad(Math.floor(left / 3600) % 24)}h ${pad(Math.floor(left / 60) % 60)}m ${pad(left % 60)}s`;
    const isRecord = s.gaps.length > 0 && s.current >= s.longest;
    const record = n === 0 ? `It happened again. Record to beat: ${plural(Math.floor(s.longest), 'day')}`
      : isRecord ? 'This is the record. Nobody touch a microwave.'
        : `Record: ${plural(Math.floor(s.longest), 'day')}`;
    if ($('record').dataset.text !== record) {
      $('record').dataset.text = record;
      $('record').replaceChildren(Icons.el(n === 0 ? 'siren' : 'trophy'), record);
    }
  }

  /* ---------- FIRE-CON, forecast, advice ---------- */

  const LEVELS = {
    5: ['Chill', 'Sleep like someone without a smoke detector. The building is behaving.'],
    4: ['Mildly toasty', 'Probably fine. Know where your hoodie is.'],
    3: ['Something smells like butter', 'Keep your shoes by the door and your laundry low-stakes.'],
    2: ['Shoes on standby', 'Phone charged, jacket ready, hopes lowered.'],
    1: ['Sleep in your shoes', 'The popcorn has chosen violence. See you on the lawn.']
  };

  // [question, probability it depends on, risky from, no from, jokes]
  const ADVICE = [
    ['Take a long shower?', p => p.within(0.75), 0.005, 0.02, {
      yes: 'Go for it. Do the second shampoo.',
      risky: 'Keep a towel within arm’s reach. A big one.',
      no: 'Conditioner is a commitment you can’t afford today.'
    }],
    ['Make popcorn?', p => p.p24, 0, 0.25, {
      yes: '',
      risky: 'Only if you stand there and listen to it. The whole time.',
      no: 'Absolutely not. Eat a cracker. Crackers are silent.'
    }],
    ['Go to bed?', p => p.tonight, 0.08, 0.3, {
      yes: 'Yes. Tonight looks boring in the best way.',
      risky: 'Yes, but fold a jacket lovingly beside you.',
      no: 'You can lie down. Calling it sleep is optimistic.'
    }],
    ['Wear real pants to sleep?', p => 1 - p.tonight, 0.7, 0.92, {
      yes: 'Yes. Pants with pockets. The lawn is a social event.',
      risky: 'Sweatpants: the diplomatic solution.',
      no: 'Nah. Live freely.'
    }],
    ['Start a 3-hour assignment?', p => p.within(3), 0.02, 0.07, {
      yes: 'Yes, sadly. The alarm won’t save you.',
      risky: 'Save often. Blame the building if needed.',
      no: 'Take the laptop. You may be finishing it on a curb.'
    }],
    ['Do laundry?', p => p.within(1.5), 0.01, 0.04, {
      yes: 'Yes. All your socks can be in there at once.',
      risky: 'Keep one warm outfit out of the machine.',
      no: 'Being outside in your last clean toga is a choice.'
    }]
  ];
  const VERDICTS = { yes: ['check', 'Yes'], risky: ['alert', 'Risky'], no: ['x', 'No'] };

  function renderForecast() {
    const t = now();
    const p = Model.predict(alarms, t, CONFIG);
    const level = Model.firecon(p.p24, CONFIG.fireconThresholds);
    const [name, text] = LEVELS[level];

    $('firecon').dataset.level = level;
    $('firecon-level').textContent = level;
    $('firecon-name').textContent = name;
    $('firecon-text').textContent = text;
    $('firecon-scale').replaceChildren(...[5, 4, 3, 2, 1].map(n =>
      el('li', { className: n === level ? 'on' : '', textContent: n })));
    $('ticker').textContent = alarms.length
      ? `FIRE-CON ${level}. ${percent(p.p24)} chance of going outside against your will.`
      : 'The log is empty. The silence is being monitored.';

    $('p24').textContent = percent(p.p24);
    const label = Model.confidence(alarms.length, test, CONFIG);
    const why = alarms.length === 0 ? 'No alarms logged, so this is purely the model’s starting hunch.'
      : alarms.length === 1 ? 'One alarm logged, so this leans almost entirely on the model’s starting hunch.'
        : `Based on ${alarms.length} alarms${test ? '' : ' and not enough history to test itself'}.`;
    $('confidence').replaceChildren(el('b', { textContent: `Confidence: ${label}. ` }), why);

    // Rounded to the half hour: more precision would be pretend precision.
    const half = t => Math.round(t / (HOUR / 2)) * (HOUR / 2);
    $('median').textContent = p.median ? `${predictDay(p.median)}, around ${logTime(half(p.median))}` : 'Over a year from now';
    $('window').textContent = p.window.early && p.window.late
      ? `${shortDay(p.window.early)} – ${shortDay(p.window.late)}` : 'Too far out to call';
    $('tonight').textContent = `${percent(p.tonight)} chance`;

    $('week').replaceChildren(...p.days.map((d, i) => {
      const fill = el('i');
      fill.style.width = percent(d.p);
      const meter = el('span', { className: 'meter' }, fill);
      meter.setAttribute('aria-hidden', 'true');
      return el('li', {}, el('span', { textContent: i ? weekday(d.date) : 'Today' }),
        meter, el('b', { textContent: percent(d.p) }));
    }));

    $('should').replaceChildren(...ADVICE.map(([question, risk, risky, no, jokes]) => {
      const r = risk(p);
      const verdict = r >= no ? 'no' : r >= risky ? 'risky' : 'yes';
      return el('li', {}, el('h3', { textContent: question }),
        el('span', { className: `verdict ${verdict}` }, Icons.el(VERDICTS[verdict][0]), VERDICTS[verdict][1]),
        el('p', { textContent: jokes[verdict] }));
    }));
  }

  function renderBacktest() {
    if (!test) {
      $('backtest').textContent = 'Backtest: not enough history yet. The model is ungraded and would like to keep it that way.';
      return;
    }
    const diff = Math.abs(test.skill * 100).toFixed(1);
    $('backtest').textContent =
      `Backtest: we replayed ${test.days} days, each forecast using only earlier data. Brier score ${test.brier.toFixed(3)} ` +
      `vs ${test.baseline.toFixed(3)} for a constant-rate guess (lower is better). ` +
      (test.skill > 0 ? `The model is ${diff}% better. Modest bragging permitted.`
        : `The model is ${diff}% worse. The building remains undefeated.`);
  }

  /* ---------- Stat boxes ---------- */

  function renderStats() {
    const s = Model.stats(alarms, now(), CONFIG);
    const boxes = [
      ['flame', 'red', s.total ? Math.floor(s.current) : '—', 'Current streak (days)'],
      ['trophy', 'yellow', s.total ? Math.floor(s.longest) : '—', 'Longest streak (days)'],
      ['siren', 'red', s.total, 'Total alarms'],
      ['calendar', 'blue', s.thisMonth, 'This month'],
      ['moon', 'purple', s.night, 'Alarms 12–6am'],
      ['stopwatch', 'green', s.averageGap === null ? '—' : `${days(s.averageGap)}d`, 'Average gap',
        s.averageGap === null ? 'needs 2 alarms' : ''],
      ['snowflake', 'blue', s.coldest === null ? '—' : `${s.coldest}°F`, 'Coldest evacuation',
        s.coldest === null ? 'no temps logged' : ''],
      ['eye', 'orange', '—', 'Site visitors', 'analytics off']
    ];
    $('stats').replaceChildren(...boxes.map(([icon, color, value, label, note]) =>
      el('li', { className: 'card' }, Icons.el(icon, `stat-icon ${color}`),
        el('div', { className: 'value', textContent: value }),
        el('div', { className: 'label', textContent: label }),
        el('div', { className: 'note', textContent: note || '' }))));
    $('stats').lastElementChild.append(el('a', { className: 'box-link', href: 'visitors.html' }, 'Visitor stats ', Icons.el('arrow')));
  }

  async function loadVisitors() {
    const code = CONFIG.goatcounterCode;
    if (!/^[a-z0-9-]+$/i.test(code)) return;
    try {
      const response = await fetch(`https://${code}.goatcounter.com/counter/TOTAL.json?start=${CONFIG.analyticsSince}`);
      if (!response.ok) return;
      const { count } = await response.json();
      if (!count) return;
      const box = $('stats').lastElementChild;
      box.querySelector('.value').textContent = count;
      box.querySelector('.note').textContent = 'all time';
    } catch { /* blocked or offline: the box keeps saying "analytics off" */ }
  }

  /* ---------- Charts ---------- */

  function renderCharts() {
    const t = now();
    const weeks = Model.weekly(alarms, t, CONFIG);
    $('weekly-note').textContent = `${CONFIG.semester.name}, by week`;
    if (!weeks.some(w => w.count)) {
      $('weekly').replaceChildren(el('p', { className: 'empty', textContent: 'Nothing to chart. The lines are resting.' }));
    } else {
      const current = weeks.findIndex(w => w.current);
      const round = v => Math.round(v * 10) / 10;
      Charts.line($('weekly'), {
        label: 'Alarms per week, actual and model expected',
        axis: weeks.map(w => shortDate(w.start)),
        integer: true,
        minMax: 2,
        series: [
          { name: 'Actual alarms', cls: 'actual', values: weeks.map(w => w.count) },
          { name: 'Model expected', cls: 'expected', values: weeks.map(w => w.expected) }
        ],
        marks: current >= 0 ? [{ series: 0, index: current, text: `This week: ${weeks[current].count}` }] : [],
        tooltip: i => [`${shortDate(weeks[i].start)} – ${shortDate(weeks[i].end)}${weeks[i].current ? ' (this week, so far)' : ''}`,
          `Actual: ${plural(weeks[i].count, 'alarm')}`, `Model expected: ${round(weeks[i].expected)}`]
      });
    }

    const { gaps } = Model.stats(alarms, t, CONFIG);
    if (!gaps.length) {
      $('gaps-note').textContent = '';
      $('gaps').replaceChildren(el('p', { className: 'empty', textContent: 'It takes two alarms to make a gap. No rush.' }));
      return;
    }
    const record = gaps.reduce((best, g, i) => (g.days > gaps[best].days ? i : best), 0);
    $('gaps-note').textContent = 'Each dot is one quiet stretch, oldest to newest';
    Charts.line($('gaps'), {
      label: 'Days between alarms',
      axis: gaps.map(g => shortDate(g.to.date)),
      integer: true,
      series: [{ name: 'Days between alarms', cls: 'gap', values: gaps.map(g => g.days) }],
      marks: [{ series: 0, index: record, text: `Record: ${Math.floor(gaps[record].days)}d` }],
      tooltip: i => [`${shortDate(gaps[i].from.date)} → ${shortDate(gaps[i].to.date)}`,
        `${plural(days(gaps[i].days), 'day')} of peace${i === record ? ' (record)' : ''}`]
    });
  }

  /* ---------- Achievements and log ---------- */

  const TILE_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];

  function renderAchievements() {
    const list = Model.achievements(alarms, now(), CONFIG);
    $('ach-count').textContent = `${list.filter(a => a.unlocked).length} of ${list.length} unlocked`;
    $('achievements').replaceChildren(...list.map((a, i) => {
      const bar = el('span', { className: 'bar' }, el('i'));
      bar.firstChild.style.width = `${Math.round(a.progress * 100)}%`;
      bar.setAttribute('aria-hidden', 'true');
      const level = a.unlocked ? `Level ${a.level}` : 'Locked';
      return el('li', { className: a.unlocked ? '' : 'locked' },
        el('div', { className: `tile ${a.unlocked ? TILE_COLORS[i % TILE_COLORS.length] : 'off'}` },
          Icons.el(a.unlocked ? a.icon : 'lock', 'tile-icon'),
          el('span', { className: 'level', textContent: level })),
        el('h3', { textContent: a.name }),
        el('p', { className: 'desc', textContent: a.desc }),
        bar,
        el('p', { className: 'hint', textContent: a.hint }));
    }));
  }

  const CAUSES = [
    [/popcorn/i, 'popcorn'], [/drill|test/i, 'clipboard'], [/steam|shower/i, 'steam'], [/toast|bagel|bread/i, 'toast'],
    [/cook|food|microwave|burn|oven|stove|pizza/i, 'pan'], [/vape|smok/i, 'cloud'], [/candle|incense/i, 'candle'],
    [/pull|prank/i, 'lever'], [/electric|wir|malfunction|fault/i, 'bolt'], [/water|pipe|sprinkler|leak/i, 'drop'],
    [/dust|construction/i, 'cone'], [/fire/i, 'flame']
  ];
  const causeIcon = cause => (CAUSES.find(([pattern]) => pattern.test(cause)) || [0, 'question'])[1];

  function renderLog() {
    const query = $('search').value.trim().toLowerCase();
    const rows = alarms.slice().reverse().map(a => ({
      cause: a.cause,
      cells: [
        `${logDate(a.t)}, ${a.approx ? '~' : ''}${logTime(a.t)}${a.approx ? ' (approx.)' : ''}`,
        a.cause,
        a.location || '—',
        a.durationMin === null ? '—' : `${a.durationMin} min`,
        a.tempF === null ? '—' : `${a.tempF}°F`,
        a.notes || '—'
      ]
    })).filter(({ cells }) => {
      // Intl puts a narrow no-break space before AM/PM; "3am" should match too.
      const text = cells.join(' ').toLowerCase().replace(/\s+/g, ' ');
      return text.includes(query) || text.replace(/:\d\d (am|pm)/g, '$1').includes(query);
    });
    $('log').replaceChildren(...rows.map(({ cause, cells }) => el('tr', {}, ...cells.map((text, i) =>
      (i === 1 ? el('td', {}, el('span', { className: 'cause' }, Icons.el(causeIcon(cause)), text))
        : el('td', { textContent: text }))))));
    if (!rows.length) {
      $('log').append(el('tr', {}, el('td', {
        colSpan: 6, textContent: alarms.length ? 'No matches. Try “popcorn”. It’s usually popcorn.' : 'No alarms yet. Suspicious.'
      })));
    }
    $('log-note').textContent = alarms.length ? `Showing ${rows.length} of ${plural(alarms.length, 'alarm')}.` : '';
  }

  /* ---------- Start ---------- */

  function warn(text) {
    $('warning').replaceChildren(Icons.el('alert'), text);
    $('warning').hidden = false;
  }

  async function start() {
    Icons.hydrate();
    document.title = `${CONFIG.buildingName} Fire Alarm Tracker`;

    try {
      const response = await fetch('data/alarms.csv', { cache: 'no-cache' });
      if (!response.ok) throw new Error(response.status);
      const parsed = Model.parseCsv(await response.text(), { timezone: tz, now: now() });
      alarms = parsed.alarms;
      if (parsed.warnings.length) {
        const list = parsed.warnings.slice(0, 5).map(w => `line ${w.line}: ${w.reason}`).join('; ');
        warn(`Skipped ${plural(parsed.warnings.length, 'unreadable log row')} (${list}).`);
      }
    } catch {
      // Without data every number would be fiction, so show none.
      $('timer').textContent = 'Signal lost';
      $('ticker').textContent = 'We have lost contact with the log.';
      warn('Couldn’t load the alarm log. Refresh to try again. Opening the file directly? Use a local server (see the README).');
      return;
    }

    // Each section renders on its own, so one failure can't blank the rest.
    const safe = fn => () => {
      try { fn(); } catch (error) { console.error(`${fn.name} failed:`, error); }
    };
    test = Model.backtest(alarms, now(), CONFIG);
    [renderClock, renderForecast, renderBacktest, renderStats, renderCharts, renderAchievements, renderLog]
      .forEach(fn => safe(fn)());
    loadVisitors();

    $('search').addEventListener('input', safe(renderLog));
    setInterval(safe(renderClock), 1000);
    setInterval(safe(renderForecast), 60000);
    let width = innerWidth;
    addEventListener('resize', () => {
      if (innerWidth !== width) { width = innerWidth; safe(renderCharts)(); }
    });
    document.fonts.ready.then(safe(renderCharts));
  }

  start();
})();
