# South Hall Fire Alarm Tracker


## Run it locally
```bash
python3 -m http.server 8000
```
Then open <http://localhost:8000>. Note: the page uses `fetch()` to pull CSV data, which refuses to work from a `file://` URL – you need a real HTTP server.

## Run the tests
```bash
node --test tests/*.test.js   # requires Node 22
```
All test suites should pass.

## Add an alarm by hand
Add one row to `data/alarms.csv` and push. Nothing else needs to change.

| Column | Format |
|---|---|
| `date` | `YYYY-MM-DD` |
| `time` | 24-hour `HH:MM`, Indianapolis time. Prefix with `~` if approximate: `~02:15`. Leave blank if unknown. |
| `duration_min` | Minutes, or blank |
| `cause` | Free text, such as `Burnt popcorn` or `Unknown` |
| `location` | Free text, or blank |
| `temp_f` | Outside temperature in °F, or blank |
| `notes` | Free text, or blank |

Only log unplanned alarms. Scheduled drills are left out.

Put double quotes around any value that contains a comma. Keep each alarm on one line. Malformed, duplicate and future-dated rows are skipped, and the page shows a small warning with their line numbers.

Set `trackingStart` in `js/config.js` to the first day the log is complete from. The model counts every day after it without a row as a quiet day, and ignores alarms logged before it (they still show in the log and stats).

## Config options
| Key | Description |
|-----|-------------|
| `buildingName` | Human-readable name of the building. |
| `timezone` | IANA time-zone for all timestamps. |
| `trackingStart` | First date with a complete log; the model learns only from here on. |
| `breaks` | Date ranges when residents are away; shaded on the charts. |
| `semester.name` | Human label for the academic term. |
| `semester.start` | Start date of the semester (inclusive). |
| `semester.end` | End date of the semester (inclusive). |
| `finals` | Array of objects `{name, start, end}` defining finals periods. |
| `goatcounterCode` | GoatCounter site code; blank disables analytics. |
| `model.halfLifeDays` | Days after which an alarm counts half as much. |
| `model.priorAlpha` | Gamma prior: this many imaginary alarms... |
| `model.priorBetaDays` | ...in this many imaginary days. |
| `model.shapePseudoCount` | Imaginary evenly-spread alarms; higher → flatter profile. |
| `model.hourSigma` | Hourly smoothing width (hours). |
| `model.daySigma` | Daily smoothing width (days). |
| `model.backtestWarmupDays` | Days of history required before scoring starts. |
| `model.backtestMinDays` | Minimum scored days before reporting a back-test score. |
| `model.mediumAlarms` | Minimum alarm count for a “medium” confidence label. |
| `model.highAlarms` | Minimum alarm count for a “high” confidence label. |
| `model.highSkill` | Minimum skill score for “high” confidence. |

## Analytics
1. Create a free account at <https://www.goatcounter.com/signup> and pick a site code (`mycode` in `mycode.goatcounter.com`).
2. Put the code in `goatcounterCode` in `js/config.js` and push.
3. In the GoatCounter site settings, enable **Allow adding visitor counts on your website**. It is off by default, and the site-visitors box can't read the count without it.

GoatCounter caches the public count for up to four hours. If the code is blank or the request fails, the box shows "—" and "analytics off". A brand-new site may show that until it has visits.

## Prediction
The public site is a plain report. The forecast, FIRE-CON level, streaks and the math page were removed on 2026-12-08. `js/model.js` still holds the prediction code, and the `model.*` settings only affect it.

## Deploying
Any static host works: upload the folder as is. There is no build step. When you change a page or a script, bump the `?v=` number on every `css/` and `js/` link in `index.html` and `visitors.html` (all the same number). Otherwise a visitor's cached page can pair with a newer script. `tests/assets.test.js` checks they match.

## Disclaimer
**Always evacuate when the fire alarm sounds. Every alarm must be taken seriously.**

This project is *not* affiliated with Purdue University or University Residences.
