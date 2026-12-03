const test = require('node:test');
const assert = require('node:assert/strict');
const Model = require('../js/model.js');
const CONFIG = require('../js/config.js');

// Synthetic data only. Nothing here is a real alarm.
const tz = CONFIG.timezone;
const HEADER = 'date,time,duration_min,cause,location,temp_f,notes';
const at = (date, time = '12:00') => Model.zonedToUtc(date, time, tz);
const NOW = at('2026-11-20');
const parse = (rows, now = NOW) => Model.parseCsv([HEADER, ...rows].join('\n'), { timezone: tz, now });
const load = (rows, now = NOW) => {
  const { alarms, warnings } = parse(rows, now);
  assert.deepEqual(warnings, []);
  return alarms;
};
const close = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance, `${a} vs ${b}`);

const TWENTY = Array.from({ length: 20 }, (_, i) =>
  `${Model.addDays('2026-08-26', i * 4)},${i % 3 ? '02:15' : '18:40'},,Unknown,,,`);

test('csv: fields, blanks, approximate times and quoting', () => {
  const [a, b] = load([
    '2026-11-01,~3:05,,Burnt popcorn,,,',
    '2026-11-02,14:00,12,"Toast, again",Lobby,-3,"said ""oops"""'
  ]);
  assert.deepEqual([a.time, a.approx, a.durationMin, a.tempF, a.location, a.notes], ['03:05', true, null, null, '', '']);
  assert.deepEqual([b.approx, b.durationMin, b.cause, b.tempF, b.notes], [false, 12, 'Toast, again', -3, 'said "oops"']);
});

test('csv: BOM, CRLF, unsorted rows and an empty log', () => {
  const { alarms, warnings } = Model.parseCsv(
    `﻿${HEADER}\r\n2026-11-02,10:00,,B,,,\r\n2026-11-01,10:00,,A,,,\r\n`, { timezone: tz, now: NOW });
  assert.deepEqual(alarms.map(a => a.cause), ['A', 'B']);
  assert.deepEqual(warnings, []);
  assert.deepEqual(parse([]), { alarms: [], warnings: [] });
});

test('csv: malformed rows are skipped and reported, good neighbours survive', () => {
  const { alarms, warnings } = parse([
    '2026-11-01,10:00,,Good,,,',
    '2026-02-30,10:00,,x,,,',
    '2026-11-02,25:00,,x,,,',
    '2026-11-02,10:00,,"x,,,',
    '2026-11-02,10:00,,x,,,a,b',
    '2026-11-02,10:00,,x,,warm,',
    '2026-11-02,10:00,ages,x,,,',
    '2026-12-25,10:00,,x,,,',
    '2026-11-01,~10:00,,x,,,',
    'garbage',
    '2026-11-03,10:00,,Also good,,,'
  ]);
  assert.deepEqual(alarms.map(a => a.cause), ['Good', 'Also good']);
  assert.deepEqual(warnings.map(w => w.line), [3, 4, 5, 6, 7, 8, 9, 10, 11]);
  for (const text of ['', 'nope', '"', '\n\n']) {
    const r = Model.parseCsv(text, { timezone: tz, now: NOW });
    assert.equal(r.alarms.length, 0);
    assert.equal(r.warnings.length, 1);
  }
});

test('time zone: Indianapolis offsets on both sides of the DST change', () => {
  assert.equal(at('2026-07-01'), Date.parse('2026-07-01T16:00:00Z'));
  assert.equal(at('2026-12-01'), Date.parse('2026-12-01T17:00:00Z'));
  assert.equal(at('2026-11-01', '00:30'), Date.parse('2026-11-01T04:30:00Z'));
  assert.equal(at('2026-11-01', '03:00'), Date.parse('2026-11-01T08:00:00Z'));
  assert.deepEqual(Model.local(Date.parse('2026-11-01T04:30:00Z'), tz), { date: '2026-11-01', hour: 0, dow: 0 });
});

test('model: probabilities stay in [0,1] and grow with the window', () => {
  const model = Model.fit(load(TWENTY), NOW, CONFIG);
  let previous = 0;
  for (let h = 1; h <= 60 * 24; h += 7) {
    const p = Model.probability(model, NOW, NOW + h * Model.HOUR);
    assert.ok(p > previous && p <= 1);
    previous = p;
  }
  assert.equal(Model.probability(model, NOW, NOW), 0);
});

