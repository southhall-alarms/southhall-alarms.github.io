/* Visitor stats from GoatCounter's public counter (no API key needed).
   Ranges are [start, end): end=Dec 4 means "through Dec 3". */
(async () => {
  Icons.hydrate();
  const $ = id => document.getElementById(id);
  const code = CONFIG.goatcounterCode;
  const since = CONFIG.analyticsSince;
  const today = Model.local(Date.now(), CONFIG.timezone).date;
  const MAX_DAYS = 30;
  const PAGES = [['Main page', '/'], ['The math', '/math.html'], ['This page', '/visitors.html']];
  const shortDate = (() => {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
    return date => f.format(Date.parse(`${date}T00:00:00Z`));
  })();
  const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

  function card(icon, color, value, label) {
    const li = document.createElement('li');
    li.className = 'card';
    const v = Object.assign(document.createElement('div'), { className: 'value', textContent: value });
    const l = Object.assign(document.createElement('div'), { className: 'label', textContent: label });
    li.append(Icons.el(icon, `stat-icon ${color}`), v, l);
    return li;
  }

  function fail(text) {
    $('warning').replaceChildren(Icons.el('alert'), text);
    $('warning').hidden = false;
    $('totals').replaceChildren(card('eye', 'orange', '—', 'Visitors'));
    $('daily').replaceChildren(Object.assign(document.createElement('p'), { className: 'empty', textContent: 'No data to chart.' }));
  }

  if (!/^[a-z0-9-]+$/i.test(code) || !since) return fail('Analytics are off: there is no GoatCounter code in js/config.js.');

  async function count(path, start, end) {
    const query = new URLSearchParams({ start });
    if (end) query.set('end', end);
    const response = await fetch(`https://${code}.goatcounter.com/counter/${encodeURIComponent(path)}.json?${query}`);
    if (response.status === 404) return 0; // a page nobody has visited yet
    if (!response.ok) throw new Error(response.status);
    const { count: n } = await response.json();
    return Number(String(n).replace(/\D/g, '')) || 0;
  }

  // Days from the later of the analytics start and 30 days ago, through today.
  const first = Model.addDays(today, -(MAX_DAYS - 1)) > since ? Model.addDays(today, -(MAX_DAYS - 1)) : since;
  const days = [];
  for (let d = first; d <= today; d = Model.addDays(d, 1)) days.push(d);
  const weekStart = Model.addDays(today, -6) > since ? Model.addDays(today, -6) : since;

  let total, week, daily, pages;
  try {
    [total, week, daily, pages] = await Promise.all([
      count('TOTAL', since),
      count('TOTAL', weekStart),
      Promise.all(days.map(d => count('TOTAL', d, Model.addDays(d, 1)))),
      Promise.all(PAGES.map(([, path]) => count(path, since)))
    ]);
  } catch {
    return fail('Couldn’t reach GoatCounter. It may be blocked by an ad blocker, or down. Try again later.');
  }

  const busiest = days.reduce((best, _, i) => (daily[i] > daily[best] ? i : best), 0);
  $('totals').replaceChildren(
    card('eye', 'orange', total.toLocaleString('en-US'), `Visitors since ${shortDate(since)}`),
    card('sun', 'yellow', daily[daily.length - 1].toLocaleString('en-US'), 'Today'),
    card('calendar', 'blue', week.toLocaleString('en-US'), 'Last 7 days'),
    card('trophy', 'red', daily[busiest] ? shortDate(days[busiest]) : '—', 'Busiest day'));

  $('daily-note').textContent = days.length > 1 ? `${shortDate(days[0])} – ${shortDate(today)}` : 'Tracking started today';
  const draw = () => Charts.line($('daily'), {
    label: 'Visitors per day',
    axis: days.map(shortDate),
    integer: true,
    minMax: 4,
    series: [{ name: 'Visitors', cls: 'actual', values: daily }],
    marks: daily[busiest] ? [{ series: 0, index: busiest, text: `Peak: ${daily[busiest]}` }] : [],
    tooltip: i => [shortDate(days[i]), plural(daily[i], 'visitor')]
  });
  draw();
  let width = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; draw(); } });
  document.fonts.ready.then(draw);

  const most = Math.max(1, ...pages);
  $('pages').replaceChildren(...PAGES.map(([name], i) => {
    const li = document.createElement('li');
    const meter = Object.assign(document.createElement('span'), { className: 'meter' });
    meter.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('i');
    fill.style.width = `${(pages[i] / most) * 100}%`;
    meter.append(fill);
    li.append(Object.assign(document.createElement('span'), { textContent: name }), meter,
      Object.assign(document.createElement('b'), { textContent: pages[i].toLocaleString('en-US') }));
    return li;
  }));
})();
