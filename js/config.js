/* Every setting lives here. Alarm data lives in data/alarms.csv. */
const CONFIG = {
  buildingName: 'South Hall',
  timezone: 'America/Indiana/Indianapolis',

  // First day the log is complete from. The model learns only from here on:
  // it counts quiet days from this date and ignores any alarm before it.
  trackingStart: '2026-11-17',

  // Weekly chart range (Purdue fall 2026: classes Aug 24, finals end Dec 19).
  semester: { name: 'Fall 2026', start: '2026-08-24', end: '2026-12-19' },

  // Source: purdue.edu/registrar/calendars/academic (both dates inclusive).
  finals: [{ name: 'Fall 2026', start: '2026-12-14', end: '2026-12-19' }],

  // Breaks when residents are away (both dates inclusive). Shown on the charts
  // and used by the ML comparison on the math page.
  breaks: [{ name: 'Thanksgiving break', start: '2026-11-21', end: '2026-11-28' }],

  // "mycode" from mycode.goatcounter.com. Blank = analytics off.
  goatcounterCode: 'southhall-alarms',
  // First day of analytics. Counts start here; it also keeps GoatCounter's cache fresh.
  analyticsSince: '2026-12-03',

  // 24h probability cut-offs between FIRE-CON 5|4, 4|3, 3|2 and 2|1.
  fireconThresholds: [0.10, 0.25, 0.45, 0.65],

  model: {
    halfLifeDays: 30,      // an alarm this old counts half as much
    priorAlpha: 1,         // prior belief: priorAlpha alarms...
    priorBetaDays: 10,     // ...per this many days
    shapePseudoCount: 12,  // imaginary evenly spread alarms; higher = flatter
    hourSigma: 1.5,        // smoothing width, hours (doubled for ~ times)
    daySigma: 0.7,         // smoothing width, days
    backtestWarmupDays: 7, // days of history before scoring starts
    backtestMinDays: 14,   // scored days needed before reporting a score
    mediumAlarms: 8,       // confidence needs this many alarms AND skill > 0
    highAlarms: 25,
    highSkill: 0.05
  }
};

if (typeof module !== 'undefined') module.exports = CONFIG;