test('model: profiles average 1 and the predictive formula holds', () => {
  const model = Model.fit(load(TWENTY), NOW, CONFIG);
  const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
  close(mean(model.hours), 1);
  close(mean(model.days), 1);
  assert.ok(model.hours[2] > model.hours[10], '2am alarms should raise 2am');
  const exposure = Model.exposure(model, NOW, NOW + 5 * Model.DAY);
  close(Model.probability(model, NOW, NOW + 5 * Model.DAY), 1 - (model.beta / (model.beta + exposure)) ** model.alpha);
  close(Model.probability(model, NOW, Model.medianEta(model, NOW)), 0.5, 1e-6);
  for (const q of [0.25, 0.75]) close(Model.probability(model, NOW, Model.etaQuantile(model, NOW, q)), q, 1e-6);
  const { window, median } = Model.predict(load(TWENTY), NOW, CONFIG);
  assert.ok(NOW < window.early && window.early < median && median < window.late);
});

test('model: recent alarms matter more than old ones', () => {
  const recent = load(Array.from({ length: 6 }, (_, i) => `${Model.addDays('2026-11-10', i)},12:00,,x,,,`));
  const old = load(Array.from({ length: 6 }, (_, i) => `${Model.addDays('2026-09-01', i)},12:00,,x,,,`));
  assert.ok(Model.predict(recent, NOW, CONFIG).p24 > Model.predict(old, NOW, CONFIG).p24);
});

test('backtest: each forecast sees only the past', () => {
  const alarms = load(TWENTY);
  const result = Model.backtest(alarms, NOW, CONFIG);
  assert.ok(result.days > 60);
  for (const score of [result.brier, result.baseline]) assert.ok(score > 0 && score < 1);
  close(result.skill, 1 - result.brier / result.baseline);
  const cutoff = at('2026-10-20');
  const before = alarms.filter(a => a.t < cutoff);
  assert.deepEqual(Model.fit(alarms, cutoff, CONFIG), Model.fit(before, cutoff, CONFIG));
  assert.deepEqual(Model.backtest(alarms, cutoff, CONFIG), Model.backtest(before, cutoff, CONFIG));
});

test('edge: no alarms', () => {
  const p = Model.predict([], NOW, CONFIG);
  const { priorAlpha: a, priorBetaDays: b } = CONFIG.model;
  close(p.p24, 1 - (b / (b + 1)) ** a);
  assert.equal(p.likeliest, null);
  assert.equal(Model.backtest([], NOW, CONFIG), null);
  assert.equal(Model.confidence(0, null, CONFIG), 'low');
  const s = Model.stats([], NOW, CONFIG);
  assert.deepEqual([s.total, s.current, s.longest, s.averageGap, s.coldest], [0, null, null, null, null]);
  assert.ok(Model.achievements([], NOW, CONFIG).every(x => !x.unlocked));
  assert.ok(Model.weekly([], NOW, CONFIG).every(w => w.count === 0));
});

test('edge: one alarm', () => {
  const alarms = load(['2026-11-10,12:00,,x,,,']);
  const s = Model.stats(alarms, NOW, CONFIG);
  assert.deepEqual([s.gaps.length, s.averageGap, s.current, s.longest], [0, null, 10, 10]);
  const p = Model.predict(alarms, NOW, CONFIG);
  assert.ok(p.p24 > 0 && p.p24 < 1 && p.likeliest && p.median > NOW && p.days.length === 7);
  assert.equal(Model.confidence(1, Model.backtest(alarms, NOW, CONFIG), CONFIG), 'low');
});

test('edge: an alarm today means day zero', () => {
  const s = Model.stats(load(['2026-11-01,12:00,,x,,,', '2026-11-20,10:00,,x,,,']), NOW, CONFIG);
  assert.equal(Math.floor(s.current), 0);
  assert.equal(Math.floor(s.longest), 18);
});

test('FIRE-CON thresholds and clamping', () => {
  const level = p => Model.firecon(p, CONFIG.fireconThresholds);
  assert.deepEqual([0.0999, 0.1, 0.25, 0.45, 0.65, 0.651].map(level), [5, 4, 3, 2, 2, 1]);
  assert.deepEqual([0, 0.5, 1].map(Model.clamp), [0.01, 0.5, 0.99]);
});

test('tonight is 10pm to 6am, or what is left of it', () => {
  const night = (date, time) => Model.tonight(at(date, time), tz);
  assert.deepEqual(night('2026-11-20', '15:00'), { from: at('2026-11-20', '22:00'), to: at('2026-11-21', '06:00') });
  assert.deepEqual(night('2026-11-20', '23:00'), { from: at('2026-11-20', '23:00'), to: at('2026-11-21', '06:00') });
  assert.deepEqual(night('2026-11-21', '02:00'), { from: at('2026-11-21', '02:00'), to: at('2026-11-21', '06:00') });
});

