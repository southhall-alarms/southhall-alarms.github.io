/* Rendering. CSV text only ever reaches the page through textContent. */
(() => {
  const tz = CONFIG.timezone;
  const $ = id => document.getElementById(id);
  const now = () => Date.now();

  let alarms = [];

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  const formatter = options => {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, ...options });
    return t => f.format(t);
  };
  const logDate = formatter({ weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const logTime = formatter({ hour: 'numeric', minute: '2-digit' });
  // For plain YYYY-MM-DD strings, which have no zone of their own.
  const plain = options => {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options });
    return date => f.format(Date.parse(`${date}T00:00:00Z`));
  };
  const shortDate = plain({ month: 'short', day: 'numeric' });

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const days = d => (d < 10 ? Math.round(d * 10) / 10 : Math.round(d));

  /* ---------- Hero ---------- */

  function renderSummary() {
    const s = Model.stats(alarms, now(), CONFIG);
    const n = s.total ? Math.floor(s.current) : null;
    $('sign-before').textContent = `${CONFIG.buildingName} has gone`;
    $('days').textContent = n === null ? '—' : n;
    $('sign-after').textContent = `${n === 1 ? 'day' : 'days'} without a fire alarm`;
    $('record').textContent = s.total
      ? `Last alarm: ${logDate(s.last.t)}, ${s.last.approx ? '~' : ''}${logTime(s.last.t)}`
      : 'No alarms logged yet.';
  }

  /* ---------- Stat boxes ---------- */

  function renderStats() {
    const s = Model.stats(alarms, now(), CONFIG);
    const boxes = [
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
      $('weekly').replaceChildren(el('p', { className: 'empty', textContent: 'No alarms to chart yet.' }));
    } else {
      const current = weeks.findIndex(w => w.current);
      const away = weeks.map(w => {
        const from = Model.zonedToUtc(w.start, '00:00', tz);
        return Viz.breakOverlap(from, from + 7 * Model.DAY, CONFIG);
      });
      Charts.line($('weekly'), {
        label: 'Alarms per week',
        axis: weeks.map(w => shortDate(w.start)),
        integer: true,
        minMax: 2,
        series: [{ name: 'Alarms', cls: 'actual', values: weeks.map(w => w.count) }],
        bands: spans(away, (a, i) => a.days >= 3 && a.name),
        marks: current >= 0 ? [{ series: 0, index: current, text: `This week: ${weeks[current].count}` }] : [],
        tooltip: i => [`${shortDate(weeks[i].start)} – ${shortDate(weeks[i].end)}${weeks[i].current ? ' (this week, so far)' : ''}`,
          plural(weeks[i].count, 'alarm'), ...(away[i].days ? [`${away[i].name}: ${plural(Math.round(away[i].days), 'day')}`] : [])]
      });
    }

  }

  // Runs of consecutive indices where name(item) is truthy -> chart bands.
  function spans(items, name) {
    const out = [];
    items.forEach((it, i) => {
      const text = name(it, i);
      const last = out[out.length - 1];
      if (!text) return;
      if (last && last.to === i - 1 && last.text === text) last.to = i;
      else out.push({ from: i, to: i, text });
    });
    return out;
  }



  /* ---------- Patterns ---------- */

  const longDay = plain({ weekday: 'short', month: 'short', day: 'numeric' });
  const monthName = plain({ month: 'short' });

  function renderAlarmClock() {
    Viz.hours($('clock'), alarms, longDay);
  }


  function renderPatterns() {
    const t = now();
    renderAlarmClock();
    $('cal-note').textContent = `${shortDate(CONFIG.trackingStart)} to the end of ${CONFIG.semester.name}`;
    Viz.heatmap($('calendar'), Viz.calendar(alarms, t, CONFIG), longDay, monthName);

    Viz.weekdays($('weekdays'), Viz.weekdayCounts(alarms));
  }

  /* ---------- Log ---------- */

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
        colSpan: 6, textContent: alarms.length ? 'No matching alarms.' : 'No alarms logged yet.'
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
      warn('Couldn’t load the alarm log. Refresh to try again. Opening the file directly? Use a local server (see the README).');
      return;
    }

    // Each section renders on its own, so one failure can't blank the rest.
    const safe = fn => () => {
      try { fn(); } catch (error) { console.error(`${fn.name} failed:`, error); }
    };
    [renderSummary, renderStats, renderCharts, renderPatterns, renderLog]
      .forEach(fn => safe(fn)());
    loadVisitors();
    setInterval(safe(renderSummary), 60000);

    $('search').addEventListener('input', safe(renderLog));
    setInterval(safe(renderPatterns), 10 * 60000);
    let width = innerWidth;
    addEventListener('resize', () => {
      if (innerWidth !== width) { width = innerWidth; safe(renderCharts)(); safe(renderPatterns)(); }
    });
    document.fonts.ready.then(() => { safe(renderCharts)(); safe(renderPatterns)(); });
  }

  start();
})();
