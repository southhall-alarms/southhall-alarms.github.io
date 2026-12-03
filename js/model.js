/* CSV parsing, statistics and the prediction model. Pure functions, no DOM.
   Times are epoch milliseconds; durations in the model are days. */
const Model = (() => {
  const HOUR = 3600e3;
  const DAY = 24 * HOUR;
  const HEADER = ['date', 'time', 'duration_min', 'cause', 'location', 'temp_f', 'notes'];

  /* ---------- Time zone ---------- */

  const zones = {};

  // Wall-clock parts of an instant. Cached per UTC hour, which is safe for any
  // zone whose offset is a whole number of hours (Indianapolis is).
  function local(t, tz) {
    const zone = zones[tz] || (zones[tz] = {
      cache: new Map(),
      format: new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit'
      })
    });
    const key = Math.floor(t / HOUR);
    let parts = zone.cache.get(key);
    if (!parts) {
      const p = {};
      for (const { type, value } of zone.format.formatToParts(key * HOUR)) p[type] = value;
      const date = `${p.year}-${p.month}-${p.day}`;
      parts = { date, hour: Number(p.hour), dow: new Date(`${date}T00:00:00Z`).getUTCDay() };
      zone.cache.set(key, parts);
    }
    return parts;
  }

  // Wall-clock date and "HH:MM" in tz -> epoch ms.
  function zonedToUtc(date, time, tz) {
    const wall = Date.parse(`${date}T${time}:00Z`);
    const offsetAt = t => {
      const p = local(t, tz);
      return Date.parse(`${p.date}T${String(p.hour).padStart(2, '0')}:00:00Z`) - Math.floor(t / HOUR) * HOUR;
    };
    let t = wall - offsetAt(wall);
    t = wall - offsetAt(t);
    return t;
  }

  const dayNumber = date => Date.parse(`${date}T00:00:00Z`) / DAY;
  const dayString = n => new Date(n * DAY).toISOString().slice(0, 10);
  const addDays = (date, n) => dayString(dayNumber(date) + n);
  const midnight = (date, tz) => zonedToUtc(date, '00:00', tz);

  function isRealDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const t = Date.parse(`${s}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
  }

  /* ---------- CSV ---------- */

  // One line -> cells, or null if the quoting is broken. Records are one line
  // each, so a stray quote can only ever ruin its own row.
  function splitLine(line) {
    const cells = [];
    let i = 0;
    for (;;) {
      let cell = '';
      if (line[i] === '"') {
        i++;
        for (;;) {
          if (i >= line.length) return null;
          if (line[i] === '"' && line[i + 1] === '"') { cell += '"'; i += 2; }
          else if (line[i] === '"') { i++; break; }
          else cell += line[i++];
        }
        if (i < line.length && line[i] !== ',') return null;
      } else {
        while (i < line.length && line[i] !== ',') cell += line[i++];
      }
      cells.push(cell.trim());
      if (i >= line.length) return cells;
      i++;
    }
  }

  // Returns { alarms (oldest first), warnings: [{ line, reason }] }. Never throws.
  function parseCsv(text, { timezone, now = Date.now() }) {
    const alarms = [];
    const warnings = [];
    const seen = new Set();
    const lines = String(text).replace(/^﻿/, '').split(/\r\n|\n|\r/);
    const header = splitLine(lines[0]);
    if (!header || header.join(',').toLowerCase() !== HEADER.join(',')) {
      return { alarms, warnings: [{ line: 1, reason: 'unexpected header' }] };
    }

    const number = (s, min, max) => {
      if (s === '') return null;
      const n = Number(s);
      return /^-?\d+(\.\d+)?$/.test(s) && n >= min && n <= max ? n : NaN;
    };

    lines.forEach((line, i) => {
      if (i === 0 || line.trim() === '') return;
      const skip = reason => warnings.push({ line: i + 1, reason });
      const cells = splitLine(line);
      if (!cells) return skip('broken quotes');
      if (cells.length < 4 || cells.length > HEADER.length) return skip('wrong number of columns');
      const [date, rawTime, duration, cause, location = '', temp = '', notes = ''] = cells;
      if (!isRealDate(date)) return skip('bad date');
      const match = /^(~?)\s*(\d{1,2}):(\d{2})$/.exec(rawTime);
      if (!match || Number(match[2]) > 23 || Number(match[3]) > 59) return skip('bad time');
      const time = `${match[2].padStart(2, '0')}:${match[3]}`;
      const durationMin = number(duration, 0, 1440);
      if (Number.isNaN(durationMin)) return skip('bad duration');
      const tempF = number(temp, -60, 130);
      if (Number.isNaN(tempF)) return skip('bad temperature');
      const t = zonedToUtc(date, time, timezone);
      if (t > now + HOUR) return skip('date is in the future');
      if (seen.has(`${date} ${time}`)) return skip('duplicate alarm');
      seen.add(`${date} ${time}`);
      alarms.push({
        t, date, time, approx: match[1] === '~', durationMin,
        cause: cause || 'Unknown', location, tempF, notes
      });
    });
    alarms.sort((a, b) => a.t - b.t);
    return { alarms, warnings };
  }

  /* ---------- Model ---------- */

  // Circularly smoothed profile with mean 1. Each event adds one unit of
  // Gaussian-kernel mass; the pseudo-count adds flat mass.
  function profile(size, events, pseudo) {
    const weights = new Array(size).fill(pseudo / size);
    for (const { at, sigma } of events) {
      const kernel = weights.map((_, i) => {
        const d = Math.abs(i - at);
        const dist = Math.min(d, size - d);
        return Math.exp(-0.5 * (dist / sigma) ** 2);
      });
      const sum = kernel.reduce((a, b) => a + b, 0);
      kernel.forEach((k, i) => { weights[i] += k / sum; });
    }
    const mean = weights.reduce((a, b) => a + b, 0) / size;
    return mean > 0 ? weights.map(w => w / mean) : new Array(size).fill(1);
  }

  // Start of observation: the tracking date, or the first alarm if earlier.
  function observationStart(alarms, cfg) {
    const start = midnight(cfg.trackingStart, cfg.timezone);
    return alarms.length ? Math.min(start, alarms[0].t) : start;
  }

  // Fit on alarms strictly before `now`. An empty log is treated as "no data",
  // not as proof of silence, so it returns the prior untouched.
  function fit(alarms, now, cfg) {
    const m = cfg.model;
    const tz = cfg.timezone;
    const past = alarms.filter(a => a.t < now);
    const decay = Math.LN2 / m.halfLifeDays;
    let alpha = m.priorAlpha;
    let beta = m.priorBetaDays;
    if (past.length) {
      for (const a of past) alpha += Math.exp(-decay * (now - a.t) / DAY);
      const observed = Math.max(0, (now - observationStart(past, cfg)) / DAY);
      beta += (1 - Math.exp(-decay * observed)) / decay;
    }
    const hours = profile(24, past.map(a => ({
      at: local(a.t, tz).hour, sigma: m.hourSigma * (a.approx ? 2 : 1)
    })), m.shapePseudoCount);
    const days = profile(7, past.map(a => ({ at: local(a.t, tz).dow, sigma: m.daySigma })), m.shapePseudoCount);
    return { alpha, beta, hours, days, count: past.length, tz };
  }

  // Shape-weighted exposure of [from, to), in days.
  function exposure(model, from, to) {
    let total = 0;
    for (let t = from; t < to;) {
      const end = Math.min(to, (Math.floor(t / HOUR) + 1) * HOUR);
      const p = local(t, model.tz);
      total += model.hours[p.hour] * model.days[p.dow] * (end - t) / DAY;
      t = end;
    }
    return total;
  }

  const probFromExposure = (model, lambda) => 1 - (model.beta / (model.beta + lambda)) ** model.alpha;
  const probability = (model, from, to) => probFromExposure(model, exposure(model, from, to));

  // Instant by which the next alarm is q likely to have happened, or null if
  // that's over a year away. Solves 1 - (beta / (beta + L))^alpha = q for L.
  function etaQuantile(model, now, q) {
    const target = model.beta * ((1 - q) ** (-1 / model.alpha) - 1);
    let total = 0;
    for (let t = now; t < now + 365 * DAY;) {
      const end = (Math.floor(t / HOUR) + 1) * HOUR;
      const step = exposure(model, t, end);
      if (total + step >= target) return t + (end - t) * (target - total) / step;
      total += step;
      t = end;
    }
    return null;
  }

  const medianEta = (model, now) => etaQuantile(model, now, 0.5);

  // The full clock hour in the next 7 days most likely to hold the next alarm.
  function likeliestHour(model, now) {
    let best = null;
    const first = Math.ceil(now / HOUR) * HOUR;
    let total = exposure(model, now, first);
    for (let t = first; t < first + 7 * DAY; t += HOUR) {
      const next = total + exposure(model, t, t + HOUR);
      const p = probFromExposure(model, next) - probFromExposure(model, total);
      if (!best || p > best.p + 1e-12) best = { t, p };
      total = next;
    }
    return best;
  }

  // Tonight = 10pm-6am. After 10pm or before 6am it is whatever is left of it.
  function tonight(now, tz) {
    const p = local(now, tz);
    const evening = p.hour < 6 ? addDays(p.date, -1) : p.date;
    return {
      from: Math.max(now, zonedToUtc(evening, '22:00', tz)),
      to: zonedToUtc(addDays(evening, 1), '06:00', tz)
    };
  }

  function predict(alarms, now, cfg) {
    const tz = cfg.timezone;
    const model = fit(alarms, now, cfg);
    const night = tonight(now, tz);
    const today = local(now, tz).date;
    const days = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(today, i);
      const from = i === 0 ? now : midnight(date, tz);
      days.push({ date, p: probability(model, from, midnight(addDays(date, 1), tz)) });
    }
    return {
      model,
      p24: probability(model, now, now + DAY),
      tonight: probability(model, night.from, night.to),
      days,
      median: medianEta(model, now),
      // The middle half of the outcomes: 25% before early, 25% after late.
      window: { early: etaQuantile(model, now, 0.25), late: etaQuantile(model, now, 0.75) },
      // With an empty log every hour ties, so there is no honest answer.
      likeliest: model.count ? likeliestHour(model, now) : null,
      within: hours => probability(model, now, now + hours * HOUR)
    };
  }

  // One forecast per finished local day, fitted only on what came before it.
  // The baseline is a constant rate with the same prior and no decay or shape.
  function backtest(alarms, now, cfg) {
    const m = cfg.model;
    const tz = cfg.timezone;
    if (!alarms.length) return null;
    const start = observationStart(alarms, cfg);
    const startDate = local(start, tz).date;
    const today = local(now, tz).date;
    const alarmDates = new Set(alarms.map(a => a.date));
    let n = 0, modelSum = 0, baseSum = 0;
    for (let date = addDays(startDate, m.backtestWarmupDays); date < today; date = addDays(date, 1)) {
      const from = midnight(date, tz);
      const to = midnight(addDays(date, 1), tz);
      const model = fit(alarms, from, cfg);
      const rate = (m.priorAlpha + model.count) / (m.priorBetaDays + (from - start) / DAY);
      const hit = alarmDates.has(date) ? 1 : 0;
      modelSum += (probability(model, from, to) - hit) ** 2;
      baseSum += (1 - Math.exp(-rate * (to - from) / DAY) - hit) ** 2;
      n++;
    }
    if (n < m.backtestMinDays) return null;
    const brier = modelSum / n;
    const baseline = baseSum / n;
    return { days: n, brier, baseline, skill: baseline > 0 ? 1 - brier / baseline : 0 };
  }

  function confidence(count, test, cfg) {
    const m = cfg.model;
    if (!test || count < m.mediumAlarms || test.skill <= 0) return 'low';
    return count >= m.highAlarms && test.skill >= m.highSkill ? 'high' : 'medium';
  }

  const clamp = p => Math.min(0.99, Math.max(0.01, p));

  function firecon(p, thresholds) {
    const [a, b, c, d] = thresholds;
    if (p < a) return 5;
    if (p < b) return 4;
    if (p < c) return 3;
    return p <= d ? 2 : 1;
  }

  /* ---------- Statistics ---------- */

  function stats(alarms, now, cfg) {
    const tz = cfg.timezone;
    const gaps = alarms.slice(1).map((a, i) => ({ from: alarms[i], to: a, days: (a.t - alarms[i].t) / DAY }));
    const last = alarms[alarms.length - 1];
    const current = last ? Math.max(0, (now - last.t) / DAY) : null;
    const temps = alarms.filter(a => a.tempF !== null).map(a => a.tempF);
    const month = local(now, tz).date.slice(0, 7);
    return {
      total: alarms.length,
      last: last || null,
      current,
      longest: last ? Math.max(current, ...gaps.map(g => g.days)) : null,
      thisMonth: alarms.filter(a => a.date.startsWith(month)).length,
      night: alarms.filter(a => Number(a.time.slice(0, 2)) < 6).length,
      averageGap: gaps.length ? gaps.reduce((s, g) => s + g.days, 0) / gaps.length : null,
      coldest: temps.length ? Math.min(...temps) : null,
      gaps
    };
  }

  // Monday-based weeks from the semester start to now (or the semester's end).
  // Monday-based weeks from the semester start to now (or the semester's end),
  // each with the model's expected count, fitted only on earlier weeks.
  function weekly(alarms, now, cfg) {
    const tz = cfg.timezone;
    const monday = date => {
      const n = dayNumber(date);
      return n - (new Date(n * DAY).getUTCDay() + 6) % 7;
    };
    const today = local(now, tz).date;
    const { start, end } = cfg.semester;
    const lastDate = today > end ? end : today < start ? start : today;
    const weeks = [];
    for (let n = monday(start); n <= monday(lastDate); n += 7) {
      const from = midnight(dayString(n), tz);
      const to = Math.min(now, midnight(dayString(n + 7), tz));
      const model = fit(alarms, from, cfg);
      weeks.push({
        start: dayString(n),
        end: dayString(n + 6),
        count: alarms.filter(a => monday(a.date) === n).length,
        expected: to > from ? model.alpha / model.beta * exposure(model, from, to) : 0,
        current: n === monday(today)
      });
    }
    return weeks;
  }

  // P(N = k) for k = 0..max over a window of exposure lambda: the Gamma-Poisson
  // mixture, which is a negative binomial. The last entry is P(N >= max).
  function countDistribution(model, lambda, max) {
    const q = model.beta / (model.beta + lambda);
    const out = [q ** model.alpha];
    for (let k = 1; k < max; k++) out.push(out[k - 1] * (model.alpha + k - 1) / k * (1 - q));
    out.push(Math.max(0, 1 - out.reduce((a, b) => a + b, 0)));
    return out;
  }

  // Each achievement has levels; reaching tiers[i] earns level i + 1.
  function achievements(alarms, now, cfg) {
    const s = stats(alarms, now, cfg);
    const hour = a => Number(a.time.slice(0, 2));
    const dow = a => new Date(`${a.date}T00:00:00Z`).getUTCDay();
    const perDate = {};
    for (const a of alarms) perDate[a.date] = (perDate[a.date] || 0) + 1;
    const mostInWeek = Math.max(0, ...alarms.map(a =>
      alarms.filter(b => b.t >= a.t && b.t - a.t <= 7 * DAY).length));
    const count = test => alarms.filter(test).length;
    const weekend = new Set(alarms.map(dow).filter(d => d === 0 || d === 6)).size;
    const inFinals = a => cfg.finals.some(f => a.date >= f.start && a.date <= f.end);
    const noTemps = s.coldest === null ? 'No temperatures logged yet' : '';

    return [
      ['clock', '3am Special', 'Alarms between 3:00 and 3:59am', count(a => hour(a) === 3), [1, 3, 5]],
      ['film', 'Double Feature', 'Most alarms in a single day', Math.max(0, ...Object.values(perDate)), [2, 3]],
      ['tophat', 'Hat Trick', 'Most alarms within 7 days', mostInWeek, [3, 4, 5]],
      ['snowflake', 'Hypothermia Speedrun', 'Evacuations below 32°F', count(a => a.tempF !== null && a.tempF < 32), [1, 3, 5], noTemps],
      ['popcorn', 'Popcorn Repeat Offender', 'Popcorn-related alarms', count(a => /popcorn/i.test(a.cause)), [2, 5, 10]],
      ['leaf', 'Peace Era', 'Longest silence, in days', Math.floor(s.longest || 0), [14, 30, 60]],
      ['sun', 'Weekend Warrior', 'An alarm on a Saturday and on a Sunday', weekend, [2]],
      ['book', 'Finals Week Special', 'Alarms during finals week', count(inFinals), [1, 2, 3]],
      ['moonstar', 'Night Shift', 'Alarms between midnight and 6am', s.night, [5, 10, 20]],
      ['grid', 'Full Set', 'Weekdays that have had an alarm', new Set(alarms.map(dow)).size, [7]]
    ].map(([icon, name, desc, have, tiers, note]) => {
      const level = tiers.filter(t => have >= t).length;
      const next = tiers[level];
      return {
        icon, name, desc, have, tiers, level, maxLevel: tiers.length, unlocked: level > 0,
        progress: next === undefined ? 1 : have / next,
        hint: note || (next === undefined ? 'Max level' : `${have} of ${next} for level ${level + 1}`)
      };
    });
  }

  return {
    HOUR, DAY, parseCsv, local, zonedToUtc, dayNumber, addDays, fit, exposure, probability,
    predict, medianEta, etaQuantile, tonight, countDistribution, backtest, confidence, clamp, firecon, stats, weekly, achievements
  };
})();

if (typeof module !== 'undefined') module.exports = Model;