test('weekly buckets run Monday to Sunday', () => {
  const weeks = Model.weekly(load(['2026-08-24,00:10,,x,,,', '2026-08-30,23:50,,x,,,', '2026-11-16,09:00,,x,,,']), NOW, CONFIG);
  assert.deepEqual([weeks.length, weeks[0].count, weeks[0].end], [13, 2, '2026-08-30']);
  const current = weeks.filter(w => w.current);
  assert.deepEqual(current.map(w => [w.start, w.end, w.count]), [['2026-11-16', '2026-11-22', 1]]);
  assert.ok(weeks.every(w => w.expected > 0 && Number.isFinite(w.expected)));
});

test('weekly expected counts use only earlier alarms', () => {
  const base = ['2026-08-24,00:10,,x,,,', '2026-09-20,10:00,,x,,,'];
  const a = Model.weekly(load(base), NOW, CONFIG);
  const b = Model.weekly(load([...base, '2026-11-17,10:00,,x,,,']), NOW, CONFIG);
  const before = w => w.start < '2026-11-16';
  assert.deepEqual(a.filter(before).map(w => w.expected), b.filter(before).map(w => w.expected));
});

test('count distribution sums to 1 and matches P(N=0)', () => {
  const model = Model.fit(load(TWENTY), NOW, CONFIG);
  const lambda = Model.exposure(model, NOW, NOW + 7 * Model.DAY);
  const dist = Model.countDistribution(model, lambda, 5);
  assert.equal(dist.length, 6);
  close(dist.reduce((a, b) => a + b, 0), 1);
  close(dist[0], 1 - Model.probability(model, NOW, NOW + 7 * Model.DAY));
  assert.ok(dist.every(q => q >= 0));
});

test('achievements level up at each tier', () => {
  const end = at('2026-12-20');
  const night = n => Array.from({ length: n }, (_, i) => `${Model.addDays('2026-09-01', i * 3)},01:00,,x,,,`);
  const shift = n => Model.achievements(load(night(n), end), end, CONFIG).find(a => a.name === 'Night Shift');
  assert.deepEqual([4, 5, 10, 20].map(n => shift(n).level), [0, 1, 2, 3]);
  assert.equal(shift(7).hint, '7 of 10 for level 2');
  assert.equal(shift(20).hint, 'Max level');
  close(shift(7).progress, 0.7);
});

test('achievements unlock from the data that earns them', () => {
  const end = at('2026-12-20');
  const cases = {
    '3am Special': ['2026-11-04,03:59,,x,,,'],
    'Double Feature': ['2026-11-04,10:00,,x,,,', '2026-11-04,20:00,,x,,,'],
    'Hat Trick': ['2026-11-03,10:00,,x,,,', '2026-11-05,10:00,,x,,,', '2026-11-10,10:00,,x,,,'],
    'Hypothermia Speedrun': ['2026-11-04,10:00,,x,,31,'],
    'Popcorn Repeat Offender': ['2026-11-04,10:00,,Burnt popcorn,,,', '2026-11-14,10:00,,POPCORN,,,'],
    'Peace Era': ['2026-11-01,10:00,,x,,,', '2026-11-15,10:00,,x,,,'],
    'Weekend Warrior': ['2026-11-07,10:00,,x,,,', '2026-11-08,10:00,,x,,,'],
    'Finals Week Special': ['2026-12-19,10:00,,x,,,'],
    'Night Shift': [1, 2, 3, 4, 5].map(d => `2026-11-0${d},01:00,,x,,,`),
    'Full Set': [1, 2, 3, 4, 5, 6, 7].map(d => `2026-11-0${d},10:00,,x,,,`)
  };
  const list = (rows, now) => Model.achievements(load(rows, now), now, CONFIG);
  assert.deepEqual(list([], end).map(a => a.name).sort(), Object.keys(cases).sort());
  for (const [name, rows] of Object.entries(cases)) {
    assert.ok(list(rows, end).find(a => a.name === name).unlocked, name);
    const now = at('2026-11-04', '10:30');
    const boring = list(['2026-11-04,10:00,,x,,32,'], now).find(a => a.name === name);
    assert.ok(!boring.unlocked && boring.hint, `${name} should start locked`);
  }
});
