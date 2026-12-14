/* tests.js - self-tests for pure logic. Open tests.html, or run runHypoTimerTests() in the console. */
(function (global) {
  'use strict';

  var C = global.HT.core;
  var T = global.HTI18n;
  var DAY = 24 * 60 * 60 * 1000;
  var NOW = new Date(2026, 11, 7, 18, 0, 0).getTime();
  var tests = [];
  var currentGroup = 'General';

  function group(name) {
    currentGroup = name;
  }

  function test(name, fn) {
    tests.push({ group: currentGroup, name: name, fn: fn });
  }

  function assert(condition, message) {
    if (!condition) throw new Error(message || 'Expected a truthy value');
  }

  function show(value) {
    try { return JSON.stringify(value); } catch (error) { return String(value); }
  }

  function assertEqual(actual, expected, label) {
    if (!Object.is(actual, expected)) {
      throw new Error((label || 'value') + ': expected ' + show(expected) + ', got ' + show(actual));
    }
  }

  function assertClose(actual, expected, epsilon, label) {
    var limit = epsilon == null ? 1e-6 : epsilon;
    if (typeof actual !== 'number' || Math.abs(actual - expected) > limit) {
      throw new Error((label || 'value') + ': expected about ' + expected + ', got ' + actual);
    }
  }

  function makeEpisode(options) {
    var opts = options || {};
    var startedAt = opts.startedAt == null ? NOW : opts.startedAt;
    var episode = C.createEpisode({
      now: startedAt,
      targetGrams: opts.targetGrams || 15,
      waitMinutes: opts.waitMinutes || 15,
      overMargin: opts.overMargin || 1.5,
      lowThresholdMgdl: opts.lowThresholdMgdl || 70,
      readingMgdl: opts.readingMgdl
    });
    if (opts.tags) episode.tags = opts.tags.slice();
    return episode;
  }

  function addCarbs(episode, grams, at) {
    return C.addCarb(episode, { grams: grams, name: 'test', at: at || NOW }, at || NOW);
  }

  /* ---------- units ---------- */

  group('Unit conversion');

  test('mg/dL passes through unchanged', function () {
    assertEqual(C.toMgdl(70, 'mg/dL'), 70);
    assertEqual(C.toMgdl('120', 'mg/dL'), 120);
  });

  test('mmol/L uses the 18.016 factor', function () {
    assertClose(C.toMgdl(3.9, 'mmol/L'), 70.2624, 1e-6);
    assertClose(C.fromMgdl(70.2624, 'mmol/L'), 3.9, 1e-9);
    assertClose(C.toMgdl(10, 'mmol/L'), 180.16, 1e-9);
  });

  test('round trip is stable across the plausible range', function () {
    for (var mgdl = 20; mgdl <= 600; mgdl += 37) {
      var asMmol = C.fromMgdl(mgdl, 'mmol/L');
      assertClose(C.toMgdl(asMmol, 'mmol/L'), mgdl, 1e-6, 'round trip at ' + mgdl);
    }
  });

  test('display formatting uses one decimal for mmol/L', function () {
    assertEqual(C.formatGlucose(70.2624, 'mmol/L'), '3.9');
    assertEqual(C.formatGlucose(69.9, 'mg/dL'), '70');
    assertEqual(C.formatGlucose(null, 'mg/dL'), '');
  });

  test('input parsing accepts comma decimals and validates range', function () {
    assertClose(C.parseGlucoseInput('3,9', 'mmol/L'), 70.26, 1e-6);
    assertEqual(C.parseGlucoseInput('600', 'mg/dL'), 600);
    assertEqual(C.parseGlucoseInput('20', 'mg/dL'), 20);
    assertEqual(C.parseGlucoseInput('19', 'mg/dL'), null);
    assertEqual(C.parseGlucoseInput('601', 'mg/dL'), null);
    assertEqual(C.parseGlucoseInput('33.4', 'mmol/L'), null);
    assertEqual(C.parseGlucoseInput('', 'mg/dL'), null);
    assertEqual(C.parseGlucoseInput('abc', 'mg/dL'), null);
    assert(!isNaN(C.parseGlucoseInput('3.', 'mmol/L')), 'trailing decimal is allowed while typing');
  });

  test('plausibility boundaries are inclusive', function () {
    assert(C.isPlausibleMgdl(20));
    assert(C.isPlausibleMgdl(600));
    assert(!C.isPlausibleMgdl(19.9));
    assert(!C.isPlausibleMgdl(600.1));
    assert(!C.isPlausibleMgdl(NaN));
  });

  /* ---------- timer math ---------- */

  group('Timer math');

  test('clock formatting rounds up and pads', function () {
    assertEqual(C.formatClock(900000), '15:00');
    assertEqual(C.formatClock(899000), '14:59');
    assertEqual(C.formatClock(59999), '01:00');
    assertEqual(C.formatClock(0), '00:00');
    assertEqual(C.formatClock(2500), '00:03');
    assertEqual(C.formatClock(-500), '00:00');
  });

  test('remaining time never goes negative', function () {
    assertEqual(C.timerRemaining(1000 + 5000, 1000), 5000);
    assertEqual(C.timerRemaining(1000, 9000), 0);
    assertEqual(C.timerRemaining(null, 1000), 0);
  });

  test('progress fraction is clamped', function () {
    assertClose(C.timerFraction(300000, 900000), 1 / 3, 1e-9);
    assertEqual(C.timerFraction(1200000, 900000), 1);
    assertEqual(C.timerFraction(-5, 900000), 0);
    assertEqual(C.timerFraction(500, 0), 0);
  });

  test('servo clamps a timer when the device clock moves backwards', function () {
    var duration = 900000;
    var now = 1000;
    assertEqual(C.servoEndsAt(now + 1200000, now, duration), now + duration);
    assertEqual(C.servoEndsAt(now + 300000, now, duration), now + 300000);
    assertEqual(C.servoEndsAt(now - 5000, now, duration), now - 5000);
  });

  test('milestones fire at 5 minutes, 1 minute and the end once', function () {
    assertEqual(C.milestoneFor(900000, 900000), null);
    assertEqual(C.milestoneFor(300001, 900000), null);
    assertEqual(C.milestoneFor(300000, 900000), 'five');
    assertEqual(C.milestoneFor(61000, 900000), 'five');
    assertEqual(C.milestoneFor(60000, 900000), 'one');
    assertEqual(C.milestoneFor(0, 900000), 'end');
    assertEqual(C.milestoneFor(299000, 300000), null, 'a 5 minute timer has no 5 minute milestone');
  });

  /* ---------- state machine ---------- */

  group('State machine');

  test('only the documented transitions are allowed', function () {
    assert(C.canTransition('IDLE', 'TREATING'));
    assert(!C.canTransition('IDLE', 'RECHECK'));
    assert(!C.canTransition('IDLE', 'RESOLVED'));
    assert(C.canTransition('TREATING', 'RECHECK'));
    assert(C.canTransition('TREATING', 'IDLE'));
    assert(C.canTransition('RECHECK', 'TREATING'));
    assert(C.canTransition('RECHECK', 'RESOLVED'));
    assert(C.canTransition('RECHECK', 'IDLE'));
    assert(C.canTransition('RESOLVED', 'IDLE'));
    assert(!C.canTransition('RESOLVED', 'TREATING'));
    assert(!C.canTransition('UNKNOWN', 'IDLE'));
  });

  /* ---------- episode model ---------- */

  group('Episode model');

  test('a new episode starts one cycle with a stored end timestamp', function () {
    var episode = makeEpisode({ readingMgdl: 62 });
    assertEqual(episode.cycles.length, 1);
    assertEqual(episode.cycles[0].index, 1);
    assertEqual(episode.cycles[0].endsAt, NOW + 900000);
    assertEqual(episode.readings.length, 1);
    assertEqual(episode.readings[0].source, 'start');
    assertEqual(episode.lowThresholdMgdl, 70);
    assertEqual(C.cycleTotal(episode.cycles[0]), 0);
  });

  test('carbs add up and the over-treatment flag follows the margin', function () {
    var episode = makeEpisode();
    var afterOne = addCarbs(episode, 12, NOW + 1000);
    assertEqual(C.cycleTotal(C.currentCycle(afterOne)), 12);
    assertEqual(C.currentCycle(afterOne).overTreated, false);
    var afterTwo = addCarbs(afterOne, 12, NOW + 2000);
    assertEqual(C.cycleTotal(C.currentCycle(afterTwo)), 24);
    assertEqual(C.currentCycle(afterTwo).overTreated, true);
    assertEqual(C.episodeTotal(afterTwo), 24);
  });

  test('the boundary of target x margin is not over-treated', function () {
    assertEqual(C.isOverTreated(22.5, 15, 1.5), false);
    assertEqual(C.isOverTreated(22.6, 15, 1.5), true);
    assertEqual(C.isOverTreated(0, 15, 1.5), false);
  });

  test('undo removes the last entry, even after a new empty cycle', function () {
    var episode = addCarbs(makeEpisode(), 12, NOW + 1000);
    episode = addCarbs(episode, 10, NOW + 2000);
    assertEqual(C.episodeTotal(episode), 22);
    var withEmptyCycle = C.startCycle(episode, NOW + 900000);
    assertEqual(C.episodeTotal(withEmptyCycle), 22);
    var undone = C.undoLastCarb(withEmptyCycle);
    assertEqual(C.episodeTotal(undone), 12);
    assertEqual(C.currentCycle(undone).carbs.length, 0);
    assertEqual(C.undoLastCarb(C.undoLastCarb(withEmptyCycle)).cycles[0].carbs.length, 0);
  });

  test('a repeat cycle keeps episode totals', function () {
    var episode = addCarbs(makeEpisode(), 15, NOW + 1000);
    var repeated = C.startCycle(episode, NOW + 900000);
    assertEqual(repeated.cycles.length, 2);
    assertEqual(repeated.cycles[1].index, 2);
    assertEqual(repeated.cycles[1].endsAt, NOW + 1800000);
    assertEqual(repeated.cycles[1].carbs.length, 0);
    var more = addCarbs(repeated, 8, NOW + 960000);
    assertEqual(C.episodeTotal(more), 23);
    assertEqual(C.episodeTotal(C.undoLastCarb(more)), 15);
  });

  test('readings, lowest value, duration and summary', function () {
    var episode = makeEpisode({ readingMgdl: 62 });
    episode = addCarbs(episode, 25, NOW + 1000);
    episode = C.addReading(episode, 95, NOW + 1200000, 'recheck');
    assertEqual(C.episodeLowest(episode), 62);
    var finished = C.finishEpisode(episode, NOW + 1500000);
    var summary = C.episodeSummary(finished);
    assertEqual(finished.endedAt, NOW + 1500000);
    assertEqual(summary.cycles, 1);
    assertEqual(summary.totalCarbs, 25);
    assertEqual(summary.lowestMgdl, 62);
    assertEqual(summary.durationMs, 1500000);
    assertEqual(summary.overTreated, true);
  });

  test('over-treated episodes carry the flag into the summary', function () {
    var episode = addCarbs(makeEpisode(), 5, NOW + 1000);
    assertEqual(C.episodeOverTreated(episode), false);
    var big = addCarbs(episode, 30, NOW + 2000);
    assertEqual(C.episodeOverTreated(big), true);
    assertEqual(C.episodeSummary(C.finishEpisode(big, NOW + 600000)).overTreated, true);
  });

  /* ---------- stats ---------- */

  group('Stats');

  test('weekly buckets, averages, over percentage and tags', function () {
    var thisWeek = C.finishEpisode(addCarbs(makeEpisode({ tags: ['night'] }), 10, NOW + 1000), NOW + 1800000);

    var lastWeekBase = NOW - 7 * DAY;
    var lastWeek = C.finishEpisode(
      addCarbs(makeEpisode({ startedAt: lastWeekBase, tags: ['night', 'exercise'] }), 30, lastWeekBase + 1000),
      lastWeekBase + 3600000
    );

    var older = addCarbs(makeEpisode({ startedAt: NOW - 14 * DAY }), 15, NOW - 14 * DAY + 1000);

    var stats = C.computeStats([thisWeek, lastWeek, older], { weeks: 8, now: NOW });
    assertEqual(stats.totalEpisodes, 3);
    assertEqual(stats.weeks.length, 8);
    assertEqual(stats.weeks[7].start, C.startOfWeek(NOW));
    assertEqual(stats.weeks[7].count, 1);
    assertEqual(stats.weeks[6].count, 1);
    assertEqual(stats.weeks[5].count, 1);
    assertClose(stats.avgCarbs, 18.3, 1e-9);
    assertClose(stats.overPct, 100 / 3, 1e-9);
    assertClose(stats.avgRecoveryMs, 2700000, 1e-6);
    assertEqual(stats.tags[0].tag, 'night');
    assertEqual(stats.tags[0].count, 2);
    assertEqual(stats.tags[1].tag, 'exercise');
  });

  test('empty history gives safe defaults', function () {
    var stats = C.computeStats([], { weeks: 8, now: NOW });
    assertEqual(stats.totalEpisodes, 0);
    assertEqual(stats.avgCarbs, 0);
    assertEqual(stats.overPct, 0);
    assertEqual(stats.avgRecoveryMs, 0);
    assertEqual(stats.weeks.length, 8);
    assertEqual(stats.weeks[7].count, 0);
  });

  /* ---------- backup, calendar and trend ---------- */

  group('Backup, calendar and trend');

  test('backup status tracks empty, never, current and stale states', function () {
    assertEqual(C.backupStatus(null, 0, NOW, 30).state, 'empty');
    var never = C.backupStatus(null, 3, NOW, 30);
    assertEqual(never.state, 'never');
    assertEqual(never.due, true);
    var current = C.backupStatus(NOW - 2 * DAY, 3, NOW, 30);
    assertEqual(current.state, 'current');
    assertEqual(current.due, false);
    assertEqual(current.daysSince, 2);
    var stale = C.backupStatus(NOW - 40 * DAY, 3, NOW, 30);
    assertEqual(stale.state, 'stale');
    assertEqual(stale.due, true);
    assertEqual(stale.daysSince, 40);
  });

  test('ICS file is valid, escaped and uses UTC timestamps', function () {
    var start = Date.UTC(2026, 11, 7, 18, 0, 0);
    var ics = C.buildIcs({
      start: start,
      end: start + 15 * 60000,
      now: start,
      uid: 'episode-1',
      title: 'Recheck, now',
      description: 'Line one\nLine two; follow plan'
    });
    assertEqual(C.icsDate(start), '20261207T180000Z');
    assert(ics.indexOf('BEGIN:VCALENDAR\r\n') === 0, 'starts with calendar');
    assert(ics.indexOf('BEGIN:VEVENT') !== -1, 'has event');
    assert(ics.indexOf('DTSTART:20261207T180000Z') !== -1, 'start time');
    assert(ics.indexOf('SUMMARY:Recheck\\, now') !== -1, 'comma escaped');
    assert(ics.indexOf('DESCRIPTION:Line one\\nLine two\\; follow plan') !== -1, 'newline and semicolon escaped');
    assert(ics.indexOf('TRIGGER:PT0M') !== -1, 'has alarm');
    assert(ics.slice(-2) === '\r\n', 'ends with CRLF');
  });

  test('trend compares two full eight-week periods', function () {
    var episodes = [
      makeEpisode({ startedAt: NOW }),
      makeEpisode({ startedAt: NOW - 7 * DAY }),
      makeEpisode({ startedAt: NOW - 70 * DAY }),
      makeEpisode({ startedAt: NOW - 77 * DAY })
    ];
    var trend = C.computeTrend(episodes, { weeks: 8, now: NOW });
    assertEqual(trend.currentCount, 2);
    assertEqual(trend.previousCount, 2);
    assertEqual(trend.deltaPct, 0);
    assertEqual(trend.available, true);
    episodes.push(makeEpisode({ startedAt: NOW - 84 * DAY }));
    trend = C.computeTrend(episodes, { weeks: 8, now: NOW });
    assertEqual(trend.previousCount, 3);
    assertClose(trend.deltaPct, -33.3, 1e-9);
  });

  test('trend stays hidden when either period has too little data', function () {
    var trend = C.computeTrend([
      makeEpisode({ startedAt: NOW }),
      makeEpisode({ startedAt: NOW - 70 * DAY })
    ], { weeks: 8, now: NOW });
    assertEqual(trend.available, false);
    assertEqual(trend.currentCount, 1);
    assertEqual(trend.previousCount, 1);
  });

  /* ---------- settings ---------- */

  group('Settings sanitising');

  var defaults = {
    lang: 'tr',
    units: 'mg/dL',
    lowThresholdMgdl: 70,
    targetGrams: 15,
    waitMinutes: 15,
    overMargin: 1.5,
    presets: [{ id: 'p1', key: 'glucose_tablet', name: '', grams: 4 }],
    sound: true,
    vibration: true,
    emergencyNumber: '112',
    theme: 'auto',
    largeText: false
  };

  test('invalid values clamp to their accepted ranges', function () {
    var settings = C.sanitizeSettings({
      lang: 'en',
      units: 'weird',
      lowThresholdMgdl: 1000,
      targetGrams: 1,
      waitMinutes: 99,
      overMargin: 0.5,
      emergencyNumber: '<script>',
      theme: 'dark',
      sound: false,
      presets: []
    }, defaults);
    assertEqual(settings.lang, 'en');
    assertEqual(settings.units, 'mg/dL');
    assertEqual(settings.lowThresholdMgdl, 180);
    assertEqual(settings.targetGrams, 5);
    assertEqual(settings.waitMinutes, 20);
    assertEqual(settings.overMargin, 1.1);
    assertEqual(settings.emergencyNumber, '112');
    assertEqual(settings.theme, 'dark');
    assertEqual(settings.sound, false);
    assertEqual(settings.presets.length, 1);
  });

  test('empty presets fall back to the defaults, extra presets are cut', function () {
    assertEqual(C.sanitizeSettings({ presets: [] }, defaults).presets.length, 1);

    var many = [];
    for (var i = 0; i < 10; i += 1) many.push({ id: 'p' + i, grams: (i + 1) * 2, name: '' });
    var settings = C.sanitizeSettings({ presets: many }, defaults);
    assertEqual(settings.presets.length, 8);
    assertEqual(settings.presets[0].grams, 2);
  });

  test('a missing settings object returns the defaults', function () {
    var settings = C.sanitizeSettings(null, defaults);
    assertEqual(settings.lang, 'tr');
    assertEqual(settings.units, 'mg/dL');
    assertEqual(settings.lowThresholdMgdl, 70);
    assertEqual(settings.waitMinutes, 15);
    assertEqual(settings.emergencyNumber, '112');
  });

  test('a valid language code is kept and an invalid one uses the default', function () {
    assertEqual(C.sanitizeSettings({ lang: 'en' }, defaults).lang, 'en');
    assertEqual(C.sanitizeSettings({ lang: 'de' }, defaults).lang, 'de');
    assertEqual(C.sanitizeSettings({ lang: 'not-a-lang' }, defaults).lang, 'tr');
    var englishDefaults = Object.assign({}, defaults, { lang: 'en' });
    assertEqual(C.sanitizeSettings({ lang: '??' }, englishDefaults).lang, 'en');
  });

  /* ---------- import / export ---------- */

  group('Import validation');

  test('an exported payload validates back', function () {
    var episode = makeEpisode({ readingMgdl: 66 });
    var payload = C.exportPayload(defaults, [episode]);
    assertEqual(payload.app, 'hypotimer');
    assertEqual(payload.version, 1);
    var result = C.validateImport(payload);
    assert(result.ok, 'expected a valid import');
    assertEqual(result.episodes.length, 1);
    assertEqual(result.episodes[0].readings.length, 1);
    assert(result.settings != null, 'settings should be present');
  });

  test('bad shapes are rejected with a reason', function () {
    assertEqual(C.validateImport(null).reason, 'badSchema');
    assertEqual(C.validateImport('not json').reason, 'badSchema');
    assertEqual(C.validateImport({}).reason, 'badSchema');
    assertEqual(C.validateImport({ episodes: [] }).reason, 'noEpisodes');
    assertEqual(C.validateImport({ app: 'other-app', episodes: [makeEpisode()] }).reason, 'badSchema');
    assertEqual(C.validateImport({ version: 99, episodes: [makeEpisode()] }).reason, 'tooNew');
  });

  test('invalid episodes and readings are dropped, valid ones stay', function () {
    var good = makeEpisode({ readingMgdl: 65 });
    var noStartedAt = { cycles: good.cycles };
    var noCycles = { startedAt: NOW };
    var result = C.validateImport({ app: 'hypotimer', version: 1, episodes: [good, noStartedAt, noCycles, 42] });
    assert(result.ok);
    assertEqual(result.episodes.length, 1);

    var withBadReadings = Object.assign({}, good, {
      readings: [
        { at: NOW, mgdl: 5000 },
        { at: NOW, mgdl: 19 },
        { at: NOW, mgdl: 20 },
        { at: NOW, mgdl: 600 }
      ]
    });
    var filtered = C.validateImport({ episodes: [withBadReadings] });
    assertEqual(filtered.episodes[0].readings.length, 2);
    assertEqual(filtered.episodes[0].readings[0].mgdl, 20);
  });

  test('tags and notes are sanitised', function () {
    var episode = Object.assign({}, makeEpisode(), {
      tags: ['night', 'night', 'exercise', 'made-up'],
      note: new Array(1200).join('a'),
      endedAt: NOW - 99999
    });
    var result = C.validateImport([episode]);
    assert(result.ok);
    assertEqual(result.episodes[0].tags.length, 2);
    assertEqual(result.episodes[0].tags[0], 'night');
    assertEqual(result.episodes[0].note.length, 1000);
    assertEqual(result.episodes[0].endedAt, null, 'an end before the start is discarded');
  });

  test('a raw array of episodes is accepted', function () {
    var result = C.validateImport([makeEpisode(), makeEpisode()]);
    assert(result.ok);
    assertEqual(result.episodes.length, 2);
    assertEqual(result.settings, null);
  });

  test('cycle carbs and over-treatment are recomputed on import', function () {
    var episode = makeEpisode({ targetGrams: 15, overMargin: 1.5 });
    episode.cycles[0].carbs = [{ grams: 25, name: 'x', at: NOW }];
    episode.cycles[0].overTreated = false;
    var result = C.validateImport([episode]);
    assertEqual(result.episodes[0].cycles[0].overTreated, true);
  });

  /* ---------- CSV ---------- */

  group('CSV export');

  test('CSV has a BOM, a header and escaped text', function () {
    var episode = makeEpisode({ readingMgdl: 55 });
    episode.note = 'A, "B"\nC';
    var csv = C.toCsv([episode]);
    assertEqual(csv.charCodeAt(0), 0xFEFF);
    assert(csv.indexOf('started_at') > 0, 'header present');
    assert(csv.indexOf('over_treated') > 0, 'over_treated column present');
    assert(csv.indexOf('"A, ""B""\nC"') !== -1, 'note is escaped');
    var lines = csv.trim().split('\r\n');
    assertEqual(lines.length, 2);
  });

  test('empty CSV has only the header', function () {
    var csv = C.toCsv([]);
    var lines = csv.trim().split('\r\n');
    assertEqual(lines.length, 1);
  });

  test('CSV neutralises spreadsheet formulas', function () {
    var episode = makeEpisode({ readingMgdl: 70 });
    var cases = [
      ['=HYPERLINK("http://example.test")', "'=HYPERLINK"],
      ['+SUM(1,2)', "'+SUM"],
      ['@cmd', "'@cmd"],
      ['-2+3', "'-2+3"]
    ];
    cases.forEach(function (item) {
      episode.note = item[0];
      assert(C.toCsv([episode]).indexOf(item[1]) !== -1, 'expected a prefix for ' + item[0]);
    });
    episode.note = 'normal note';
    assert(C.toCsv([episode]).indexOf('normal note') !== -1, 'normal text is unchanged');
  });

  /* ---------- storage wrapper ---------- */

  group('Storage wrapper');

  test('storage read reports missing, corrupt and valid data', function () {
    assert(global.HTStorage, 'storage.js must be loaded');
    var key = 'hypotimer.test.' + Date.now();
    global.HTStorage.remove(key);

    var missing = global.HTStorage.read(key);
    assertEqual(missing.found, false);
    assertEqual(missing.corrupt, false);
    assertEqual(global.HTStorage.get(key, 'fallback'), 'fallback');

    if (global.HTStorage.isPersistent()) {
      global.localStorage.setItem(key, '{broken');
      var corrupt = global.HTStorage.read(key);
      assertEqual(corrupt.found, true);
      assertEqual(corrupt.corrupt, true);
      assertEqual(global.HTStorage.get(key, 'fallback'), 'fallback');
    }

    global.HTStorage.set(key, { ok: true });
    var valid = global.HTStorage.read(key);
    assertEqual(valid.corrupt, false);
    assertEqual(valid.value.ok, true);
    global.HTStorage.remove(key);
  });

  /* ---------- i18n ---------- */

  group('Translations');

  function placeholders(value) {
    var found = String(value).match(/\{\w+\}/g) || [];
    return found.sort().join(',');
  }

  test('every language pack has the full English key set and placeholders', function () {
    var base = T.dict[T.defaultLang];
    var baseKeys = Object.keys(base).sort();
    T.languages.forEach(function (lang) {
      var pack = T.dict[lang.code];
      assert(pack, 'missing dictionary for ' + lang.code);
      assertEqual(Object.keys(pack).length, baseKeys.length, 'key count for ' + lang.code);
      baseKeys.forEach(function (key) {
        assert(typeof pack[key] === 'string' && pack[key].length > 0,
          'empty value for ' + lang.code + '.' + key);
        assertEqual(placeholders(pack[key]), placeholders(base[key]),
          'placeholders for ' + lang.code + '.' + key);
      });
    });
    assert(T.languages.length >= 6, 'at least six languages');
    var codes = T.languages.map(function (lang) { return lang.code; }).sort().join(',');
    assertEqual(codes, 'de,en,es,fr,pt,tr', 'registered language codes');
    assertEqual(Object.keys(T.dict).sort().join(','), codes, 'dictionary codes match the registry');
    T.languages.forEach(function (lang) {
      assert(lang.label && lang.locale, 'label and locale for ' + lang.code);
    });
  });

  test('English is the default and language codes normalize', function () {
    assertEqual(T.defaultLang, 'en');
    assertEqual(T.normalizeLang('tr'), 'tr');
    assertEqual(T.normalizeLang('TR-tr'), 'tr');
    assertEqual(T.normalizeLang('xx'), 'en');
    assertEqual(T.normalizeLang('it'), 'en');
    assertEqual(T.getLanguage('tr').decimalComma, true);
    assertEqual(T.getLanguage('en').decimalComma, false);
    assertEqual(T.getLanguage('en').locale, 'en-GB');
    ['tr', 'es', 'de', 'fr', 'pt'].forEach(function (code) {
      assertEqual(T.getLanguage(code).decimalComma, true, code + ' uses a decimal comma');
      assertEqual(T.normalizeLang(code.toUpperCase() + '-' + code.toUpperCase()), code,
        code + ' regional code');
    });
    assertEqual(T.normalizeLang('es-MX'), 'es');
    assertEqual(T.normalizeLang('de-AT'), 'de');
    assertEqual(T.normalizeLang('fr-CA'), 'fr');
    assertEqual(T.normalizeLang('pt-BR'), 'pt');
    assertEqual(T.getLanguage('es').locale, 'es-ES');
    assertEqual(T.getLanguage('de').locale, 'de-DE');
    assertEqual(T.getLanguage('fr').locale, 'fr-FR');
    assertEqual(T.getLanguage('pt').locale, 'pt-PT');
  });

  test('translation interpolates and falls back to English', function () {
    assertEqual(T.translate('tr', 'common.gramsValue', { n: 15 }), '15 g');
    assertEqual(T.translate('en', 'treating.cycle', { n: 2 }), 'Cycle 2');
    assertEqual(T.translate('xx', 'app.name'), 'Hypo Timer');
    assertEqual(T.translate('xx', 'common.save'), 'Save');
    assertEqual(T.translate('tr', 'missing.key'), 'missing.key');
    assertEqual(T.translate('es', 'nav.settings'), 'Ajustes');
    assertEqual(T.translate('de', 'nav.settings'), 'Einstellungen');
    assertEqual(T.translate('fr', 'nav.settings'), 'Réglages');
    assertEqual(T.translate('pt', 'nav.settings'), 'Definições');
    assertEqual(T.translate('de', 'emergency.call', { number: '112' }), '112 anrufen');
  });

  /* ---------- runner ---------- */

  function runTests() {
    var results = [];
    var passed = 0;
    var failed = 0;
    tests.forEach(function (item) {
      try {
        item.fn();
        passed += 1;
        results.push({ group: item.group, name: item.name, ok: true });
      } catch (error) {
        failed += 1;
        results.push({
          group: item.group,
          name: item.name,
          ok: false,
          error: error && error.message ? error.message : String(error)
        });
      }
    });
    return { total: tests.length, passed: passed, failed: failed, results: results };
  }

  function render() {
    var mount = global.document && global.document.getElementById('testResults');
    var summary = global.document && global.document.getElementById('summary');
    if (!mount) return null;
    var report = runTests();
    mount.textContent = '';
    var lastGroup = '';
    report.results.forEach(function (result) {
      if (result.group !== lastGroup) {
        lastGroup = result.group;
        var heading = global.document.createElement('h2');
        heading.textContent = result.group;
        mount.appendChild(heading);
      }
      var row = global.document.createElement('p');
      row.className = result.ok ? 'pass' : 'fail';
      row.textContent = (result.ok ? 'PASS  ' : 'FAIL  ') + result.name +
        (result.ok ? '' : ' — ' + result.error);
      mount.appendChild(row);
    });
    if (summary) {
      summary.textContent = report.passed + ' passed, ' + report.failed + ' failed, ' + report.total + ' total';
      summary.className = report.failed ? 'fail' : 'pass';
    }
    global.document.documentElement.setAttribute('data-test-state', report.failed ? 'failed' : 'passed');
    return report;
  }

  global.HTTests = { run: runTests, render: render, tests: tests };
  global.runHypoTimerTests = runTests;

  if (global.document) {
    if (global.document.readyState === 'loading') {
      global.document.addEventListener('DOMContentLoaded', render);
    } else {
      render();
    }
  }
})(window);
