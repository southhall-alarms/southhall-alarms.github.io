/* The patterns charts: alarms by hour, the calendar, alarms by night
   and the 72-hour outlook. Data prep is pure (and tested);
   drawing is plain SVG/HTML, and text only ever goes in via textContent. */
const Viz = (() => {
  const M = typeof Model !== 'undefined' ? Model : require('./model.js');
  const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const dowOf = date => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7; // Mon = 0

  /* ---------- Data ---------- */

  // Minutes after midnight for each alarm with a known time, with its date and approx flag.
  const clockPoints = alarms => alarms.filter(a => a.time).map(a => {
    const [h, m] = a.time.split(':').map(Number);
    return { date: a.date, time: a.time, minutes: h * 60 + m, approx: a.approx };
  });

  // Alarms before 7am belong to the night before: 2am Monday is "Sunday night".
  const MORNING = 7;
  const nightOf = a => (a.time && Number(a.time.slice(0, 2)) < MORNING ? M.addDays(a.date, -1) : a.date);

  // Alarm counts by night of the week, Monday..Sunday.
  function weekdayCounts(alarms) {
    const counts = new Array(7).fill(0);
    for (const a of alarms) counts[dowOf(nightOf(a))]++;
    return counts;
  }

  // Days of [from, to) (epoch ms) that fall inside the configured breaks.
  function breakOverlap(from, to, cfg) {
    const tz = cfg.timezone;
    let days = 0, name = null;
    for (const b of cfg.breaks || []) {
      const start = M.zonedToUtc(b.start, '00:00', tz);
      const end = M.zonedToUtc(M.addDays(b.end, 1), '00:00', tz);
      const overlap = Math.min(to, end) - Math.max(from, start);
      if (overlap > 0) { days += overlap / M.DAY; name = name || b.name; }
    }
    return { days, name };
  }

  // Whole Monday-to-Sunday weeks covering trackingStart..semester end (or today).
  function calendar(alarms, now, cfg) {
    const today = M.local(now, cfg.timezone).date;
    const first = cfg.trackingStart;
    const last = cfg.semester.end > today ? cfg.semester.end : today;
    const perDay = {};
    for (const a of alarms) perDay[a.date] = (perDay[a.date] || 0) + 1;
    const inRange = (date, list) => (list || []).find(r => date >= r.start && date <= r.end);
    const days = [];
    const start = M.addDays(first, -dowOf(first));
    const end = M.addDays(last, 6 - dowOf(last));
    for (let date = start; date <= end; date = M.addDays(date, 1)) {
      days.push({
        date,
        count: perDay[date] || 0,
        tracked: date >= first && date <= last,
        future: date > today,
        today: date === today,
        away: inRange(date, cfg.breaks)?.name || null,
        finals: !!inRange(date, cfg.finals)
      });
    }
    return days;
  }

  /* ---------- Drawing helpers ---------- */

  const svg = (tag, attrs, text) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  };

  // One tooltip per chart box. target(node, lines) wires hover, focus and tap.
  function tooltips(box) {
    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.hidden = true;
    const show = (node, [title, ...lines]) => {
      tip.replaceChildren(Object.assign(document.createElement('b'), { textContent: title }),
        ...lines.map(text => Object.assign(document.createElement('span'), { textContent: text })));
      tip.hidden = false;
      const b = box.getBoundingClientRect();
      const r = node.getBoundingClientRect();
      const x = r.left - b.left + r.width / 2 - tip.offsetWidth / 2;
      tip.style.left = `${Math.min(b.width - tip.offsetWidth - 4, Math.max(4, x))}px`;
      tip.style.top = `${Math.max(0, r.top - b.top - tip.offsetHeight - 8)}px`;
    };
    const hide = () => { tip.hidden = true; };
    const target = (node, lines) => {
      node.setAttribute('tabindex', '0');
      node.setAttribute('aria-label', lines.join('. '));
      for (const type of ['pointerenter', 'focus', 'click']) node.addEventListener(type, () => show(node, lines));
      node.addEventListener('pointerleave', hide);
      node.addEventListener('blur', hide);
    };
    return { tip, target };
  }

  const timeLabel = minutes => {
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return `${h % 12 || 12}:${String(m).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`;
  };

  /* ---------- Alarms by hour ---------- */

  const hourName = h => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;

  // A plain column chart: one column per hour of the day, midnight first.
  function hours(box, alarms, fmtDate) {
    const points = clockPoints(alarms);
    const byHour = Array.from({ length: 24 }, () => []);
    points.forEach(p => byHour[Math.floor(p.minutes / 60)].push(p));
    const max = Math.max(1, ...byHour.map(list => list.length));
    const { tip, target } = tooltips(box);

    const cols = document.createElement('div');
    cols.className = 'hours';
    byHour.forEach((list, h) => {
      const col = document.createElement('div');
      col.className = 'hour';
      if (list.length) col.append(Object.assign(document.createElement('b'), { textContent: list.length }));
      const bar = document.createElement('i');
      bar.style.height = `${(list.length / max) * 100}%`;
      col.append(bar);
      target(col, [`${hourName(h)}–${hourName((h + 1) % 24)}`,
        `${list.length} alarm${list.length === 1 ? '' : 's'}`,
        ...list.map(p => `${fmtDate(p.date)}, ${p.approx ? 'about ' : ''}${timeLabel(p.minutes)}`)]);
      cols.append(col);
    });

    const axis = document.createElement('div');
    axis.className = 'hours-axis';
    axis.setAttribute('aria-hidden', 'true');
    for (let h = 0; h < 24; h++) axis.append(Object.assign(document.createElement('span'), { textContent: h % 3 ? '' : hourName(h) }));

    const night = points.filter(p => p.minutes < 360).length;
    const caption = document.createElement('p');
    caption.className = 'hours-caption';
    caption.append(Object.assign(document.createElement('b'), { textContent: `${night} of ${points.length}` }),
      ' alarms went off between midnight and 6am.');
    const unknown = alarms.length - points.length;
    if (unknown) caption.append(` ${unknown} more with an unknown time ${unknown === 1 ? 'is' : 'are'} not shown.`);
    box.replaceChildren(cols, axis, caption, tip);
  }

  /* ---------- Calendar heatmap ---------- */

  function heatmap(box, days, fmtDate, fmtMonth) {
    const { tip, target } = tooltips(box);
    const grid = document.createElement('div');
    grid.className = 'cal';
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', 'Calendar of alarm days');
    for (const name of WEEKDAYS) grid.append(Object.assign(document.createElement('span'), { className: 'cal-head', textContent: name.slice(0, 2) }));
    let month = null;
    for (const d of days) {
      const cell = document.createElement('span');
      const cls = ['cal-day'];
      if (!d.tracked) cls.push('out');
      else if (d.future) cls.push('future');
      if (d.count) cls.push(d.count > 1 ? 'hit2' : 'hit');
      if (d.away) cls.push('away');
      if (d.finals) cls.push('finals');
      if (d.today) cls.push('today');
      cell.className = cls.join(' ');
      const dayNum = Number(d.date.slice(8));
      const label = d.date.slice(5, 7) !== month && d.tracked ? fmtMonth(d.date) : '';
      if (d.tracked) month = d.date.slice(5, 7);
      cell.append(Object.assign(document.createElement('span'), { className: 'cal-num', textContent: label ? `${label} ${dayNum}` : dayNum }));
      if (d.count > 1) cell.append(Object.assign(document.createElement('b'), { className: 'cal-count', textContent: `×${d.count}` }));
      if (d.tracked) {
        target(cell, [fmtDate(d.date),
          d.future ? 'Not yet' : d.count ? `${d.count} alarm${d.count > 1 ? 's' : ''}` : 'Quiet',
          ...(d.away ? [d.away] : []), ...(d.finals ? ['Finals week'] : [])]);
      } else {
        cell.setAttribute('aria-hidden', 'true');
      }
      grid.append(cell);
    }
    const legend = document.createElement('ul');
    legend.className = 'cal-legend';
    for (const [cls, text] of [['hit', '1 alarm'], ['hit2', '2 alarms'], ['quiet', 'Quiet'], ['away', 'Break'], ['finals', 'Finals']]) {
      const li = document.createElement('li');
      li.append(Object.assign(document.createElement('span'), { className: `swatch ${cls}` }), text);
      legend.append(li);
    }
    box.replaceChildren(grid, legend, tip);
  }

  /* ---------- Forecast data ---------- */

  // Chance of an alarm in each of the next `n` clock hours, starting with the
  // hour that is under way. Each entry: { t, hour, date, p }.
  function hourlyRisk(alarms, now, cfg, n = 72) {
    const HOUR = M.HOUR;
    const model = M.fit(alarms, now, cfg);
    const out = [];
    let from = now;
    for (let i = 0; i < n; i++) {
      const to = (Math.floor(from / HOUR) + 1) * HOUR;
      const local = M.local(from, cfg.timezone);
      out.push({ t: from, hour: local.hour, date: local.date, p: M.probability(model, from, to) });
      from = to;
    }
    return out;
  }

  /* ---------- Next 72 hours ---------- */

  // One bar per hour, nights (10pm-6am) shaded, the riskiest hour labelled.
  function hourly(box, hours, { fmtHour, fmtDay }) {
    const width = Math.max(280, box.clientWidth);
    const left = 34, right = 8, top = 26, plot = 150, height = top + plot + 44;
    const n = hours.length;
    const slot = (width - left - right) / n;
    const max = Math.max(0.01, ...hours.map(h => h.p));
    const step = max > 0.04 ? 0.02 : max > 0.02 ? 0.01 : 0.005;
    const yMax = Math.ceil(max * 1.15 / step) * step;
    const y = p => top + plot - plot * p / yMax;
    const root = svg('svg', { width, height, role: 'group', 'aria-label': 'Chance of an alarm in each of the next 72 hours' });

    // Night bands first, so everything else sits on top.
    let start = null;
    hours.forEach((h, i) => {
      const night = h.hour >= 22 || h.hour < 6;
      if (night && start === null) start = i;
      if ((!night || i === n - 1) && start !== null) {
        const end = night ? i + 1 : i;
        root.append(svg('rect', { class: 'night-band', x: left + start * slot, y: top - 6, width: (end - start) * slot, height: plot + 6, rx: 6 }));
        start = null;
      }
    });
    for (let v = 0; v <= yMax + step / 2; v += step) {
      root.append(svg('line', { class: 'grid', x1: left, x2: width - right, y1: y(v), y2: y(v) }));
      root.append(svg('text', { class: 'tick', x: left - 6, y: y(v) + 4 }, `${Math.round(v * 1000) / 10}%`));
    }

    const { tip, target } = tooltips(box);
    const peak = hours.reduce((best, h, i) => (h.p > hours[best].p ? i : best), 0);
    hours.forEach((h, i) => {
      const bar = svg('rect', {
        class: `hour-bar${i === peak ? ' peak' : ''}`, x: left + i * slot + 0.75, y: y(h.p),
        width: Math.max(1, slot - 1.5), height: Math.max(1, top + plot - y(h.p)), rx: Math.min(3, slot / 3)
      });
      target(bar, [`${fmtDay(h.t)}, ${fmtHour(h.t)}`, `${(h.p * 100).toFixed(1)}% chance in this hour`]);
      root.append(bar);
      // Day labels at each local midnight; hour labels at 6am / noon / 6pm,
      // or only noon when the chart is narrow.
      const x = left + i * slot;
      if (h.hour === 0) {
        root.append(svg('line', { class: 'day-line', x1: x, x2: x, y1: top - 6, y2: top + plot + 30 }));
        root.append(svg('text', { class: 'day-label', x: x + 4, y: top + plot + 38 }, fmtDay(h.t)));
      } else if (h.hour % (slot * 6 >= 48 ? 6 : 12) === 0) {
        root.append(svg('text', { class: 'axis', x: x + slot / 2, y: top + plot + 16 }, h.hour === 12 ? 'noon' : fmtHour(h.t).replace(':00', '').replace(' ', '').toLowerCase()));
      }
    });
    const now = svg('text', { class: 'now-label', x: left + 2, y: top - 10 }, 'Now');
    root.append(now);
    const px = Math.min(width - right - 60, Math.max(left + 60, left + peak * slot + slot / 2));
    root.append(svg('text', { class: 'mark', x: px, y: Math.max(12, y(hours[peak].p) - 8) },
      `Riskiest: ${fmtHour(hours[peak].t)}`));
    box.replaceChildren(root, tip);
  }

  /* ---------- By night of the week ---------- */

  const NIGHTS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  function weekdays(box, counts) {
    const max = Math.max(1, ...counts);
    const list = document.createElement('ol');
    list.className = 'bars';
    counts.forEach((n, i) => {
      const fill = document.createElement('i');
      fill.style.width = `${(n / max) * 100}%`;
      const meter = Object.assign(document.createElement('span'), { className: 'meter' });
      meter.append(fill);
      meter.setAttribute('aria-hidden', 'true');
      const li = document.createElement('li');
      li.setAttribute('aria-label', `${NIGHTS[i]} night: ${n} alarm${n === 1 ? '' : 's'}`);
      li.append(Object.assign(document.createElement('span'), { textContent: WEEKDAYS[i] }), meter,
        Object.assign(document.createElement('b'), { textContent: n }));
      list.append(li);
    });
    box.replaceChildren(list);
  }


  return {
    WEEKDAYS, MORNING, nightOf, clockPoints, weekdayCounts, breakOverlap, calendar, hourlyRisk,
    hours, heatmap, hourly, weekdays
  };
})();

if (typeof module !== 'undefined') module.exports = Viz;
