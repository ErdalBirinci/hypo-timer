/* core.js - pure logic: units, timer math, episode model, state machine, stats, import validation.
   No DOM and no storage here, so tests.html can load it directly. */
(function (global) {
  'use strict';

  var MMOL_TO_MGDL = 18.016;
  var MIN_MGDL = 20;
  var MAX_MGDL = 600;
  var STORE_VERSION = 1;

  var PHASES = Object.freeze({
    IDLE: 'IDLE',
    TREATING: 'TREATING',
    RECHECK: 'RECHECK',
    RESOLVED: 'RESOLVED'
  });

  var TRANSITIONS = Object.freeze({
    IDLE: ['TREATING'],
    TREATING: ['RECHECK', 'IDLE'],
    RECHECK: ['TREATING', 'RESOLVED', 'IDLE'],
    RESOLVED: ['IDLE']
  });

  var TAGS = Object.freeze(['night', 'exercise', 'missed_meal', 'too_much_insulin', 'unknown']);

  var LIMITS = Object.freeze({
    thresholdMgdl: { min: 40, max: 180 },
    targetGrams: { min: 5, max: 60 },
    waitMinutes: { min: 10, max: 20 },
    margin: { min: 1.1, max: 3 },
    carbGrams: { min: 0.5, max: 200 },
    noteLength: 1000,
    nameLength: 60,
    maxPresets: 8,
    minPresets: 1
  });

  function isNum(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function roundTo(value, digits) {
    var factor = Math.pow(10, digits);
    return Math.round(value * factor) / factor;
  }

  function uid() {
    try {
      if (global.crypto && typeof global.crypto.randomUUID === 'function') {
        return global.crypto.randomUUID();
      }
    } catch (error) { /* fall through */ }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  /* ---------- units ---------- */

  function toMgdl(value, unit) {
    if (value == null || value === '') return null;
    var n = typeof value === 'string' ? Number(value.trim().replace(',', '.')) : Number(value);
    if (!isFinite(n)) return null;
    return unit === 'mmol/L' ? n * MMOL_TO_MGDL : n;
  }

  function fromMgdl(mgdl, unit) {
    if (mgdl == null || mgdl === '') return null;
    var n = Number(mgdl);
    if (!isFinite(n)) return null;
    return unit === 'mmol/L' ? n / MMOL_TO_MGDL : n;
  }

  function isPlausibleMgdl(mgdl) {
    return isNum(mgdl) && mgdl >= MIN_MGDL && mgdl <= MAX_MGDL;
  }

  function parseGlucoseInput(text, unit) {
    if (typeof text !== 'string') return null;
    var cleaned = text.trim().replace(',', '.');
    if (!/^\d{1,3}(\.\d{0,2})?$/.test(cleaned)) return null;
    var mgdl = toMgdl(cleaned, unit);
    return isPlausibleMgdl(mgdl) ? roundTo(mgdl, 2) : null;
  }

  function formatGlucose(mgdl, unit) {
    var value = fromMgdl(mgdl, unit);
    if (value == null) return '';
    return unit === 'mmol/L' ? value.toFixed(1) : String(Math.round(value));
  }

  function unitRangeLabel(unit) {
    if (unit === 'mmol/L') {
      return (MIN_MGDL / MMOL_TO_MGDL).toFixed(1) + ' – ' + (MAX_MGDL / MMOL_TO_MGDL).toFixed(1) + ' mmol/L';
    }
    return MIN_MGDL + ' – ' + MAX_MGDL + ' mg/dL';
  }

  /* ---------- timer math ---------- */

  function formatClock(ms) {
    var totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    var minutes = Math.floor(totalSeconds / 60);
    var seconds = totalSeconds % 60;
    return String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
  }

  function timerRemaining(endsAt, now) {
    if (!isNum(endsAt) || !isNum(now)) return 0;
    return Math.max(0, endsAt - now);
  }

  function timerFraction(remainingMs, durationMs) {
    if (!isNum(durationMs) || durationMs <= 0) return 0;
    return clamp(remainingMs / durationMs, 0, 1);
  }

  // If the device clock moves backwards, remaining time must not grow past the cycle length.
  function servoEndsAt(endsAt, now, durationMs) {
    if (!isNum(endsAt) || !isNum(now)) return now + durationMs;
    if (endsAt - now > durationMs + 1000) return now + durationMs;
    return endsAt;
  }

  function milestoneFor(remainingMs, durationMs) {
    if (remainingMs <= 0) return 'end';
    if (remainingMs <= 60000) return 'one';
    if (durationMs > 300000 && remainingMs <= 300000) return 'five';
    return null;
  }

  /* ---------- state machine ---------- */

  function canTransition(from, to) {
    var allowed = TRANSITIONS[from];
    return !!allowed && allowed.indexOf(to) !== -1;
  }

  /* ---------- episode model ---------- */

  function cycleTotal(cycle) {
    if (!cycle || !Array.isArray(cycle.carbs)) return 0;
    return cycle.carbs.reduce(function (sum, entry) {
      return sum + (isNum(entry.grams) ? entry.grams : 0);
    }, 0);
  }

  function episodeTotal(episode) {
    if (!episode || !Array.isArray(episode.cycles)) return 0;
    return episode.cycles.reduce(function (sum, cycle) {
      return sum + cycleTotal(cycle);
    }, 0);
  }

  function episodeLowest(episode) {
    if (!episode || !Array.isArray(episode.readings) || !episode.readings.length) return null;
    return episode.readings.reduce(function (low, reading) {
      return reading.mgdl < low ? reading.mgdl : low;
    }, episode.readings[0].mgdl);
  }

  function episodeDuration(episode) {
    if (!episode || !isNum(episode.startedAt)) return 0;
    var end = isNum(episode.endedAt) ? episode.endedAt : Date.now();
    return Math.max(0, end - episode.startedAt);
  }

  function isOverTreated(totalGrams, targetGrams, margin) {
    if (!isNum(totalGrams) || !isNum(targetGrams) || !isNum(margin)) return false;
    return totalGrams > targetGrams * margin;
  }

  function episodeOverTreated(episode) {
    if (!episode || !Array.isArray(episode.cycles)) return false;
    return episode.cycles.some(function (cycle) {
      if (cycle.overTreated) return true;
      return isOverTreated(cycleTotal(cycle), episode.targetGrams, episode.overMargin);
    });
  }

  function currentCycle(episode) {
    if (!episode || !Array.isArray(episode.cycles) || !episode.cycles.length) return null;
    return episode.cycles[episode.cycles.length - 1];
  }

  function makeCycle(index, now, waitMinutes, targetGrams) {
    return {
      index: index,
      startedAt: now,
      endsAt: now + waitMinutes * 60000,
      carbs: [],
      targetGrams: targetGrams,
      overTreated: false
    };
  }

  function createEpisode(options) {
    var now = options.now;
    var targetGrams = options.targetGrams;
    var waitMinutes = options.waitMinutes;
    var episode = {
      id: uid(),
      startedAt: now,
      endedAt: null,
      lowThresholdMgdl: options.lowThresholdMgdl,
      targetGrams: targetGrams,
      waitMinutes: waitMinutes,
      overMargin: options.overMargin,
      cycles: [makeCycle(1, now, waitMinutes, targetGrams)],
      readings: [],
      tags: [],
      note: ''
    };
    if (isNum(options.readingMgdl)) {
      episode.readings.push({ at: now, mgdl: options.readingMgdl, source: 'start' });
    }
    return episode;
  }

  function addCarb(episode, entry, now) {
    var cycle = currentCycle(episode);
    if (!cycle) return episode;
    var carb = {
      id: entry.id || uid(),
      grams: roundTo(entry.grams, 1),
      name: String(entry.name || '').slice(0, LIMITS.nameLength),
      at: isNum(entry.at) ? entry.at : now
    };
    var updatedCycle = Object.assign({}, cycle, { carbs: cycle.carbs.concat(carb) });
    updatedCycle.overTreated = isOverTreated(cycleTotal(updatedCycle), episode.targetGrams, episode.overMargin);
    return Object.assign({}, episode, {
      cycles: episode.cycles.slice(0, -1).concat(updatedCycle)
    });
  }

  function undoLastCarb(episode) {
    if (!episode || !Array.isArray(episode.cycles)) return episode;
    var cycles = episode.cycles.slice();
    for (var i = cycles.length - 1; i >= 0; i -= 1) {
      var cycle = cycles[i];
      if (!cycle.carbs || !cycle.carbs.length) continue;
      var carbs = cycle.carbs.slice(0, -1);
      cycles[i] = Object.assign({}, cycle, {
        carbs: carbs,
        overTreated: isOverTreated(cycleTotal({ carbs: carbs }), episode.targetGrams, episode.overMargin)
      });
      return Object.assign({}, episode, { cycles: cycles });
    }
    return episode;
  }

  function startCycle(episode, now) {
    var index = episode.cycles.length + 1;
    return Object.assign({}, episode, {
      cycles: episode.cycles.concat(makeCycle(index, now, episode.waitMinutes, episode.targetGrams))
    });
  }

  function addReading(episode, mgdl, now, source) {
    var reading = {
      at: isNum(now) ? now : Date.now(),
      mgdl: roundTo(mgdl, 2),
      source: source === 'start' ? 'start' : 'recheck'
    };
    return Object.assign({}, episode, {
      readings: episode.readings.concat(reading)
    });
  }

  function finishEpisode(episode, now) {
    return Object.assign({}, episode, {
      endedAt: isNum(episode.endedAt) ? episode.endedAt : now
    });
  }

  function episodeSummary(episode) {
    return {
      cycles: episode.cycles.length,
      totalCarbs: roundTo(episodeTotal(episode), 1),
      lowestMgdl: episodeLowest(episode),
      durationMs: episodeDuration(episode),
      overTreated: episodeOverTreated(episode)
    };
  }

  /* ---------- stats ---------- */

  function startOfWeek(timestamp) {
    var date = new Date(timestamp);
    date.setHours(0, 0, 0, 0);
    var shift = (date.getDay() + 6) % 7; // Monday is the first day
    date.setDate(date.getDate() - shift);
    return date.getTime();
  }

  function addDays(timestamp, days) {
    var date = new Date(timestamp);
    date.setDate(date.getDate() + days);
    return date.getTime();
  }

  function computeStats(episodes, options) {
    var opts = options || {};
    var weekCount = opts.weeks || 8;
    var now = isNum(opts.now) ? opts.now : Date.now();
    var list = (Array.isArray(episodes) ? episodes : []).filter(function (episode) {
      return episode && isNum(episode.startedAt);
    });

    var thisWeekStart = startOfWeek(now);
    var buckets = [];
    for (var i = weekCount - 1; i >= 0; i -= 1) {
      var start = addDays(thisWeekStart, -7 * i);
      buckets.push({ start: start, end: addDays(start, 7), count: 0 });
    }
    list.forEach(function (episode) {
      for (var b = 0; b < buckets.length; b += 1) {
        if (episode.startedAt >= buckets[b].start && episode.startedAt < buckets[b].end) {
          buckets[b].count += 1;
          return;
        }
      }
    });

    var totals = list.map(episodeTotal);
    var avgCarbs = totals.length ? totals.reduce(function (a, b) { return a + b; }, 0) / totals.length : 0;
    var overCount = list.filter(episodeOverTreated).length;
    var durations = list
      .filter(function (episode) { return isNum(episode.endedAt) && episode.endedAt >= episode.startedAt; })
      .map(function (episode) { return episode.endedAt - episode.startedAt; });
    var avgRecoveryMs = durations.length
      ? durations.reduce(function (a, b) { return a + b; }, 0) / durations.length
      : 0;

    var tagCounts = {};
    list.forEach(function (episode) {
      (episode.tags || []).forEach(function (tag) {
        if (TAGS.indexOf(tag) !== -1) tagCounts[tag] = (tagCounts[tag] || 0) + 1;
      });
    });
    var tagList = Object.keys(tagCounts).map(function (tag) {
      return { tag: tag, count: tagCounts[tag] };
    }).sort(function (a, b) {
      return b.count - a.count || a.tag.localeCompare(b.tag);
    });

    return {
      totalEpisodes: list.length,
      weeks: buckets,
      avgCarbs: roundTo(avgCarbs, 1),
      overCount: overCount,
      overPct: list.length ? (overCount / list.length) * 100 : 0,
      avgRecoveryMs: avgRecoveryMs,
      tags: tagList
    };
  }

  /* ---------- backup, calendar and trend helpers ---------- */

  function backupStatus(lastBackupAt, episodeCount, now, intervalDays) {
    var at = isNum(now) ? now : Date.now();
    var interval = isNum(intervalDays) ? intervalDays : 30;
    var count = isNum(episodeCount) ? Math.max(0, Math.round(episodeCount)) : 0;
    if (!count) return { state: 'empty', due: false, daysSince: null };
    if (!isNum(lastBackupAt) || lastBackupAt <= 0 || lastBackupAt > at + 24 * 60 * 60 * 1000) {
      return { state: 'never', due: true, daysSince: null };
    }
    var days = Math.floor(Math.max(0, at - lastBackupAt) / (24 * 60 * 60 * 1000));
    if (days >= interval) return { state: 'stale', due: true, daysSince: days };
    return { state: 'current', due: false, daysSince: days };
  }

  function icsDate(ms) {
    return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }

  function icsEscape(value) {
    return String(value == null ? '' : value)
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  function icsFold(line) {
    var text = String(line);
    var output = [];
    while (text.length > 73) {
      output.push(text.slice(0, 73));
      text = ' ' + text.slice(73);
    }
    output.push(text);
    return output.join('\r\n');
  }

  function buildIcs(options) {
    var opts = options || {};
    var start = isNum(opts.start) ? opts.start : Date.now() + 30 * 60000;
    var end = isNum(opts.end) && opts.end > start ? opts.end : start + 15 * 60000;
    var now = isNum(opts.now) ? opts.now : Date.now();
    var uid = String(opts.uid || ('hypotimer-' + now)).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 80) || 'hypotimer';
    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Hypo Timer//Recheck reminder//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:' + uid + '@hypotimer',
      'DTSTAMP:' + icsDate(now),
      'DTSTART:' + icsDate(start),
      'DTEND:' + icsDate(end),
      'SUMMARY:' + icsEscape(opts.title || 'Recheck glucose'),
      'DESCRIPTION:' + icsEscape(opts.description || ''),
      'TRANSP:OPAQUE',
      'BEGIN:VALARM',
      'TRIGGER:PT0M',
      'ACTION:DISPLAY',
      'DESCRIPTION:' + icsEscape(opts.title || 'Recheck glucose'),
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ];
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }

  function computeTrend(episodes, options) {
    var opts = options || {};
    var weekCount = isNum(opts.weeks) && opts.weeks > 0 ? Math.round(opts.weeks) : 8;
    var now = isNum(opts.now) ? opts.now : Date.now();
    var currentStart = addDays(startOfWeek(now), -7 * (weekCount - 1));
    var previousStart = addDays(currentStart, -7 * weekCount);
    var currentEnd = addDays(startOfWeek(now), 7);
    var list = (Array.isArray(episodes) ? episodes : []).filter(function (episode) {
      return episode && isNum(episode.startedAt) &&
        episode.startedAt >= previousStart && episode.startedAt < currentEnd;
    });
    var current = list.filter(function (episode) {
      return episode.startedAt >= currentStart;
    });
    var previous = list.filter(function (episode) {
      return episode.startedAt < currentStart;
    });

    function avgCarbs(items) {
      if (!items.length) return 0;
      var total = items.reduce(function (sum, episode) { return sum + episodeTotal(episode); }, 0);
      return roundTo(total / items.length, 1);
    }

    function overPct(items) {
      if (!items.length) return 0;
      return roundTo(items.filter(episodeOverTreated).length / items.length * 100, 1);
    }

    var deltaPct = previous.length
      ? roundTo((current.length - previous.length) / previous.length * 100, 1)
      : null;
    return {
      weeks: weekCount,
      currentCount: current.length,
      previousCount: previous.length,
      deltaPct: deltaPct,
      currentAvgCarbs: avgCarbs(current),
      previousAvgCarbs: avgCarbs(previous),
      currentOverPct: overPct(current),
      previousOverPct: overPct(previous),
      available: current.length >= 2 && previous.length >= 2
    };
  }

  /* ---------- import / export ---------- */

  function asString(value, maxLength) {
    return typeof value === 'string' ? value.slice(0, maxLength) : '';
  }

  function sanitizePresets(raw, defaults) {
    var list = Array.isArray(raw) ? raw.slice(0, LIMITS.maxPresets) : defaults;
    var output = [];
    (list || []).forEach(function (preset, index) {
      if (!preset || !isNum(preset.grams) || preset.grams <= 0) return;
      output.push({
        id: typeof preset.id === 'string' && preset.id ? preset.id.slice(0, 40) : 'p' + (index + 1),
        key: typeof preset.key === 'string' ? preset.key.slice(0, 40) : '',
        name: asString(preset.name, LIMITS.nameLength),
        grams: roundTo(clamp(preset.grams, LIMITS.carbGrams.min, LIMITS.carbGrams.max), 1)
      });
    });
    if (!output.length) {
      output = defaults.map(function (preset) {
        return Object.assign({}, preset);
      });
    }
    return output;
  }

  function sanitizePhone(value) {
    if (typeof value !== 'string') return '';
    var cleaned = value.trim().replace(/[^0-9+()\s-]/g, '');
    return cleaned.slice(0, 20);
  }

  function sanitizeLang(value, fallback) {
    var code = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(code)) return code;
    return typeof fallback === 'string' && fallback ? fallback : 'en';
  }

  function sanitizeSettings(raw, defaults) {
    var input = raw && typeof raw === 'object' ? raw : {};
    return {
      lang: sanitizeLang(input.lang, defaults.lang),
      units: input.units === 'mmol/L' ? 'mmol/L' : 'mg/dL',
      lowThresholdMgdl: roundTo(clamp(
        isNum(input.lowThresholdMgdl) ? input.lowThresholdMgdl : defaults.lowThresholdMgdl,
        LIMITS.thresholdMgdl.min,
        LIMITS.thresholdMgdl.max
      ), 1),
      targetGrams: roundTo(clamp(
        isNum(input.targetGrams) ? input.targetGrams : defaults.targetGrams,
        LIMITS.targetGrams.min,
        LIMITS.targetGrams.max
      ), 1),
      waitMinutes: clamp(Math.round(
        isNum(input.waitMinutes) ? input.waitMinutes : defaults.waitMinutes
      ), LIMITS.waitMinutes.min, LIMITS.waitMinutes.max),
      overMargin: roundTo(clamp(
        isNum(input.overMargin) ? input.overMargin : defaults.overMargin,
        LIMITS.margin.min,
        LIMITS.margin.max
      ), 2),
      presets: sanitizePresets(input.presets, defaults.presets),
      sound: typeof input.sound === 'boolean' ? input.sound : defaults.sound,
      vibration: typeof input.vibration === 'boolean' ? input.vibration : defaults.vibration,
      emergencyNumber: sanitizePhone(input.emergencyNumber) || defaults.emergencyNumber,
      theme: ['auto', 'light', 'dark'].indexOf(input.theme) !== -1 ? input.theme : defaults.theme,
      largeText: typeof input.largeText === 'boolean' ? input.largeText : defaults.largeText
    };
  }

  function validateEpisode(raw) {
    if (!raw || typeof raw !== 'object' || !isNum(raw.startedAt)) return null;
    var threshold = clamp(
      isNum(raw.lowThresholdMgdl) ? raw.lowThresholdMgdl : 70,
      LIMITS.thresholdMgdl.min,
      LIMITS.thresholdMgdl.max
    );
    var target = clamp(
      isNum(raw.targetGrams) ? raw.targetGrams : 15,
      LIMITS.targetGrams.min,
      LIMITS.targetGrams.max
    );
    var wait = clamp(
      Math.round(isNum(raw.waitMinutes) ? raw.waitMinutes : 15),
      LIMITS.waitMinutes.min,
      LIMITS.waitMinutes.max
    );
    var margin = clamp(
      isNum(raw.overMargin) ? raw.overMargin : 1.5,
      LIMITS.margin.min,
      LIMITS.margin.max
    );

    var rawCycles = Array.isArray(raw.cycles) ? raw.cycles.slice(0, 50) : [];
    var cycles = [];
    rawCycles.forEach(function (cycle, index) {
      if (!cycle || !isNum(cycle.startedAt)) return;
      var carbs = (Array.isArray(cycle.carbs) ? cycle.carbs.slice(0, 100) : [])
        .filter(function (entry) {
          return entry && isNum(entry.grams) && entry.grams > 0 && entry.grams <= 500;
        })
        .map(function (entry) {
          return {
            id: typeof entry.id === 'string' && entry.id ? entry.id.slice(0, 64) : uid(),
            grams: roundTo(entry.grams, 1),
            name: asString(entry.name, LIMITS.nameLength),
            at: isNum(entry.at) ? entry.at : cycle.startedAt
          };
        });
      var item = {
        index: isNum(cycle.index) ? Math.max(1, Math.round(cycle.index)) : index + 1,
        startedAt: cycle.startedAt,
        endsAt: isNum(cycle.endsAt) ? cycle.endsAt : cycle.startedAt + wait * 60000,
        carbs: carbs
      };
      item.overTreated = isOverTreated(cycleTotal(item), target, margin);
      cycles.push(item);
    });
    if (!cycles.length) return null;

    var readings = (Array.isArray(raw.readings) ? raw.readings.slice(0, 50) : [])
      .filter(function (reading) {
        return reading && isNum(reading.mgdl) && reading.mgdl >= MIN_MGDL && reading.mgdl <= MAX_MGDL;
      })
      .map(function (reading) {
        return {
          at: isNum(reading.at) ? reading.at : raw.startedAt,
          mgdl: roundTo(reading.mgdl, 2),
          source: reading.source === 'start' ? 'start' : 'recheck'
        };
      });

    var tags = [];
    if (Array.isArray(raw.tags)) {
      raw.tags.forEach(function (tag) {
        if (TAGS.indexOf(tag) !== -1 && tags.indexOf(tag) === -1) tags.push(tag);
      });
    }

    var endedAt = isNum(raw.endedAt) && raw.endedAt >= raw.startedAt ? raw.endedAt : null;

    return {
      id: typeof raw.id === 'string' && raw.id.length <= 64 && raw.id ? raw.id : uid(),
      startedAt: raw.startedAt,
      endedAt: endedAt,
      lowThresholdMgdl: threshold,
      targetGrams: target,
      waitMinutes: wait,
      overMargin: margin,
      cycles: cycles,
      readings: readings,
      tags: tags.slice(0, 5),
      note: asString(raw.note, LIMITS.noteLength)
    };
  }

  function validateImport(raw) {
    if (raw == null) return { ok: false, reason: 'badSchema' };
    if (typeof raw !== 'object') return { ok: false, reason: 'badSchema' };
    if (!Array.isArray(raw)) {
      if (raw.app && raw.app !== 'hypotimer') return { ok: false, reason: 'badSchema' };
      if (isNum(raw.version) && raw.version > STORE_VERSION) return { ok: false, reason: 'tooNew' };
    }
    var source = Array.isArray(raw) ? raw : raw.episodes;
    if (!Array.isArray(source)) return { ok: false, reason: 'badSchema' };
    var episodes = [];
    source.slice(0, 5000).forEach(function (item) {
      var episode = validateEpisode(item);
      if (episode) episodes.push(episode);
    });
    if (!episodes.length) return { ok: false, reason: 'noEpisodes' };
    var settings = (!Array.isArray(raw) && raw.settings && typeof raw.settings === 'object') ? raw.settings : null;
    return { ok: true, episodes: episodes, settings: settings };
  }

  function exportPayload(settings, episodes) {
    return {
      app: 'hypotimer',
      version: STORE_VERSION,
      exportedAt: new Date().toISOString(),
      settings: settings,
      episodes: episodes
    };
  }

  function csvEscape(value) {
    var text = value == null ? '' : String(value);
    // Stop spreadsheet formula injection from imported notes or labels.
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    if (/[",\n\r;]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  }

  function toCsv(episodes) {
    var header = [
      'started_at', 'ended_at', 'duration_min', 'cycles', 'total_carbs_g',
      'lowest_mgdl', 'over_treated', 'tags', 'note'
    ];
    var rows = (Array.isArray(episodes) ? episodes : []).map(function (episode) {
      var summary = episodeSummary(episode);
      return [
        new Date(episode.startedAt).toISOString(),
        episode.endedAt ? new Date(episode.endedAt).toISOString() : '',
        Math.round(summary.durationMs / 60000),
        summary.cycles,
        summary.totalCarbs,
        summary.lowestMgdl == null ? '' : roundTo(summary.lowestMgdl, 1),
        summary.overTreated ? 'yes' : 'no',
        (episode.tags || []).join(' '),
        episode.note || ''
      ];
    });
    var lines = [header].concat(rows).map(function (row) {
      return row.map(csvEscape).join(',');
    });
    return '\ufeff' + lines.join('\r\n') + '\r\n';
  }

  global.HT = global.HT || {};
  global.HT.core = {
    VERSION: '1.1.0',
    MMOL_TO_MGDL: MMOL_TO_MGDL,
    MIN_MGDL: MIN_MGDL,
    MAX_MGDL: MAX_MGDL,
    STORE_VERSION: STORE_VERSION,
    PHASES: PHASES,
    TRANSITIONS: TRANSITIONS,
    TAGS: TAGS,
    LIMITS: LIMITS,
    toMgdl: toMgdl,
    fromMgdl: fromMgdl,
    isPlausibleMgdl: isPlausibleMgdl,
    parseGlucoseInput: parseGlucoseInput,
    formatGlucose: formatGlucose,
    unitRangeLabel: unitRangeLabel,
    roundTo: roundTo,
    clamp: clamp,
    uid: uid,
    formatClock: formatClock,
    timerRemaining: timerRemaining,
    timerFraction: timerFraction,
    servoEndsAt: servoEndsAt,
    milestoneFor: milestoneFor,
    canTransition: canTransition,
    cycleTotal: cycleTotal,
    episodeTotal: episodeTotal,
    episodeLowest: episodeLowest,
    episodeDuration: episodeDuration,
    isOverTreated: isOverTreated,
    episodeOverTreated: episodeOverTreated,
    currentCycle: currentCycle,
    createEpisode: createEpisode,
    addCarb: addCarb,
    undoLastCarb: undoLastCarb,
    startCycle: startCycle,
    addReading: addReading,
    finishEpisode: finishEpisode,
    episodeSummary: episodeSummary,
    startOfWeek: startOfWeek,
    computeStats: computeStats,
    computeTrend: computeTrend,
    backupStatus: backupStatus,
    buildIcs: buildIcs,
    icsDate: icsDate,
    sanitizeSettings: sanitizeSettings,
    validateEpisode: validateEpisode,
    validateImport: validateImport,
    exportPayload: exportPayload,
    toCsv: toCsv
  };
})(window);
