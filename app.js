/* app.js - store, state machine, timer engine, views and event wiring.
   Data lives in one versioned localStorage entry. All mutations go through persist(). */
(function () {
  'use strict';

  var C = window.HT.core;
  var T = window.HTI18n;
  var S = window.HTStorage;
  var A = window.HTAudio;
  var U = window.HTui;
  var el = U.el;
  var $ = U.qs;
  var $$ = U.qsa;

  var STATE_KEY = 'hypotimer.state.v1';
  var RING_RADIUS = 104;
  var RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  var REMINDER_WINDOW = 8 * 7 * 24 * 60 * 60 * 1000;
  var BACKUP_INTERVAL_DAYS = 30;
  var BACKUP_MIN_EPISODES = 3;
  var LOCK_MAX_ATTEMPTS = 5;
  var LOCK_COOLDOWN_MS = 30000;
  var AUTO_LOCK_MS = 5 * 60 * 1000;

  var DEFAULT_SETTINGS = {
    lang: 'en',
    units: 'mg/dL',
    lowThresholdMgdl: 70,
    targetGrams: 15,
    waitMinutes: 15,
    overMargin: 1.5,
    presets: [
      { id: 'p1', key: 'glucose_tablet', name: '', grams: 4 },
      { id: 'p2', key: 'juice', name: '', grams: 10 },
      { id: 'p3', key: 'sugar_cube', name: '', grams: 3 },
      { id: 'p4', key: 'honey', name: '', grams: 5 }
    ],
    sound: true,
    vibration: true,
    emergencyNumber: '112',
    theme: 'auto',
    largeText: false
  };

  var loadIssues = { corrupt: false, dropped: 0 };
  var storageState = {
    unavailable: false,
    corrupt: false,
    recovered: false,
    full: false,
    otherTab: false,
    dismissedFor: null
  };
  var state = loadState();
  storageState.corrupt = loadIssues.corrupt;
  storageState.recovered = !loadIssues.corrupt && loadIssues.dropped > 0;
  storageState.unavailable = !S.isPersistent();
  var view = 'home';
  var currentView = null;
  var timerHandle = null;
  var milestone = { cycleIndex: 0, announced: {} };
  var startKeypad = null;
  var recheckKeypad = null;
  var recheckLocked = false;
  var recheckPanelKind = null;
  var resolvedRenderedId = null;
  var reminderAlerting = false;
  var guardTimes = Object.create(null);
  var pendingAction = readPendingAction();
  var updateState = { waiting: null, reloading: false, dismissed: false, hadController: false };
  var lockAttempts = 0;
  var lockWaitUntil = 0;
  var lockAttemptTimer = null;
  var hiddenAt = null;
  var forgotArmed = false;
  var forgotTimer = null;

  function readPendingAction() {
    try {
      var action = new URLSearchParams(window.location.search).get('action');
      return ['start', 'history', 'settings'].indexOf(action) === -1 ? null : action;
    } catch (error) {
      return null;
    }
  }

  function sanitizeSecurity(raw) {
    var input = raw && typeof raw === 'object' ? raw : {};
    var salt = typeof input.salt === 'string' ? input.salt : '';
    var hash = typeof input.hash === 'string' ? input.hash : '';
    var enabled = !!input.enabled && /^[a-f0-9]{16,64}$/.test(salt) && /^[a-f0-9]{64}$/.test(hash);
    var failedAttempts = typeof input.failedAttempts === 'number' && input.failedAttempts > 0
      ? Math.min(10, Math.round(input.failedAttempts))
      : 0;
    var lockedUntil = enabled && typeof input.lockedUntil === 'number' && input.lockedUntil > 0
      ? Math.min(input.lockedUntil, Date.now() + 60 * 60 * 1000)
      : 0;
    return {
      enabled: enabled,
      salt: enabled ? salt : '',
      hash: enabled ? hash : '',
      updatedAt: enabled && typeof input.updatedAt === 'number' ? input.updatedAt : 0,
      failedAttempts: enabled ? failedAttempts : 0,
      lockedUntil: lockedUntil
    };
  }

  /* ---------- state ---------- */

  function loadState() {
    var readResult = S.read(STATE_KEY);
    var raw = readResult.value;
    loadIssues.corrupt = !!readResult.corrupt;
    if (raw != null && (typeof raw !== 'object' || Array.isArray(raw))) {
      loadIssues.corrupt = true;
      raw = null;
    }

    var settings = C.sanitizeSettings(raw ? raw.settings : null, DEFAULT_SETTINGS);
    settings.lang = T.normalizeLang(settings.lang);
    var history = [];
    if (raw && Array.isArray(raw.history)) {
      raw.history.forEach(function (item) {
        var episode = C.validateEpisode(item);
        if (episode) history.push(episode);
      });
      if (history.length < raw.history.length) {
        loadIssues.dropped += raw.history.length - history.length;
      }
    } else if (raw && raw.history != null) {
      loadIssues.dropped += 1;
    }
    history.sort(function (a, b) { return b.startedAt - a.startedAt; });

    var sessionRaw = raw && raw.session && typeof raw.session === 'object' ? raw.session : {};
    var episode = sessionRaw.episode ? C.validateEpisode(sessionRaw.episode) : null;
    var phase = ['IDLE', 'TREATING', 'RECHECK', 'RESOLVED'].indexOf(sessionRaw.phase) !== -1
      ? sessionRaw.phase
      : 'IDLE';
    if (sessionRaw.episode && !episode && phase !== 'IDLE') loadIssues.dropped += 1;
    if (phase === 'IDLE' || !episode) {
      phase = 'IDLE';
      episode = null;
    }
    var reminderEndsAt = typeof sessionRaw.reminderEndsAt === 'number' && sessionRaw.reminderEndsAt > 0
      ? sessionRaw.reminderEndsAt
      : null;
    if (reminderEndsAt && reminderEndsAt < Date.now() - REMINDER_WINDOW) reminderEndsAt = null;

    return {
      version: C.STORE_VERSION,
      onboarded: !!(raw && raw.onboarded),
      settings: settings,
      history: history,
      lastBackupAt: raw && typeof raw.lastBackupAt === 'number' && raw.lastBackupAt > 0 && raw.lastBackupAt <= Date.now()
        ? raw.lastBackupAt
        : null,
      security: sanitizeSecurity(raw ? raw.security : null),
      session: {
        phase: phase,
        episode: episode,
        reminderEndsAt: reminderEndsAt
      }
    };
  }

  function persist() {
    var ok = S.set(STATE_KEY, state);
    if (!ok && !storageState.unavailable) {
      if (!storageState.full) {
        storageState.full = true;
        storageState.dismissedFor = null;
      }
    } else if (ok && storageState.full) {
      storageState.full = false;
    }
    renderStorageWarning();
    return ok;
  }

  function currentStorageWarning() {
    if (storageState.unavailable) return 'unavailable';
    if (storageState.corrupt) return 'corrupt';
    if (storageState.recovered) return 'recovered';
    if (storageState.full) return 'full';
    if (storageState.otherTab) return 'otherTab';
    return null;
  }

  function renderStorageWarning() {
    var bar = $('#storageWarning');
    if (!bar) return;
    var type = currentStorageWarning();
    if (!type || storageState.dismissedFor === type) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    $('#storageWarningText').textContent = t('storage.' + type);
  }

  function dismissStorageWarning() {
    var type = currentStorageWarning();
    if (!type) return;
    storageState.dismissedFor = type;
    renderStorageWarning();
    var main = $('#main');
    if (main) main.focus();
  }

  /* ---------- formatting ---------- */

  function t(key, vars) {
    return T.translate(state.settings.lang, key, vars);
  }

  function locale() {
    return T.getLanguage(state.settings.lang).locale || 'en-GB';
  }

  function decimalComma() {
    return !!T.getLanguage(state.settings.lang).decimalComma;
  }

  function fmtNum(value, digits) {
    var options = {
      maximumFractionDigits: digits == null ? 1 : digits,
      minimumFractionDigits: 0
    };
    try {
      return new Intl.NumberFormat(locale(), options).format(value);
    } catch (error) {
      return String(value);
    }
  }

  function gramsValue(grams) {
    var digits = Math.abs(grams - Math.round(grams)) < 0.001 ? 0 : 1;
    return t('common.gramsValue', { n: fmtNum(grams, digits) });
  }

  function unitLabel() {
    return state.settings.units === 'mmol/L' ? t('unit.mmol') : t('unit.mgdl');
  }

  function localizeDigits(text) {
    return decimalComma() ? String(text).replace('.', ',') : String(text);
  }

  function glucoseText(mgdl) {
    var text = C.formatGlucose(mgdl, state.settings.units);
    if (text === '') return '—';
    return localizeDigits(text);
  }

  function glucoseWithUnit(mgdl) {
    return glucoseText(mgdl) + ' ' + unitLabel();
  }

  function rangeLabel() {
    var label = C.unitRangeLabel(state.settings.units);
    return decimalComma() ? label.replace(/\./g, ',') : label;
  }

  function thresholdLabel() {
    return glucoseWithUnit(state.session.episode ? state.session.episode.lowThresholdMgdl : state.settings.lowThresholdMgdl);
  }

  function fmtInput(value) {
    var text = String(C.roundTo(Number(value), 2));
    return decimalComma() ? text.replace('.', ',') : text;
  }

  function timeText(timestamp) {
    try {
      return new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' })
        .format(new Date(timestamp));
    } catch (error) {
      return new Date(timestamp).toLocaleTimeString();
    }
  }

  function dateTimeText(timestamp) {
    try {
      return new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' })
        .format(new Date(timestamp));
    } catch (error) {
      try {
        return new Intl.DateTimeFormat(locale(), {
          year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
        }).format(new Date(timestamp));
      } catch (inner) {
        return String(new Date(timestamp));
      }
    }
  }

  function dateShort(timestamp) {
    try {
      return new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' })
        .format(new Date(timestamp));
    } catch (error) {
      return new Date(timestamp).toLocaleDateString();
    }
  }

  function durationText(ms) {
    if (!isFinite(ms) || ms <= 0) return t('common.lessThanMinute');
    if (ms < 60000) return t('common.lessThanMinute');
    var totalMinutes = Math.round(ms / 60000);
    if (totalMinutes < 60) return t('common.minutes', { n: totalMinutes });
    var hours = Math.floor(totalMinutes / 60);
    var minutes = totalMinutes % 60;
    return t('common.hoursMinutes', { h: hours, m: minutes });
  }

  function dateStamp() {
    var now = new Date();
    var month = String(now.getMonth() + 1).padStart(2, '0');
    var day = String(now.getDate()).padStart(2, '0');
    return now.getFullYear() + '-' + month + '-' + day;
  }

  function presetLabel(preset) {
    if (preset.name) return preset.name;
    var key = 'preset.' + (preset.key || '');
    var pack = T.dict[T.defaultLang] || {};
    if (preset.key && pack[key]) return t(key);
    return t('preset.custom');
  }

  function parseDecimal(text) {
    if (typeof text !== 'string') return null;
    var cleaned = text.trim().replace(',', '.');
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(cleaned)) return null;
    var number = Number(cleaned);
    return isFinite(number) ? number : null;
  }

  function guard(key, ms) {
    var now = Date.now();
    var windowMs = ms || 400;
    if (guardTimes[key] && now - guardTimes[key] < windowMs) return false;
    guardTimes[key] = now;
    return true;
  }

  /* ---------- chrome ---------- */

  function applySettingsToDocument() {
    var settings = state.settings;
    var root = document.documentElement;
    var language = T.getLanguage(settings.lang);
    root.lang = language.code;
    root.dir = language.dir || 'ltr';
    if (settings.theme === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', settings.theme);
    root.classList.toggle('large-text', !!settings.largeText);

    var dark = settings.theme === 'dark';
    if (settings.theme === 'auto' && window.matchMedia) {
      dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#101614' : '#F7F6F2');
  }

  function applyStaticTranslations() {
    $$('[data-i18n]').forEach(function (node) {
      node.textContent = t(node.dataset.i18n);
    });
    $$('[data-i18n-placeholder]').forEach(function (node) {
      node.setAttribute('placeholder', t(node.dataset.i18nPlaceholder));
    });
    $$('[data-i18n-aria]').forEach(function (node) {
      node.setAttribute('aria-label', t(node.dataset.i18nAria));
    });
    document.title = t('app.name') + ' · ' + t('app.tagline');
  }

  function phaseToView() {
    switch (state.session.phase) {
      case 'TREATING': return 'treating';
      case 'RECHECK': return 'recheck';
      case 'RESOLVED': return 'resolved';
      default: return 'home';
    }
  }

  function showView(name) {
    var changed = currentView !== name;
    $$('[data-view]').forEach(function (section) {
      section.hidden = section.dataset.view !== name;
    });
    currentView = name;
    if (changed) {
      var active = document.querySelector('[data-view="' + name + '"]');
      if (active) {
        var heading = active.querySelector('h1');
        if (heading) {
          heading.setAttribute('tabindex', '-1');
          try { heading.focus({ preventScroll: true }); } catch (error) { heading.focus(); }
        }
      }
      window.scrollTo(0, 0);
    }
  }

  function render() {
    applySettingsToDocument();
    if (state.session.phase !== 'IDLE' && view !== 'settings') view = phaseToView();
    if (state.session.phase === 'IDLE' &&
      ['home', 'start', 'history', 'stats', 'settings'].indexOf(view) === -1) {
      view = 'home';
    }
    showView(view);
    updateEmergencyStrip();
    renderReminderBanner();
    renderBackupNudge();
    if (view === 'home') renderHome();
    else if (view === 'start') renderStart();
    else if (view === 'treating') renderTreating();
    else if (view === 'recheck') renderRecheck();
    else if (view === 'resolved') renderResolved();
    else if (view === 'history') renderHistory();
    else if (view === 'stats') renderStats();
    else if (view === 'settings') renderSettings();
  }

  function updateEmergencyStrip() {
    var strip = $('#emergencyStrip');
    var active = state.session.phase === 'TREATING' || state.session.phase === 'RECHECK';
    strip.hidden = !active;
    if (!active) return;
    var number = state.settings.emergencyNumber || '112';
    $('#emergencyText').textContent = t('emergency.strip', { number: number });
    var call = $('#emergencyCall');
    call.textContent = t('emergency.call', { number: number });
    var dial = String(number).replace(/[^0-9+]/g, '');
    if (dial) {
      call.setAttribute('href', 'tel:' + dial);
      call.removeAttribute('aria-disabled');
    } else {
      call.removeAttribute('href');
      call.setAttribute('aria-disabled', 'true');
    }
    strip.setAttribute('aria-label', t('emergency.label'));
  }

  function announce(message) {
    var live = $('#liveRegion');
    if (!live) return;
    live.textContent = '';
    window.setTimeout(function () { live.textContent = message; }, 60);
  }

  /* ---------- home ---------- */

  function addMiniStat(container, label, value) {
    var wrapper = el('div', { class: 'mini-stat' });
    wrapper.appendChild(el('dt', { text: label }));
    wrapper.appendChild(el('dd', { text: value }));
    container.appendChild(wrapper);
  }

  function fillChartTable(mount, caption, firstHeader, secondHeader, rows) {
    if (!mount) return;
    U.clear(mount);
    var table = el('table');
    table.appendChild(el('caption', { text: caption }));
    var head = el('thead');
    var headRow = el('tr');
    headRow.appendChild(el('th', { text: firstHeader, attrs: { scope: 'col' } }));
    headRow.appendChild(el('th', { text: secondHeader, attrs: { scope: 'col' } }));
    head.appendChild(headRow);
    table.appendChild(head);
    var body = el('tbody');
    rows.forEach(function (row) {
      var tr = el('tr');
      tr.appendChild(el('th', { text: row.label, attrs: { scope: 'row' } }));
      tr.appendChild(el('td', { text: String(row.value) }));
      body.appendChild(tr);
    });
    table.appendChild(body);
    mount.appendChild(table);
  }

  function renderHome() {
    var card = $('#lastEpisode');
    var episode = state.history[0];
    if (!episode) {
      card.hidden = true;
    } else {
      card.hidden = false;
      var summary = C.episodeSummary(episode);
      $('#lastEpisodeDate').textContent = dateTimeText(episode.startedAt);
      $('#lastLowest').textContent = summary.lowestMgdl == null
        ? t('resolved.noReading')
        : glucoseWithUnit(summary.lowestMgdl);
      $('#lastCycles').textContent = String(summary.cycles);
      $('#lastCarbs').textContent = gramsValue(summary.totalCarbs);
      $('#lastRecovery').textContent = durationText(summary.durationMs);
      $('#lastOverBadge').hidden = !summary.overTreated;
    }
    renderReminderBanner();
  }

  function renderReminderBanner() {
    var banner = $('#reminderBanner');
    if (!banner) return;
    var endsAt = state.session.reminderEndsAt;
    if (!endsAt) {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    var due = endsAt <= Date.now();
    $('#reminderText').textContent = due
      ? t('home.reminderDue')
      : t('home.reminder', { time: timeText(endsAt) });
    $('#btnReminderCancel').textContent = t('home.reminderCancel');
  }

  /* ---------- start ---------- */

  function openStart() {
    if (state.session.phase !== 'IDLE') return;
    view = 'start';
    if (startKeypad) {
      startKeypad.setUnit(state.settings.units);
      startKeypad.reset();
    }
    render();
  }

  function openSettingsView() {
    // A ringing recheck alarm must not keep going behind another view.
    if (state.session.phase === 'RECHECK') stopAlert();
    view = 'settings';
    render();
  }

  function renderStart() {
    $('#startUnit').textContent = unitLabel();
    $('#startRange').textContent = t('common.range', { range: rangeLabel() });
    updateStartDisplay(startKeypad ? startKeypad.getValue() : '');
  }

  function updateStartDisplay(value) {
    var display = $('#startDisplayValue');
    if (!display) return;
    display.textContent = value ? localizeDigits(value) : '—';
    display.setAttribute('aria-label', value ? value + ' ' + unitLabel() : t('start.displayLabel'));
    var mgdl = C.parseGlucoseInput(value, state.settings.units);
    var error = $('#startError');
    var showError = !!value && mgdl == null;
    error.textContent = showError ? t('start.invalid', { range: rangeLabel() }) : '';
    error.hidden = !showError;
    $('#btnStartConfirm').disabled = mgdl == null;
  }

  function beginEpisode(readingMgdl) {
    if (!guard('beginEpisode', 600)) return;
    if (state.session.phase !== 'IDLE') return;
    var settings = state.settings;
    state.session.episode = C.createEpisode({
      now: Date.now(),
      targetGrams: settings.targetGrams,
      waitMinutes: settings.waitMinutes,
      overMargin: settings.overMargin,
      lowThresholdMgdl: settings.lowThresholdMgdl,
      readingMgdl: readingMgdl
    });
    state.session.phase = 'TREATING';
    milestone = { cycleIndex: 0, announced: {} };
    persist();
    A.unlock();
    A.requestWakeLock();
    view = 'treating';
    render();
    startTimerLoop();
    announce(t('timer.announceStart', { time: settings.waitMinutes }));
  }

  /* ---------- treating ---------- */

  function renderTreating() {
    var episode = state.session.episode;
    if (!episode) return;
    var cycle = C.currentCycle(episode);
    if (!cycle) return;
    var cycleGrams = C.cycleTotal(cycle);

    $('#cycleBadge').textContent = t('treating.cycle', { n: cycle.index });
    $('#treatingWait').textContent = t('treating.wait', { time: episode.waitMinutes });
    $('#cycleTotalValue').textContent = gramsValue(cycleGrams);
    $('#cycleProgress').textContent = t('treating.cycleProgress', {
      total: fmtNum(cycleGrams, 1),
      target: fmtNum(episode.targetGrams, 1)
    });
    $('#episodeTotalValue').textContent = gramsValue(C.episodeTotal(episode));
    $('#episodeTotalHint').textContent = t('treating.episodeHint');

    var over = C.isOverTreated(cycleGrams, episode.targetGrams, episode.overMargin);
    var banner = $('#overTreatBanner');
    banner.hidden = !over;
    if (over) {
      $('#overTreatText').textContent = t('overTreat.warning', { grams: fmtNum(cycleGrams, 1) });
    }

    renderPresets();
    renderCarbLog(cycle);

    var hasCarbs = episode.cycles.some(function (item) { return item.carbs.length > 0; });
    $('#btnUndo').disabled = !hasCarbs;
    $('#customGrams').setAttribute('placeholder', t('treating.customPlaceholder'));
    $('#customGrams').setAttribute('aria-label', t('treating.customLabel'));
    $('#btnAddCustom').textContent = t('treating.add');
    $('#btnUndo').textContent = t('treating.undo');
    $('#btnCheckNow').textContent = t('treating.checkNow');
    $('#btnDiscard').textContent = t('treating.discard');
    $('#logTitle').textContent = t('treating.logTitle');
    $('#logHint').textContent = t('treating.logHint');

    var remaining = C.timerRemaining(cycle.endsAt, Date.now());
    updateTimerUI(remaining, episode.waitMinutes * 60000);
  }

  function renderPresets() {
    var grid = $('#presetGrid');
    U.clear(grid);
    var presets = state.settings.presets;
    if (!presets.length) {
      grid.appendChild(el('p', { class: 'muted', text: t('treating.empty') }));
      return;
    }
    presets.forEach(function (preset) {
      var label = presetLabel(preset);
      var button = el('button', {
        type: 'button',
        class: 'preset-btn',
        attrs: { 'aria-label': label + ', ' + gramsValue(preset.grams) }
      });
      button.appendChild(el('span', { class: 'preset-name', text: label }));
      button.appendChild(el('span', { class: 'preset-grams', text: gramsValue(preset.grams) }));
      button.addEventListener('click', function () {
        addCarbs(preset.grams, label);
      });
      grid.appendChild(button);
    });
  }

  function renderCarbLog(cycle) {
    var list = $('#carbLog');
    U.clear(list);
    if (!cycle.carbs.length) {
      list.appendChild(el('li', { class: 'log-empty', text: t('treating.empty') }));
      return;
    }
    cycle.carbs.slice().reverse().forEach(function (entry) {
      var item = el('li', { class: 'log-item' });
      item.appendChild(el('span', { class: 'log-grams', text: gramsValue(entry.grams) }));
      item.appendChild(el('span', { class: 'log-name', text: entry.name || t('preset.custom') }));
      item.appendChild(el('span', { class: 'log-time', text: timeText(entry.at) }));
      list.appendChild(item);
    });
  }

  function addCarbs(grams, name) {
    if (!guard('addCarbs', 350)) return;
    var episode = state.session.episode;
    if (!episode) return;
    if (!isFinite(grams) || grams <= 0) return;
    var cycle = C.currentCycle(episode);
    var nextTotal = C.cycleTotal(cycle) + grams;
    var needsConfirm = C.isOverTreated(nextTotal, episode.targetGrams, episode.overMargin);

    function commit() {
      state.session.episode = C.addCarb(state.session.episode, {
        grams: grams,
        name: name,
        at: Date.now()
      });
      persist();
      render();
      announce(t('treating.logged', { grams: fmtNum(grams, 1), name: name }));
    }

    if (needsConfirm) {
      U.confirm({
        title: t('overTreat.confirmTitle'),
        body: t('overTreat.confirmBody', {
          total: fmtNum(nextTotal, 1),
          target: fmtNum(episode.targetGrams, 1)
        }),
        confirmLabel: t('overTreat.confirmYes'),
        cancelLabel: t('overTreat.confirmNo')
      }).then(function (ok) {
        if (ok) commit();
      });
    } else {
      commit();
    }
  }

  function addCustomCarbs() {
    var input = $('#customGrams');
    var error = $('#customError');
    var grams = parseDecimal(input.value);
    if (grams == null || grams < C.LIMITS.carbGrams.min || grams > C.LIMITS.carbGrams.max) {
      error.textContent = t('settings.rangeError', {
        min: fmtNum(C.LIMITS.carbGrams.min, 1),
        max: fmtNum(C.LIMITS.carbGrams.max, 0)
      });
      error.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    error.hidden = true;
    error.textContent = '';
    input.removeAttribute('aria-invalid');
    addCarbs(grams, t('preset.custom'));
    input.value = '';
  }

  function undoLastCarb() {
    if (!guard('undoCarbs', 300)) return;
    var episode = state.session.episode;
    if (!episode) return;
    var hasCarbs = episode.cycles.some(function (cycle) { return cycle.carbs.length > 0; });
    if (!hasCarbs) {
      U.toast(t('treating.undoEmpty'));
      return;
    }
    state.session.episode = C.undoLastCarb(episode);
    persist();
    render();
    U.toast(t('treating.undone'));
  }

  function openRecheckNow() {
    if (state.session.phase !== 'TREATING') return;
    enterRecheck(false);
  }

  function discardEpisode() {
    if (!guard('discard', 600)) return;
    U.confirm({
      title: t('treating.discard'),
      body: t('history.deleteBody'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      stopAlert();
      stopTimerLoop();
      A.releaseWakeLock();
      state.session.episode = null;
      state.session.phase = 'IDLE';
      persist();
      view = 'home';
      render();
    });
  }

  /* ---------- timer engine ---------- */

  function startTimerLoop() {
    stopTimerLoop();
    tick();
    timerHandle = window.setInterval(tick, 250);
  }

  function stopTimerLoop() {
    if (timerHandle) {
      window.clearInterval(timerHandle);
      timerHandle = null;
    }
  }

  function tick() {
    if (state.session.phase !== 'TREATING') {
      stopTimerLoop();
      return;
    }
    var episode = state.session.episode;
    if (!episode) {
      stopTimerLoop();
      return;
    }
    var cycle = C.currentCycle(episode);
    if (!cycle) return;
    var duration = episode.waitMinutes * 60000;
    var now = Date.now();
    var endsAt = C.servoEndsAt(cycle.endsAt, now, duration);
    if (endsAt !== cycle.endsAt) {
      // The clock moved backwards. Keep the cycle inside its real length.
      var cycles = episode.cycles.slice(0, -1).concat(Object.assign({}, cycle, { endsAt: endsAt }));
      state.session.episode = Object.assign({}, episode, { cycles: cycles });
      persist();
      cycle = cycles[cycles.length - 1];
    }
    var remaining = C.timerRemaining(cycle.endsAt, now);
    updateTimerUI(remaining, duration);
    handleMilestones(remaining, duration, cycle);
    if (remaining <= 0) enterRecheck(true);
  }

  function updateTimerUI(remaining, duration) {
    var timeEl = $('#timerTime');
    if (!timeEl) return;
    var clock = C.formatClock(remaining);
    timeEl.textContent = clock;
    timeEl.classList.toggle('is-urgent', remaining > 0 && remaining <= 60000);
    var ring = $('#ringProgress');
    if (ring) {
      var fraction = C.timerFraction(remaining, duration);
      ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);
      ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - fraction));
    }
  }

  function handleMilestones(remaining, duration, cycle) {
    if (milestone.cycleIndex !== cycle.index) {
      milestone = {
        cycleIndex: cycle.index,
        announced: {
          five: remaining <= 300000,
          one: remaining <= 60000
        }
      };
      return;
    }
    if (remaining <= 0) {
      milestone.announced.five = true;
      milestone.announced.one = true;
      return;
    }
    if (!milestone.announced.five && duration > 300000 && remaining <= 300000) {
      milestone.announced.five = true;
      // Never say "5 minutes" and "1 minute" in the same tick.
      if (remaining > 60000) announce(t('timer.announceFive'));
    }
    if (!milestone.announced.one && remaining <= 60000) {
      milestone.announced.one = true;
      milestone.announced.five = true;
      announce(t('timer.announceOne'));
    }
  }

  function requestWake() {
    A.requestWakeLock();
  }

  /* ---------- recheck ---------- */

  function enterRecheck(fromTimer) {
    if (state.session.phase !== 'TREATING') return;
    state.session.phase = 'RECHECK';
    stopTimerLoop();
    A.releaseWakeLock();
    recheckLocked = false;
    recheckPanelKind = null;
    persist();
    view = 'recheck';
    render();
    if (recheckKeypad) recheckKeypad.reset();
    $('#recheckError').textContent = '';
    $('#recheckError').hidden = true;
    announce(fromTimer === false ? t('recheck.title') : t('timer.announceEnd'));
    if (fromTimer !== false) startAlert();
  }

  function renderRecheck() {
    var episode = state.session.episode;
    if (!episode) return;
    $('#recheckUnit').textContent = unitLabel();
    $('#recheckRange').textContent = t('common.range', { range: rangeLabel() });
    updateRecheckDisplay(recheckKeypad ? recheckKeypad.getValue() : '');
    $('#recheckInput').hidden = recheckLocked;
    $('#recheckPanel').hidden = !recheckLocked;
    if (recheckLocked) {
      var readings = episode.readings;
      var lastReading = readings[readings.length - 1];
      if (recheckPanelKind === 'stillLow' && lastReading) {
        $('#recheckPanelTitle').textContent = t('recheck.stillLowTitle');
        $('#recheckPanelBody').textContent = t('recheck.stillLowBody', {
          value: glucoseWithUnit(lastReading.mgdl),
          threshold: thresholdLabel()
        });
      } else {
        $('#recheckPanelTitle').textContent = t('recheck.skipTitle');
        $('#recheckPanelBody').textContent = t('recheck.skipBody');
      }
      $('#btnRepeat').textContent = t('recheck.repeat');
      $('#btnFinishEpisode').textContent = t('recheck.finish');
      window.setTimeout(function () {
        var repeat = $('#btnRepeat');
        if (repeat && !repeat.disabled) repeat.focus();
      }, 40);
    }
  }

  function updateRecheckDisplay(value) {
    var display = $('#recheckDisplayValue');
    if (!display) return;
    display.textContent = value ? localizeDigits(value) : '—';
    display.setAttribute('aria-label', value ? value + ' ' + unitLabel() : t('recheck.entryLabel'));
    var mgdl = C.parseGlucoseInput(value, state.settings.units);
    var error = $('#recheckError');
    var showError = !!value && mgdl == null;
    error.textContent = showError ? t('recheck.invalid', { range: rangeLabel() }) : '';
    error.hidden = !showError;
    $('#btnRecheckSave').disabled = mgdl == null || recheckLocked;
  }

  function startAlert() {
    var settings = state.settings;
    A.startAlarm({ sound: settings.sound, vibration: settings.vibration });
    A.notify(t('treating.alertTitle'), t('recheck.alertLive'), 'hypotimer-recheck');
    var banner = $('#recheckAlert');
    if (banner) banner.hidden = false;
  }

  function stopAlert() {
    A.stopAlarm();
    var banner = $('#recheckAlert');
    if (banner) banner.hidden = true;
  }

  function showRecheckPanel(kind) {
    recheckLocked = true;
    recheckPanelKind = kind;
    render();
  }

  function saveRecheck() {
    if (recheckLocked) return;
    if (!guard('saveRecheck', 500)) return;
    var mgdl = C.parseGlucoseInput(recheckKeypad ? recheckKeypad.getValue() : '', state.settings.units);
    if (mgdl == null) {
      var error = $('#recheckError');
      error.textContent = t('recheck.invalid', { range: rangeLabel() });
      error.hidden = false;
      return;
    }
    var episode = state.session.episode;
    stopAlert();
    state.session.episode = C.addReading(episode, mgdl, Date.now(), 'recheck');
    persist();
    if (mgdl < episode.lowThresholdMgdl) {
      announce(t('recheck.stillLowTitle'));
      showRecheckPanel('stillLow');
    } else {
      announce(t('recheck.resolvedTitle'));
      finishToResolved();
    }
  }

  function skipRecheck() {
    if (!guard('skipRecheck', 500)) return;
    stopAlert();
    showRecheckPanel('skipped');
  }

  function repeatTreatment() {
    if (!guard('repeatTreatment', 600)) return;
    if (state.session.phase !== 'RECHECK') return;
    stopAlert();
    var episode = state.session.episode;
    state.session.episode = C.startCycle(episode, Date.now());
    state.session.phase = 'TREATING';
    milestone = { cycleIndex: 0, announced: {} };
    recheckLocked = false;
    recheckPanelKind = null;
    persist();
    view = 'treating';
    render();
    startTimerLoop();
    A.unlock();
    A.requestWakeLock();
    announce(t('timer.announceStart', { time: episode.waitMinutes }));
  }

  function finishToResolved() {
    stopAlert();
    A.releaseWakeLock();
    state.session.episode = C.finishEpisode(state.session.episode, Date.now());
    state.session.phase = 'RESOLVED';
    persist();
    view = 'resolved';
    render();
  }

  /* ---------- resolved ---------- */

  function renderResolved() {
    var episode = state.session.episode;
    if (!episode) return;
    var summary = C.episodeSummary(episode);
    var statsList = $('#resolvedStats');
    U.clear(statsList);
    addMiniStat(statsList, t('resolved.recovery'), durationText(summary.durationMs));
    addMiniStat(statsList, t('resolved.cycles'), String(summary.cycles));
    addMiniStat(statsList, t('resolved.carbs'), gramsValue(summary.totalCarbs));
    addMiniStat(statsList, t('resolved.lowest'),
      summary.lowestMgdl == null ? t('resolved.noReading') : glucoseWithUnit(summary.lowestMgdl));
    $('#resolvedOverBadge').hidden = !summary.overTreated;

    var list = $('#resolvedReadings');
    U.clear(list);
    if (!episode.readings.length) {
      list.appendChild(el('li', { class: 'muted', text: t('resolved.noReading') }));
    } else {
      episode.readings.forEach(function (reading) {
        var item = el('li', { class: 'reading-item' });
        item.appendChild(el('span', { class: 'reading-time', text: timeText(reading.at) }));
        item.appendChild(el('span', { class: 'reading-amount', text: glucoseWithUnit(reading.mgdl) }));
        list.appendChild(item);
      });
    }

    var noteInput = $('#resolvedNote');
    var previousNote = resolvedRenderedId === episode.id ? noteInput.value : (episode.note || '');
    var previousTags = resolvedRenderedId === episode.id ? readCheckedTags() : (episode.tags || []);
    noteInput.value = previousNote;
    buildTagInputs(previousTags);
    resolvedRenderedId = episode.id;

    var reminderStatus = $('#resolvedReminderStatus');
    if (state.session.reminderEndsAt) {
      reminderStatus.textContent = t('resolved.remindSet', { time: timeText(state.session.reminderEndsAt) });
    } else {
      reminderStatus.textContent = '';
    }
    $('#btnResolvedSave').textContent = t('resolved.save');
    $('#btnRemind30').textContent = t('resolved.remind30');
    $('#btnRemind60').textContent = t('resolved.remind60');
  }

  function readCheckedTags() {
    return $$('input[name="resolvedTags"]:checked').map(function (input) { return input.value; });
  }

  function buildTagInputs(selected) {
    var container = $('#resolvedTags');
    U.clear(container);
    C.TAGS.forEach(function (tag) {
      var label = el('label', { class: 'tag-toggle' });
      var input = el('input', { type: 'checkbox', value: tag });
      input.name = 'resolvedTags';
      input.checked = selected.indexOf(tag) !== -1;
      label.appendChild(input);
      label.appendChild(el('span', { text: t('tags.' + tag) }));
      container.appendChild(label);
    });
  }

  function saveResolved() {
    if (!guard('saveResolved', 800)) return;
    var episode = state.session.episode;
    if (!episode) return;
    episode = C.finishEpisode(episode, Date.now());
    episode.note = String($('#resolvedNote').value || '').slice(0, C.LIMITS.noteLength);
    episode.tags = readCheckedTags();
    state.history = state.history.filter(function (item) { return item.id !== episode.id; });
    state.history.unshift(episode);
    state.history.sort(function (a, b) { return b.startedAt - a.startedAt; });
    state.session.episode = null;
    state.session.phase = 'IDLE';
    resolvedRenderedId = null;
    persist();
    view = 'home';
    render();
    U.toast(t('resolved.saved'));
  }

  function setReminder(minutes) {
    state.session.reminderEndsAt = Date.now() + minutes * 60000;
    reminderAlerting = false;
    persist();
    var reminderStatus = $('#resolvedReminderStatus');
    reminderStatus.textContent = t('resolved.remindSet', { time: timeText(state.session.reminderEndsAt) });
    renderReminderBanner();
    U.toast(t('reminder.set', { time: timeText(state.session.reminderEndsAt) }));
  }

  function cancelReminder() {
    A.stopAlarm();
    reminderAlerting = false;
    state.session.reminderEndsAt = null;
    persist();
    renderReminderBanner();
    if (view === 'home') renderHome();
  }

  function checkReminder() {
    var endsAt = state.session.reminderEndsAt;
    if (!endsAt) return;
    // An active episode and its alarm always take priority over a reminder.
    if (state.session.phase === 'TREATING' || state.session.phase === 'RECHECK') return;
    var dialog = $('#appDialog');
    if (dialog && dialog.open) return;
    if (Date.now() >= endsAt && !reminderAlerting) fireReminder();
  }

  function fireReminder() {
    reminderAlerting = true;
    A.startAlarm({ sound: state.settings.sound, vibration: state.settings.vibration });
    A.notify(t('reminder.title'), t('reminder.body'), 'hypotimer-reminder');
    U.openDialog({
      title: t('reminder.title'),
      body: t('reminder.body'),
      actions: [{ label: t('reminder.dismiss'), value: 'ok', primary: true }]
    }).then(function () {
      A.stopAlarm();
      reminderAlerting = false;
      state.session.reminderEndsAt = null;
      persist();
      renderReminderBanner();
    });
  }

  /* ---------- history ---------- */

  function buildEpisodeCard(episode) {
    var summary = C.episodeSummary(episode);
    var card = el('article', { class: 'episode-card' });
    var head = el('div', { class: 'episode-head' });
    head.appendChild(el('span', { class: 'episode-date', text: dateTimeText(episode.startedAt) }));
    if (summary.overTreated) {
      head.appendChild(el('span', { class: 'badge badge-warn', text: t('history.overBadge') }));
    }
    card.appendChild(head);

    var grid = el('dl', { class: 'mini-grid' });
    addMiniStat(grid, t('resolved.lowest'),
      summary.lowestMgdl == null ? t('resolved.noReading') : glucoseWithUnit(summary.lowestMgdl));
    addMiniStat(grid, t('resolved.cycles'), String(summary.cycles));
    addMiniStat(grid, t('resolved.carbs'), gramsValue(summary.totalCarbs));
    addMiniStat(grid, t('resolved.recovery'), durationText(summary.durationMs));
    card.appendChild(grid);

    if (episode.tags.length) {
      var tags = el('div', { class: 'tag-row' });
      episode.tags.forEach(function (tag) {
        tags.appendChild(el('span', { class: 'tag-chip', text: t('tags.' + tag) }));
      });
      card.appendChild(tags);
    }
    if (episode.note) {
      card.appendChild(el('p', { class: 'episode-note', text: episode.note }));
    }

    var actions = el('div', { class: 'episode-actions' });
    var edit = el('button', {
      type: 'button',
      class: 'btn btn-secondary btn-small',
      text: t('common.edit'),
      dataset: { action: 'edit', id: episode.id },
      attrs: { 'aria-label': t('history.editAria', { date: dateTimeText(episode.startedAt) }) }
    });
    var remove = el('button', {
      type: 'button',
      class: 'btn btn-ghost btn-small',
      text: t('common.delete'),
      dataset: { action: 'delete', id: episode.id },
      attrs: { 'aria-label': t('history.deleteAria', { date: dateTimeText(episode.startedAt) }) }
    });
    actions.appendChild(edit);
    actions.appendChild(remove);
    card.appendChild(actions);
    return card;
  }

  function renderHistory() {
    var list = $('#historyList');
    U.clear(list);
    var isEmpty = state.history.length === 0;
    $('#historyEmpty').hidden = !isEmpty;
    $('#btnPrintHistory').hidden = isEmpty;
    state.history.forEach(function (episode) {
      list.appendChild(buildEpisodeCard(episode));
    });
    renderBackupHealth();
  }

  function deleteEpisode(id) {
    var episode = state.history.find(function (item) { return item.id === id; });
    if (!episode) return;
    U.confirm({
      title: t('history.deleteTitle'),
      body: [t('history.deleteBody'), backupWarningText()].filter(Boolean).join(' '),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      state.history = state.history.filter(function (item) { return item.id !== id; });
      persist();
      render();
      U.toast(t('history.deletedOne'));
    });
  }

  function openEditEpisode(episode) {
    var units = state.settings.units;
    var content = el('div', { class: 'form-stack' });
    var readings = [];

    if (episode.readings.length) {
      content.appendChild(el('h3', { class: 'form-heading', text: t('edit.readings') }));
      episode.readings.forEach(function (reading, index) {
        var field = el('label', { class: 'field' });
        field.appendChild(el('span', {
          class: 'field-label',
          text: t('resolved.readings') + ' ' + (index + 1) + ' · ' + timeText(reading.at)
        }));
        var input = el('input', {
          type: 'text',
          inputmode: 'decimal',
          class: 'input',
          value: C.formatGlucose(reading.mgdl, units)
        });
        field.appendChild(input);
        content.appendChild(field);
        readings.push({ input: input, reading: reading });
      });
      content.appendChild(el('p', { class: 'field-hint', text: t('common.range', { range: rangeLabel() }) }));
    }

    content.appendChild(el('h3', { class: 'form-heading', text: t('edit.note') }));
    var noteInput = el('textarea', {
      class: 'input textarea',
      rows: '3',
      maxlength: '1000',
      attrs: { 'aria-label': t('edit.note') }
    });
    noteInput.value = episode.note || '';
    content.appendChild(noteInput);

    content.appendChild(el('h3', { class: 'form-heading', text: t('edit.tags') }));
    var tagWrap = el('div', { class: 'tag-row' });
    C.TAGS.forEach(function (tag) {
      var label = el('label', { class: 'tag-toggle' });
      var input = el('input', { type: 'checkbox', value: tag });
      input.name = 'editTags';
      input.checked = episode.tags.indexOf(tag) !== -1;
      label.appendChild(input);
      label.appendChild(el('span', { text: t('tags.' + tag) }));
      tagWrap.appendChild(label);
    });
    content.appendChild(tagWrap);
    var error = el('p', { class: 'field-error', attrs: { role: 'alert' } });
    content.appendChild(error);

    U.openDialog({
      title: t('edit.title'),
      content: content,
      dismissValue: null,
      actions: [
        { label: t('common.cancel'), value: null },
        {
          label: t('edit.save'),
          value: 'save',
          primary: true,
          onClick: function () {
            var nextReadings = [];
            for (var i = 0; i < readings.length; i += 1) {
              var raw = readings[i].input.value.trim();
              if (!raw) continue;
              var mgdl = C.parseGlucoseInput(raw, units);
              if (mgdl == null) {
                error.textContent = t('edit.invalid');
                readings[i].input.focus();
                return false;
              }
              nextReadings.push({
                at: readings[i].reading.at,
                mgdl: mgdl,
                source: readings[i].reading.source
              });
            }
            var nextTags = [];
            $$('input[name="editTags"]:checked', content).forEach(function (input) {
              nextTags.push(input.value);
            });
            episode.readings = nextReadings;
            episode.tags = nextTags;
            episode.note = noteInput.value.slice(0, C.LIMITS.noteLength);
            state.history = state.history.map(function (item) {
              return item.id === episode.id ? episode : item;
            });
            persist();
            render();
            U.toast(t('edit.saved'));
            return true;
          }
        }
      ]
    });
  }

  function backupStatus() {
    return C.backupStatus(state.lastBackupAt, state.history.length, Date.now(), BACKUP_INTERVAL_DAYS);
  }

  function backupWarningText() {
    return backupStatus().due ? t('backup.deleteWarning') : '';
  }

  function renderBackupNudge() {
    var nudge = $('#backupNudge');
    if (!nudge) return;
    var status = backupStatus();
    var show = status.due && state.history.length >= BACKUP_MIN_EPISODES;
    nudge.hidden = !show;
    if (show) {
      $('#backupNudgeText').textContent = t('backup.nudge', { n: state.history.length });
    }
  }

  function renderBackupHealth() {
    var card = $('#backupCard');
    if (!card) return;
    var status = backupStatus();
    var badge = $('#backupBadge');
    badge.hidden = !status.due;
    badge.textContent = t('backup.dueBadge');
    var message;
    if (status.state === 'empty') message = t('backup.empty');
    else if (status.state === 'never') message = t('backup.never');
    else if (status.state === 'stale') message = t('backup.stale', { days: status.daysSince });
    else if (status.daysSince === 0) message = t('backup.today');
    else message = t('backup.current', { days: status.daysSince });
    if (state.lastBackupAt && status.state !== 'empty') {
      message += ' ' + t('backup.last', { date: dateTimeText(state.lastBackupAt) });
    }
    $('#backupStatus').textContent = message;
    card.classList.toggle('backup-due', status.due);
  }

  function download(filename, text, mime, message) {
    try {
      var blob = new Blob([text], { type: mime });
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
      U.toast(message || t('history.exported'));
      return true;
    } catch (error) {
      U.toast(t('errors.exportFailed'), 'warn');
      return false;
    }
  }

  function exportJson() {
    var payload = C.exportPayload(state.settings, state.history);
    var ok = download('hypotimer-' + dateStamp() + '.json', JSON.stringify(payload, null, 2), 'application/json');
    if (ok) {
      state.lastBackupAt = Date.now();
      persist();
      renderBackupHealth();
      renderBackupNudge();
    }
  }

  function exportCsv() {
    download('hypotimer-' + dateStamp() + '.csv', C.toCsv(state.history), 'text/csv');
  }

  function addToCalendar() {
    var episode = state.session.episode;
    if (!episode) return;
    var start = state.session.reminderEndsAt && state.session.reminderEndsAt > Date.now()
      ? state.session.reminderEndsAt
      : Date.now() + 30 * 60000;
    start = Math.ceil(start / 60000) * 60000;
    var ics = C.buildIcs({
      start: start,
      end: start + 15 * 60000,
      now: Date.now(),
      uid: 'recheck-' + episode.id,
      title: t('calendar.eventTitle'),
      description: t('calendar.eventBody')
    });
    download(
      'hypotimer-recheck-' + dateStamp() + '.ics',
      ics,
      'text/calendar;charset=utf-8',
      t('calendar.added', { time: timeText(start) })
    );
  }

  function confirmImport(result) {
    var content = el('div', { class: 'form-stack' });
    content.appendChild(el('p', { text: t('history.importBody', { n: result.episodes.length }) }));
    if (result.episodes.length) {
      var times = result.episodes.map(function (item) { return item.startedAt; });
      var first = Math.min.apply(null, times);
      var last = Math.max.apply(null, times);
      content.appendChild(el('p', {
        class: 'field-hint',
        text: t('history.importPreview', { first: dateShort(first), last: dateShort(last) })
      }));
      var over = result.episodes.filter(C.episodeOverTreated).length;
      if (over) {
        content.appendChild(el('p', {
          class: 'field-hint',
          text: t('history.importOver', { n: over })
        }));
      }
    }
    if (backupStatus().due) {
      content.appendChild(el('p', { class: 'notice', text: t('backup.deleteWarning') }));
    }
    return U.openDialog({
      title: t('history.importTitle'),
      content: content,
      dismissValue: false,
      actions: [
        { label: t('common.cancel'), value: false },
        { label: t('history.importApply'), value: true, primary: true }
      ]
    }).then(function (value) { return value === true; });
  }

  function showImportError(reasonKey, literalMessage) {
    U.openDialog({
      title: t('history.importJson'),
      body: literalMessage || t('history.importError', { reason: t('import.' + reasonKey) }),
      actions: [{ label: t('common.ok'), value: 'ok', primary: true }]
    });
  }

  function importFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      U.toast(t('errors.fileTooLarge'), 'warn');
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var parsed;
      try {
        parsed = JSON.parse(String(reader.result));
      } catch (error) {
        showImportError('badJson');
        return;
      }
      var result = C.validateImport(parsed);
      if (!result.ok) {
        showImportError(result.reason);
        return;
      }
      confirmImport(result).then(function (ok) {
        if (!ok) return;
        var existing = Object.create(null);
        state.history.forEach(function (item) { existing[item.id] = true; });
        result.episodes.forEach(function (item) {
          var episode = item;
          if (existing[episode.id]) {
            episode = Object.assign({}, episode, { id: C.uid() });
          }
          existing[episode.id] = true;
          state.history.push(episode);
        });
        state.history.sort(function (a, b) { return b.startedAt - a.startedAt; });
        if (result.settings) {
          state.settings = C.sanitizeSettings(result.settings, DEFAULT_SETTINGS);
          state.settings.lang = T.normalizeLang(state.settings.lang);
          applyStaticTranslations();
          applySettingsToDocument();
          setKeypadUnits();
          refreshKeypadLabels();
        }
        persist();
        render();
        U.toast(t('history.imported', { n: result.episodes.length }));
      });
    };
    reader.onerror = function () {
      showImportError(null, t('errors.readFile'));
    };
    reader.readAsText(file);
  }

  function deleteAllData() {
    U.confirm({
      title: t('history.deleteAllTitle'),
      body: [t('history.deleteAllBody'), backupWarningText()].filter(Boolean).join(' '),
      confirmLabel: t('history.deleteAllConfirm'),
      cancelLabel: t('common.cancel'),
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      state.history = [];
      state.lastBackupAt = null;
      state.security = sanitizeSecurity(null);
      state.session = { phase: 'IDLE', episode: null, reminderEndsAt: null };
      state.settings = C.sanitizeSettings(null, DEFAULT_SETTINGS);
      state.settings.lang = T.normalizeLang(state.settings.lang);
      state.onboarded = true;
      S.remove(STATE_KEY);
      persist();
      applyStaticTranslations();
      applySettingsToDocument();
      setKeypadUnits();
      refreshKeypadLabels();
      view = 'home';
      render();
      U.toast(t('history.deletedAll'));
    });
  }

  /* ---------- stats ---------- */

  function renderStats() {
    var stats = C.computeStats(state.history, { weeks: 8, now: Date.now() });
    var isEmpty = state.history.length === 0;
    $('#statsEmpty').hidden = !isEmpty;
    $('#statsContent').hidden = isEmpty;
    $('#btnPrintStats').hidden = isEmpty;
    if (isEmpty) {
      U.clear($('#chartWeeks'));
      U.clear($('#chartTags'));
      U.clear($('#chartWeeksData'));
      U.clear($('#chartTagsData'));
      return;
    }
    renderInsights();
    $('#statsCount').textContent = String(stats.totalEpisodes);
    $('#statAvgCarbs').textContent = gramsValue(stats.avgCarbs);
    $('#statOverPct').textContent = Math.round(stats.overPct) + '%';
    $('#statOverDetail').textContent = t('stats.overOf', {
      n: stats.overCount,
      total: stats.totalEpisodes
    });
    $('#statAvgRecovery').textContent = stats.avgRecoveryMs
      ? durationText(stats.avgRecoveryMs)
      : t('stats.none');
    $('#statsWeeksCaption').textContent = t('stats.lastWeeks', { n: 8 });

    var weekRows = stats.weeks.map(function (bucket) {
      return { label: dateShort(bucket.start), value: bucket.count };
    });
    U.weeklyChart($('#chartWeeks'), {
      ariaLabel: t('stats.chartWeeks', { n: 8 }),
      rows: weekRows
    });
    fillChartTable(
      $('#chartWeeksData'),
      t('stats.perWeek'),
      t('stats.weekColumn'),
      t('stats.episodesColumn'),
      weekRows.map(function (row) {
        return { label: t('stats.weekOf', { date: row.label }), value: row.value };
      })
    );

    if (stats.tags.length) {
      $('#statsTagsEmpty').hidden = true;
      var tagRows = stats.tags.map(function (item) {
        return { label: t('tags.' + item.tag), value: item.count };
      });
      U.tagChart($('#chartTags'), {
        ariaLabel: t('stats.chartTags'),
        rows: tagRows
      });
      fillChartTable(
        $('#chartTagsData'),
        t('stats.tags'),
        t('stats.tagColumn'),
        t('stats.countColumn'),
        tagRows
      );
    } else {
      U.clear($('#chartTags'));
      U.clear($('#chartTagsData'));
      $('#statsTagsEmpty').hidden = false;
    }
  }

  function timeZoneLabel() {
    var zone = 'local';
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
    } catch (error) { /* keep fallback */ }
    var offsetMinutes = -new Date().getTimezoneOffset();
    var sign = offsetMinutes >= 0 ? '+' : '-';
    var abs = Math.abs(offsetMinutes);
    var hours = String(Math.floor(abs / 60)).padStart(2, '0');
    var minutes = String(abs % 60).padStart(2, '0');
    return { zone: zone, offset: 'UTC' + sign + hours + ':' + minutes };
  }

  function renderInsights() {
    var trend = C.computeTrend(state.history, { weeks: 8, now: Date.now() });
    var zone = timeZoneLabel();
    $('#statsTimeZone').textContent = t('insights.timeZone', {
      zone: zone.zone,
      offset: zone.offset
    });
    var text;
    if (!trend.available) {
      text = t('insights.insufficient', { n: 4 });
      $('#statsTrendCarbs').textContent = '';
    } else {
      if (trend.currentCount === trend.previousCount) {
        text = t('insights.same', { current: trend.currentCount });
      } else if (trend.currentCount > trend.previousCount) {
        text = t('insights.increase', {
          pct: fmtNum(Math.abs(trend.deltaPct), 1),
          current: trend.currentCount,
          previous: trend.previousCount
        });
      } else {
        text = t('insights.decrease', {
          pct: fmtNum(Math.abs(trend.deltaPct), 1),
          current: trend.currentCount,
          previous: trend.previousCount
        });
      }
      $('#statsTrendCarbs').textContent = t('insights.carbsTrend', {
        current: gramsValue(trend.currentAvgCarbs),
        previous: gramsValue(trend.previousAvgCarbs)
      });
    }
    $('#statsTrend').textContent = text;
  }

  /* ---------- printable clinician summary ---------- */

  function renderPrintReport(kind) {
    var now = Date.now();
    var stats = C.computeStats(state.history, { weeks: 8, now: now });
    var zone = timeZoneLabel();
    $('#printTitle').textContent = kind === 'stats' ? t('report.statsTitle') : t('report.historyTitle');
    $('#printMeta').textContent = t('report.generated', {
      date: dateTimeText(now),
      zone: zone.zone + ' (' + zone.offset + ')'
    });
    $('#printDisclaimer').textContent = t('report.disclaimer');

    var summary = $('#printSummary');
    U.clear(summary);
    var facts = el('dl', { class: 'print-facts' });
    [
      [t('stats.episodes'), String(stats.totalEpisodes)],
      [t('stats.avgCarbs'), gramsValue(stats.avgCarbs)],
      [t('stats.overPct'), Math.round(stats.overPct) + '% (' + stats.overCount + '/' + stats.totalEpisodes + ')'],
      [t('stats.avgRecovery'), stats.avgRecoveryMs ? durationText(stats.avgRecoveryMs) : t('stats.none')]
    ].forEach(function (pair) {
      var item = el('div');
      item.appendChild(el('dt', { text: pair[0] }));
      item.appendChild(el('dd', { text: pair[1] }));
      facts.appendChild(item);
    });
    summary.appendChild(facts);

    var body = $('#printBody');
    U.clear(body);
    var rows = state.history.slice(0, 200);
    if (!rows.length) {
      body.appendChild(el('p', { class: 'muted', text: t('report.noEpisodes') }));
      return;
    }
    var table = el('table', { class: 'print-table' });
    table.appendChild(el('caption', { text: t('report.tableCaption') }));
    var head = el('thead');
    var headRow = el('tr');
    [
      t('report.date'),
      t('resolved.lowest'),
      t('resolved.cycles'),
      t('resolved.carbs'),
      t('resolved.recovery'),
      t('history.overBadge')
    ].forEach(function (label) {
      headRow.appendChild(el('th', { text: label, attrs: { scope: 'col' } }));
    });
    head.appendChild(headRow);
    table.appendChild(head);
    var tbody = el('tbody');
    rows.forEach(function (episode) {
      var item = C.episodeSummary(episode);
      var tr = el('tr');
      tr.appendChild(el('th', { text: dateTimeText(episode.startedAt), attrs: { scope: 'row' } }));
      tr.appendChild(el('td', { text: item.lowestMgdl == null ? t('resolved.noReading') : glucoseWithUnit(item.lowestMgdl) }));
      tr.appendChild(el('td', { text: String(item.cycles) }));
      tr.appendChild(el('td', { text: gramsValue(item.totalCarbs) }));
      tr.appendChild(el('td', { text: durationText(item.durationMs) }));
      tr.appendChild(el('td', { text: item.overTreated ? t('common.yes') : t('common.no') }));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    body.appendChild(table);
    if (state.history.length > rows.length) {
      body.appendChild(el('p', { class: 'muted small', text: t('report.limited', { n: rows.length }) }));
    }
  }

  function printReport(kind) {
    renderPrintReport(kind);
    window.setTimeout(function () {
      try {
        window.print();
      } catch (error) {
        U.toast(t('report.failed'), 'warn');
      }
    }, 60);
  }

  /* ---------- settings ---------- */

  function renderLanguageOptions() {
    var select = $('#setLang');
    U.clear(select);
    T.languages.forEach(function (lang) {
      var option = el('option', { value: lang.code, text: lang.label });
      option.lang = lang.code;
      select.appendChild(option);
    });
  }

  function renderSettings() {
    var settings = state.settings;
    $('#setLang').value = settings.lang;
    $$('input[name="units"]').forEach(function (input) {
      input.checked = input.value === settings.units;
    });
    $('#thresholdUnit').textContent = unitLabel();
    $('#setThreshold').value = C.formatGlucose(settings.lowThresholdMgdl, settings.units).replace('.', decimalComma() ? ',' : '.');
    $('#setThreshold').setAttribute('min', settings.units === 'mmol/L' ? '2.2' : '40');
    $('#setThreshold').setAttribute('max', settings.units === 'mmol/L' ? '10.0' : '180');
    $('#setTarget').value = fmtInput(settings.targetGrams);
    $('#setWait').value = String(settings.waitMinutes);
    $('#waitValue').textContent = t('common.minutes', { n: settings.waitMinutes });
    $('#setMargin').value = fmtInput(settings.overMargin);
    $('#setSound').checked = settings.sound;
    $('#setVibration').checked = settings.vibration;
    $('#setEmergency').value = settings.emergencyNumber;
    $('#setTheme').value = settings.theme;
    $('#setLargeText').checked = settings.largeText;
    $('#thresholdError').hidden = true;
    $('#targetError').hidden = true;
    $('#marginError').hidden = true;
    ['#setThreshold', '#setTarget', '#setMargin'].forEach(function (selector) {
      var input = $(selector);
      if (input) input.removeAttribute('aria-invalid');
    });
    renderPresetEditor();
    renderNotifyStatus();
    renderLockSettings();
    $('#storageNote').textContent = S.isPersistent() ? t('settings.dataHint') : t('errors.storage');
    $('#versionInfo').textContent = t('settings.version', { version: C.VERSION });
  }

  function renderPresetEditor() {
    var wrap = $('#presetEditor');
    U.clear(wrap);
    state.settings.presets.forEach(function (preset, index) {
      var row = el('div', { class: 'preset-row' });
      var nameInput = el('input', {
        type: 'text',
        class: 'input',
        maxlength: '40',
        value: presetLabel(preset),
        attrs: { 'aria-label': t('settings.presetName') + ' ' + (index + 1) }
      });
      var gramsInput = el('input', {
        type: 'text',
        inputmode: 'decimal',
        class: 'input input-num',
        value: fmtInput(preset.grams),
        attrs: { 'aria-label': t('settings.presetGrams') + ' ' + (index + 1) }
      });
      var remove = el('button', {
        type: 'button',
        class: 'icon-btn preset-remove',
        text: '×',
        attrs: { 'aria-label': t('settings.removePreset') + ' ' + (index + 1) }
      });
      nameInput.addEventListener('change', function () {
        preset.name = nameInput.value.trim().slice(0, C.LIMITS.nameLength);
        persist();
      });
      gramsInput.addEventListener('change', function () {
        var grams = parseDecimal(gramsInput.value);
        if (grams == null || grams < C.LIMITS.carbGrams.min || grams > C.LIMITS.carbGrams.max) {
          U.toast(t('settings.rangeError', {
            min: fmtNum(C.LIMITS.carbGrams.min, 1),
            max: fmtNum(C.LIMITS.carbGrams.max, 0)
          }), 'warn');
        } else {
          preset.grams = C.roundTo(grams, 1);
          persist();
        }
        gramsInput.value = fmtInput(preset.grams);
      });
      remove.addEventListener('click', function () {
        if (state.settings.presets.length <= C.LIMITS.minPresets) {
          U.toast(t('settings.presetLast'), 'warn');
          return;
        }
        state.settings.presets = state.settings.presets.filter(function (item) {
          return item.id !== preset.id;
        });
        persist();
        renderPresetEditor();
      });
      row.appendChild(nameInput);
      row.appendChild(gramsInput);
      row.appendChild(remove);
      wrap.appendChild(row);
    });
  }

  function addPreset() {
    if (state.settings.presets.length >= C.LIMITS.maxPresets) {
      U.toast(t('settings.presetLimit'), 'warn');
      return;
    }
    state.settings.presets.push({ id: C.uid(), key: '', name: '', grams: 5 });
    persist();
    renderPresetEditor();
    var rows = $$('.preset-row', $('#presetEditor'));
    var last = rows[rows.length - 1];
    if (last) {
      var input = last.querySelector('input');
      if (input) input.focus();
    }
  }

  function renderNotifyStatus() {
    var status = $('#notifyStatus');
    var button = $('#btnNotify');
    var permission = A.notificationPermission();
    button.textContent = t('settings.notifyRequest');
    if (permission === 'unsupported') {
      status.textContent = t('settings.notifyUnsupported');
      button.disabled = true;
    } else if (permission === 'granted') {
      status.textContent = t('settings.notifyGranted');
      button.disabled = true;
    } else if (permission === 'denied') {
      status.textContent = t('settings.notifyDenied');
      button.disabled = true;
    } else {
      status.textContent = t('settings.notifyDefault');
      button.disabled = false;
    }
  }

  function showSettingsError(id, message) {
    var node = $(id);
    node.textContent = message;
    node.hidden = false;
  }

  function saveThreshold() {
    var input = $('#setThreshold');
    var value = parseDecimal(input.value);
    var mgdl = value == null ? null : C.toMgdl(value, state.settings.units);
    if (mgdl == null || mgdl < C.LIMITS.thresholdMgdl.min || mgdl > C.LIMITS.thresholdMgdl.max) {
      showSettingsError('#thresholdError', t('settings.rangeError', {
        min: state.settings.units === 'mmol/L' ? fmtNum(2.2, 1) : '40',
        max: state.settings.units === 'mmol/L' ? fmtNum(10, 1) : '180'
      }));
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    state.settings.lowThresholdMgdl = C.roundTo(mgdl, 1);
    input.value = C.formatGlucose(state.settings.lowThresholdMgdl, state.settings.units)
      .replace('.', decimalComma() ? ',' : '.');
    $('#thresholdError').hidden = true;
    input.removeAttribute('aria-invalid');
    persist();
  }

  function saveTarget() {
    var input = $('#setTarget');
    var grams = parseDecimal(input.value);
    if (grams == null || grams < C.LIMITS.targetGrams.min || grams > C.LIMITS.targetGrams.max) {
      showSettingsError('#targetError', t('settings.rangeError', {
        min: C.LIMITS.targetGrams.min,
        max: C.LIMITS.targetGrams.max
      }));
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    state.settings.targetGrams = C.roundTo(grams, 1);
    input.value = fmtInput(state.settings.targetGrams);
    $('#targetError').hidden = true;
    input.removeAttribute('aria-invalid');
    persist();
  }

  function saveMargin() {
    var input = $('#setMargin');
    var margin = parseDecimal(input.value);
    if (margin == null || margin < C.LIMITS.margin.min || margin > C.LIMITS.margin.max) {
      showSettingsError('#marginError', t('settings.rangeError', {
        min: fmtNum(C.LIMITS.margin.min, 1),
        max: fmtNum(C.LIMITS.margin.max, 1)
      }));
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    state.settings.overMargin = C.roundTo(margin, 2);
    input.value = fmtInput(state.settings.overMargin);
    $('#marginError').hidden = true;
    input.removeAttribute('aria-invalid');
    persist();
  }

  function setKeypadUnits() {
    if (startKeypad) startKeypad.setUnit(state.settings.units);
    if (recheckKeypad) recheckKeypad.setUnit(state.settings.units);
  }

  function refreshKeypadLabels() {
    var labels = {
      keypad: t('a11y.keypad'),
      deleteDigit: t('a11y.deleteDigit'),
      decimal: t('a11y.decimal')
    };
    if (startKeypad) startKeypad.refreshLabels(labels);
    if (recheckKeypad) recheckKeypad.refreshLabels(labels);
  }

  function resetSettings() {
    U.confirm({
      title: t('settings.resetTitle'),
      body: t('settings.resetBody'),
      confirmLabel: t('settings.resetConfirm'),
      cancelLabel: t('common.cancel'),
      danger: true
    }).then(function (ok) {
      if (!ok) return;
      state.settings = C.sanitizeSettings(null, DEFAULT_SETTINGS);
      state.settings.lang = T.normalizeLang(state.settings.lang);
      persist();
      applyStaticTranslations();
      applySettingsToDocument();
      setKeypadUnits();
      refreshKeypadLabels();
      render();
      U.toast(t('settings.saved'));
    });
  }

  /* ---------- onboarding ---------- */

  function renderOnboardingLanguages(dialog) {
    var group = dialog.querySelector('#onboardingLang');
    U.clear(group);
    T.languages.forEach(function (lang) {
      var button = el('button', {
        type: 'button',
        class: 'chip',
        text: lang.label,
        dataset: { lang: lang.code },
        attrs: { 'aria-pressed': 'false' }
      });
      button.lang = lang.code;
      group.appendChild(button);
    });
  }

  function suggestedBrowserLanguage() {
    var list = navigator.languages && navigator.languages.length
      ? navigator.languages
      : [navigator.language || ''];
    for (var i = 0; i < list.length; i += 1) {
      var code = String(list[i] || '').toLowerCase().replace('_', '-');
      for (var j = 0; j < T.languages.length; j += 1) {
        var supported = T.languages[j].code;
        if (code === supported || code.indexOf(supported + '-') === 0) return supported;
      }
    }
    return null;
  }

  function updateOnboardingSuggestion(dialog) {
    var suggested = suggestedBrowserLanguage();
    var hint = $('#onboardingLangHint');
    $$('.chip-tag', dialog).forEach(function (tag) { tag.remove(); });
    if (!suggested || suggested === T.defaultLang || state.settings.lang !== T.defaultLang) {
      if (hint) hint.hidden = true;
      return;
    }
    var label = T.getLanguage(suggested).label;
    if (hint) {
      hint.hidden = false;
      hint.textContent = t('onboarding.langSuggested', { language: label });
    }
    $$('[data-lang]', dialog).forEach(function (button) {
      if (button.dataset.lang !== suggested) return;
      button.classList.add('is-suggested');
      button.setAttribute('aria-describedby', 'onboardingLangHint');
      button.appendChild(el('span', { class: 'chip-tag', text: t('onboarding.suggested') }));
    });
  }

  function showOnboarding() {
    var dialog = $('#onboarding');
    var check = $('#onboardCheck');
    var accept = $('#btnOnboardAccept');
    check.checked = false;
    accept.disabled = true;
    renderOnboardingLanguages(dialog);
    updateOnboardingSuggestion(dialog);
    dialog.addEventListener('cancel', function (event) { event.preventDefault(); });
    check.addEventListener('change', function () {
      accept.disabled = !check.checked;
    });
    accept.addEventListener('click', function () {
      if (!check.checked) return;
      state.onboarded = true;
      persist();
      try { dialog.close(); } catch (error) { dialog.removeAttribute('open'); }
      bootApp();
    });
    $$('[data-lang]', dialog).forEach(function (button) {
      button.addEventListener('click', function () {
        state.settings.lang = T.normalizeLang(button.dataset.lang);
        persist();
        applySettingsToDocument();
        applyStaticTranslations();
        refreshKeypadLabels();
        $$('[data-lang]', dialog).forEach(function (item) {
          item.setAttribute('aria-pressed', String(item.dataset.lang === state.settings.lang));
        });
        updateOnboardingSuggestion(dialog);
      });
      button.setAttribute('aria-pressed', String(button.dataset.lang === state.settings.lang));
    });
    try {
      dialog.showModal();
    } catch (error) {
      dialog.setAttribute('open', '');
    }
  }

  /* ---------- app lock ---------- */

  function lockSupported() {
    return !!(window.crypto && window.crypto.subtle && window.TextEncoder);
  }

  function bytesToHex(bytes) {
    return Array.prototype.map.call(bytes, function (byte) {
      return ('0' + byte.toString(16)).slice(-2);
    }).join('');
  }

  function randomHex(count) {
    var bytes = new Uint8Array(count);
    window.crypto.getRandomValues(bytes);
    return bytesToHex(bytes);
  }

  function pinHash(pin, salt) {
    var encoder = new TextEncoder();
    return window.crypto.subtle.importKey(
      'raw',
      encoder.encode(String(pin)),
      'PBKDF2',
      false,
      ['deriveBits']
    ).then(function (key) {
      return window.crypto.subtle.deriveBits({
        name: 'PBKDF2',
        salt: encoder.encode(salt),
        iterations: 120000,
        hash: 'SHA-256'
      }, key, 256);
    }).then(function (bits) {
      return bytesToHex(new Uint8Array(bits));
    });
  }

  function renderLockSettings() {
    var status = $('#lockStatus');
    var setup = $('#btnLockSetup');
    var disable = $('#btnLockDisable');
    if (!status || !setup || !disable) return;
    if (!lockSupported()) {
      status.textContent = t('lock.unsupported');
      setup.textContent = t('lock.set');
      setup.disabled = true;
      disable.hidden = true;
      return;
    }
    setup.disabled = false;
    if (state.security.enabled) {
      status.textContent = t('lock.statusOn');
      setup.textContent = t('lock.change');
      disable.hidden = false;
    } else {
      status.textContent = t('lock.statusOff');
      setup.textContent = t('lock.set');
      disable.hidden = true;
    }
  }

  function lockField(label, autocomplete) {
    var field = el('label', { class: 'field' });
    field.appendChild(el('span', { class: 'field-label', text: label }));
    var input = el('input', {
      type: 'password',
      inputmode: 'numeric',
      pattern: '[0-9]*',
      maxlength: '8',
      class: 'input lock-input',
      autocomplete: autocomplete || 'off',
      attrs: { 'aria-label': label }
    });
    field.appendChild(input);
    return { field: field, input: input };
  }

  function saveNewPin(newPin, confirmPin, error, currentPin) {
    if (!/^\d{4,8}$/.test(newPin)) {
      error.textContent = t('lock.pinRule');
      error.hidden = false;
      return;
    }
    if (newPin !== confirmPin) {
      error.textContent = t('lock.pinMismatch');
      error.hidden = false;
      return;
    }
    var salt = randomHex(16);
    pinHash(newPin, salt).then(function (hash) {
      state.security = {
        enabled: true,
        salt: salt,
        hash: hash,
        updatedAt: Date.now(),
        failedAttempts: 0,
        lockedUntil: 0
      };
      persist();
      var dialog = $('#appDialog');
      if (dialog && dialog.open) dialog.close();
      renderLockSettings();
      U.toast(currentPin ? t('lock.changed') : t('lock.enabled'));
    }).catch(function () {
      error.textContent = t('lock.unsupported');
      error.hidden = false;
    });
  }

  function openLockSetupDialog() {
    if (!lockSupported()) {
      U.toast(t('lock.unsupported'), 'warn');
      return;
    }
    var changing = state.security.enabled;
    var content = el('div', { class: 'form-stack' });
    var current = changing ? lockField(t('lock.current'), 'current-password') : null;
    var next = lockField(t('lock.new'), 'new-password');
    var again = lockField(t('lock.confirm'), 'new-password');
    if (current) content.appendChild(current.field);
    content.appendChild(next.field);
    content.appendChild(again.field);
    content.appendChild(el('p', { class: 'field-hint', text: t('lock.pinHint') }));
    var error = el('p', { class: 'field-error', attrs: { role: 'alert' } });
    error.hidden = true;
    content.appendChild(error);
    U.openDialog({
      title: changing ? t('lock.changeTitle') : t('lock.setTitle'),
      content: content,
      dismissValue: null,
      actions: [
        { label: t('common.cancel'), value: null },
        {
          label: t('common.save'),
          value: 'save',
          primary: true,
          onClick: function () {
            var newPin = next.input.value;
            if (!/^\d{4,8}$/.test(newPin)) {
              error.textContent = t('lock.pinRule');
              error.hidden = false;
              next.input.focus();
              return false;
            }
            if (newPin !== again.input.value) {
              error.textContent = t('lock.pinMismatch');
              error.hidden = false;
              again.input.focus();
              return false;
            }
            if (changing) {
              pinHash(current.input.value, state.security.salt).then(function (hash) {
                if (hash !== state.security.hash) {
                  error.textContent = t('lock.wrongPin');
                  error.hidden = false;
                  current.input.focus();
                  return;
                }
                saveNewPin(newPin, again.input.value, error, true);
              }).catch(function () {
                error.textContent = t('lock.unsupported');
                error.hidden = false;
              });
              return false;
            }
            saveNewPin(newPin, again.input.value, error, false);
            return false;
          }
        }
      ]
    });
  }

  function openLockDisableDialog() {
    if (!state.security.enabled) return;
    var content = el('div', { class: 'form-stack' });
    var current = lockField(t('lock.current'), 'current-password');
    content.appendChild(current.field);
    var error = el('p', { class: 'field-error', attrs: { role: 'alert' } });
    error.hidden = true;
    content.appendChild(error);
    U.openDialog({
      title: t('lock.disableTitle'),
      content: content,
      dismissValue: null,
      actions: [
        { label: t('common.cancel'), value: null },
        {
          label: t('lock.disable'),
          value: 'disable',
          danger: true,
          onClick: function () {
            pinHash(current.input.value, state.security.salt).then(function (hash) {
              if (hash !== state.security.hash) {
                error.textContent = t('lock.wrongPin');
                error.hidden = false;
                current.input.focus();
                return;
              }
              state.security = sanitizeSecurity(null);
              persist();
              var dialog = $('#appDialog');
              if (dialog && dialog.open) dialog.close();
              renderLockSettings();
              U.toast(t('lock.disabledToast'));
            }).catch(function () {
              error.textContent = t('lock.unsupported');
              error.hidden = false;
            });
            return false;
          }
        }
      ]
    });
  }

  function setMainInert(inert) {
    ['#main', '.app-bar', '#emergencyStrip', '#updateBar'].forEach(function (selector) {
      var node = $(selector);
      if (!node) return;
      if (inert) node.setAttribute('inert', '');
      else node.removeAttribute('inert');
    });
  }

  function showLockScreen() {
    var dialog = $('#lockScreen');
    if (!dialog || !lockSupported()) {
      startPhase();
      applyPendingAction();
      return;
    }
    document.body.classList.add('is-locked');
    setMainInert(true);
    lockAttempts = state.security.failedAttempts || 0;
    lockWaitUntil = state.security.lockedUntil || 0;
    if (lockWaitUntil <= Date.now()) {
      lockAttempts = 0;
      lockWaitUntil = 0;
      state.security.failedAttempts = 0;
      state.security.lockedUntil = 0;
    }
    $('#lockPin').value = '';
    forgotArmed = false;
    $('#btnLockForgot').textContent = t('lock.forgot');
    $('#lockError').hidden = true;
    $('#lockWait').hidden = true;
    $('#btnUnlock').disabled = false;
    $('#lockPin').disabled = false;
    if (!dialog.dataset.bound) {
      dialog.dataset.bound = 'true';
      dialog.addEventListener('cancel', function (event) { event.preventDefault(); });
      $('#btnUnlock').addEventListener('click', attemptUnlock);
      $('#lockPin').addEventListener('keydown', function (event) {
        if (event.key === 'Enter') {
          event.preventDefault();
          attemptUnlock();
        }
      });
      $('#btnLockForgot').addEventListener('click', handleForgotPin);
    }
    try {
      dialog.showModal();
    } catch (error) {
      document.body.classList.remove('is-locked');
      setMainInert(false);
      startPhase();
      applyPendingAction();
      return;
    }
    if (lockWaitUntil > Date.now()) startLockCooldown(lockWaitUntil);
    else window.setTimeout(function () { $('#lockPin').focus(); }, 60);
  }

  function finishUnlock() {
    var dialog = $('#lockScreen');
    try { if (dialog) dialog.close(); } catch (error) { /* already closed */ }
    document.body.classList.remove('is-locked');
    setMainInert(false);
    lockAttempts = 0;
    lockWaitUntil = 0;
    state.security.failedAttempts = 0;
    state.security.lockedUntil = 0;
    persist();
    if (lockAttemptTimer) {
      window.clearTimeout(lockAttemptTimer);
      lockAttemptTimer = null;
    }
    startPhase();
    applyPendingAction();
  }

  function startLockCooldown(until) {
    lockWaitUntil = typeof until === 'number' && until > Date.now()
      ? until
      : Date.now() + LOCK_COOLDOWN_MS;
    $('#lockPin').disabled = true;
    $('#btnUnlock').disabled = true;
    function tick() {
      var remaining = Math.ceil((lockWaitUntil - Date.now()) / 1000);
      if (remaining <= 0) {
        lockAttempts = 0;
        lockWaitUntil = 0;
        state.security.failedAttempts = 0;
        state.security.lockedUntil = 0;
        persist();
        $('#lockPin').disabled = false;
        $('#btnUnlock').disabled = false;
        $('#lockWait').hidden = true;
        $('#lockError').hidden = true;
        $('#lockPin').focus();
        return;
      }
      $('#lockWait').hidden = false;
      $('#lockWait').textContent = t('lock.cooldown', { seconds: remaining });
      lockAttemptTimer = window.setTimeout(tick, 1000);
    }
    tick();
  }

  function attemptUnlock() {
    if (Date.now() < lockWaitUntil) return;
    var input = $('#lockPin');
    var pin = input.value;
    var error = $('#lockError');
    if (!/^\d{4,8}$/.test(pin)) {
      error.textContent = t('lock.pinRule');
      error.hidden = false;
      input.focus();
      return;
    }
    $('#btnUnlock').disabled = true;
    pinHash(pin, state.security.salt).then(function (hash) {
      if (hash === state.security.hash) {
        finishUnlock();
        return;
      }
      lockAttempts += 1;
      state.security.failedAttempts = lockAttempts;
      $('#btnUnlock').disabled = false;
      input.value = '';
      if (lockAttempts >= LOCK_MAX_ATTEMPTS) {
        state.security.lockedUntil = Date.now() + LOCK_COOLDOWN_MS;
        persist();
        error.textContent = t('lock.tooMany');
        error.hidden = false;
        startLockCooldown(state.security.lockedUntil);
      } else {
        persist();
        error.textContent = t('lock.wrongPin');
        error.hidden = false;
        input.focus();
      }
    }).catch(function () {
      $('#btnUnlock').disabled = false;
      error.textContent = t('lock.unsupported');
      error.hidden = false;
    });
  }

  function handleForgotPin() {
    var button = $('#btnLockForgot');
    if (!forgotArmed) {
      forgotArmed = true;
      button.textContent = t('lock.forgotConfirm');
      if (forgotTimer) window.clearTimeout(forgotTimer);
      forgotTimer = window.setTimeout(function () {
        forgotArmed = false;
        button.textContent = t('lock.forgot');
      }, 6000);
      return;
    }
    if (forgotTimer) window.clearTimeout(forgotTimer);
    S.remove(STATE_KEY);
    window.location.reload();
  }

  /* ---------- startup ---------- */

  function startPhase() {
    if (state.session.phase === 'TREATING') {
      var cycle = C.currentCycle(state.session.episode);
      if (!cycle || C.timerRemaining(cycle.endsAt, Date.now()) <= 0) {
        enterRecheck(true);
      } else {
        view = 'treating';
        render();
        startTimerLoop();
        requestWake();
        var remaining = C.timerRemaining(cycle.endsAt, Date.now());
        announce(t('timer.resume', { time: C.formatClock(remaining) }));
      }
    } else if (state.session.phase === 'RECHECK') {
      recheckLocked = false;
      recheckPanelKind = null;
      view = 'recheck';
      render();
      if (recheckKeypad) recheckKeypad.reset();
      startAlert();
    } else if (state.session.phase === 'RESOLVED') {
      view = 'resolved';
      render();
    } else {
      view = 'home';
      render();
    }
  }

  function applyPendingAction() {
    if (!pendingAction || !state.onboarded) return;
    var action = pendingAction;
    pendingAction = null;
    if (window.history && window.history.replaceState) {
      try {
        var url = new URL(window.location.href);
        url.searchParams.delete('action');
        window.history.replaceState(null, '', url.pathname + url.search + url.hash);
      } catch (error) { /* keep the URL */ }
    }
    if (state.session.phase !== 'IDLE') return;
    if (action === 'start') {
      openStart();
    } else if (action === 'history') {
      view = 'history';
      render();
    } else if (action === 'settings') {
      openSettingsView();
    }
  }

  function bootApp() {
    if (state.security.enabled) {
      showLockScreen();
      return;
    }
    startPhase();
    applyPendingAction();
  }

  function showUpdateBar() {
    if (updateState.dismissed) return;
    var bar = $('#updateBar');
    if (!bar) return;
    bar.hidden = false;
  }

  function reloadForUpdate() {
    updateState.reloading = true;
    if (updateState.registration && updateState.registration.waiting) {
      updateState.registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    window.setTimeout(function () { window.location.reload(); }, 250);
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    var secure = location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1';
    if (!secure) return;
    updateState.hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!updateState.hadController) {
        updateState.hadController = true;
        return;
      }
      if (updateState.reloading) return;
      showUpdateBar();
    });
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(function (registration) {
        updateState.registration = registration;
        if (registration.waiting && navigator.serviceWorker.controller) showUpdateBar();
        registration.addEventListener('updatefound', function () {
          var worker = registration.installing;
          if (!worker) return;
          worker.addEventListener('statechange', function () {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              showUpdateBar();
            }
          });
        });
        registration.update().catch(function () { /* offline is fine */ });
      }).catch(function (error) {
        console.warn('[Hypo Timer] Service worker registration failed.', error);
      });
    });
  }

  /* ---------- events ---------- */

  function bindEvents() {
    $('#btnStartTreat').addEventListener('click', openStart);
    $('#btnHomeHistory').addEventListener('click', function () { view = 'history'; render(); });
    $('#btnHomeStats').addEventListener('click', function () { view = 'stats'; render(); });
    $('#btnHomeSettings').addEventListener('click', openSettingsView);
    $('#btnOpenSettings').addEventListener('click', openSettingsView);
    $('#btnReminderCancel').addEventListener('click', cancelReminder);
    $('#btnDismissStorage').addEventListener('click', dismissStorageWarning);
    $('#btnUpdateReload').addEventListener('click', reloadForUpdate);
    $('#btnUpdateLater').addEventListener('click', function () {
      updateState.dismissed = true;
      $('#updateBar').hidden = true;
    });
    $('#btnBackupNow').addEventListener('click', exportJson);
    $('#btnBackupNudge').addEventListener('click', exportJson);
    $('#btnAddCalendar').addEventListener('click', addToCalendar);
    $('#btnPrintHistory').addEventListener('click', function () { printReport('history'); });
    $('#btnPrintStats').addEventListener('click', function () { printReport('stats'); });
    $('#btnLockSetup').addEventListener('click', openLockSetupDialog);
    $('#btnLockDisable').addEventListener('click', openLockDisableDialog);

    $('#btnStartBack').addEventListener('click', function () {
      view = phaseToView();
      render();
    });
    $('#btnStartConfirm').addEventListener('click', function () {
      var mgdl = C.parseGlucoseInput(startKeypad ? startKeypad.getValue() : '', state.settings.units);
      if (mgdl == null) return;
      beginEpisode(mgdl);
    });
    $('#btnStartSkip').addEventListener('click', function () {
      if (!guard('skipStart', 600)) return;
      beginEpisode(null);
    });

    $('#btnAddCustom').addEventListener('click', addCustomCarbs);
    $('#customGrams').addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        addCustomCarbs();
      }
    });
    $('#btnUndo').addEventListener('click', undoLastCarb);
    $('#btnCheckNow').addEventListener('click', openRecheckNow);
    $('#btnDiscard').addEventListener('click', discardEpisode);

    $('#btnRecheckSave').addEventListener('click', saveRecheck);
    $('#btnRecheckSkip').addEventListener('click', skipRecheck);
    $('#btnStopAlert').addEventListener('click', stopAlert);
    $('#btnRepeat').addEventListener('click', repeatTreatment);
    $('#btnFinishEpisode').addEventListener('click', function () {
      if (!guard('finishEpisode', 600)) return;
      finishToResolved();
    });

    $('#btnResolvedSave').addEventListener('click', saveResolved);
    $('#btnRemind30').addEventListener('click', function () { setReminder(30); });
    $('#btnRemind60').addEventListener('click', function () { setReminder(60); });

    $('#btnHistoryBack').addEventListener('click', function () { view = phaseToView(); render(); });
    $('#btnStatsBack').addEventListener('click', function () { view = phaseToView(); render(); });
    $('#btnSettingsBack').addEventListener('click', function () { view = phaseToView(); render(); });

    $('#btnExportJson').addEventListener('click', exportJson);
    $('#btnExportCsv').addEventListener('click', exportCsv);
    $('#btnImportJson').addEventListener('click', function () { $('#importFile').click(); });
    $('#importFile').addEventListener('change', function () {
      var file = this.files && this.files[0];
      this.value = '';
      importFile(file);
    });
    $('#btnDeleteAll').addEventListener('click', deleteAllData);
    $('#historyList').addEventListener('click', function (event) {
      var target = event.target.closest ? event.target.closest('[data-action]') : null;
      if (!target) return;
      var id = target.dataset.id;
      if (target.dataset.action === 'edit') {
        var episode = state.history.find(function (item) { return item.id === id; });
        if (episode) openEditEpisode(episode);
      } else if (target.dataset.action === 'delete') {
        deleteEpisode(id);
      }
    });

    $('#setLang').addEventListener('change', function () {
      state.settings.lang = T.normalizeLang(this.value);
      persist();
      applyStaticTranslations();
      applySettingsToDocument();
      setKeypadUnits();
      refreshKeypadLabels();
      render();
    });

    $$('input[name="units"]').forEach(function (input) {
      input.addEventListener('change', function () {
        if (!this.checked) return;
        state.settings.units = this.value === 'mmol/L' ? 'mmol/L' : 'mg/dL';
        persist();
        setKeypadUnits();
        render();
      });
    });

    $('#setThreshold').addEventListener('change', saveThreshold);
    $('#setTarget').addEventListener('change', saveTarget);
    $('#setMargin').addEventListener('change', saveMargin);
    $('#setWait').addEventListener('input', function () {
      $('#waitValue').textContent = t('common.minutes', { n: parseInt(this.value, 10) });
    });
    $('#setWait').addEventListener('change', function () {
      var minutes = C.clamp(Math.round(Number(this.value)), C.LIMITS.waitMinutes.min, C.LIMITS.waitMinutes.max);
      state.settings.waitMinutes = minutes;
      this.value = String(minutes);
      $('#waitValue').textContent = t('common.minutes', { n: minutes });
      persist();
    });

    $('#btnAddPreset').addEventListener('click', addPreset);
    $('#setSound').addEventListener('change', function () {
      state.settings.sound = this.checked;
      persist();
    });
    $('#setVibration').addEventListener('change', function () {
      state.settings.vibration = this.checked;
      persist();
    });
    $('#btnNotify').addEventListener('click', function () {
      A.requestNotificationPermission().then(function () {
        renderNotifyStatus();
      });
    });
    $('#setEmergency').addEventListener('change', function () {
      var cleaned = this.value.replace(/[^0-9+()\s-]/g, '').slice(0, 20).trim();
      state.settings.emergencyNumber = cleaned || DEFAULT_SETTINGS.emergencyNumber;
      this.value = state.settings.emergencyNumber;
      persist();
      updateEmergencyStrip();
    });
    $('#setTheme').addEventListener('change', function () {
      state.settings.theme = ['auto', 'light', 'dark'].indexOf(this.value) !== -1 ? this.value : 'auto';
      persist();
      applySettingsToDocument();
    });
    $('#setLargeText').addEventListener('change', function () {
      state.settings.largeText = this.checked;
      persist();
      applySettingsToDocument();
    });
    $('#btnResetSettings').addEventListener('click', resetSettings);

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      var wasHiddenAt = hiddenAt;
      hiddenAt = null;
      var lockDialog = $('#lockScreen');
      var appDialog = $('#appDialog');
      var onboarding = $('#onboarding');
      if (state.security.enabled && state.onboarded && wasHiddenAt &&
        Date.now() - wasHiddenAt > AUTO_LOCK_MS && state.session.phase === 'IDLE' &&
        lockDialog && !lockDialog.open && appDialog && !appDialog.open &&
        onboarding && !onboarding.open) {
        showLockScreen();
        return;
      }
      if (document.visibilityState === 'visible') {
        if (state.session.phase === 'TREATING') {
          requestWake();
          tick();
        }
        checkReminder();
      }
    });
    window.addEventListener('pageshow', function () {
      if (state.session.phase === 'TREATING') tick();
      checkReminder();
    });
    window.addEventListener('storage', function (event) {
      if (event.key !== null && event.key !== STATE_KEY) return;
      storageState.otherTab = true;
      storageState.dismissedFor = null;
      renderStorageWarning();
    });
    if (window.matchMedia) {
      var media = window.matchMedia('(prefers-color-scheme: dark)');
      if (media.addEventListener) media.addEventListener('change', applySettingsToDocument);
    }
  }

  function init() {
    renderLanguageOptions();
    applyStaticTranslations();
    applySettingsToDocument();
    startKeypad = U.createKeypad($('#startKeypad'), {
      unit: state.settings.units,
      labels: {
        keypad: t('a11y.keypad'),
        deleteDigit: t('a11y.deleteDigit'),
        decimal: t('a11y.decimal')
      },
      onChange: updateStartDisplay
    });
    recheckKeypad = U.createKeypad($('#recheckKeypad'), {
      unit: state.settings.units,
      labels: {
        keypad: t('a11y.keypad'),
        deleteDigit: t('a11y.deleteDigit'),
        decimal: t('a11y.decimal')
      },
      onChange: updateRecheckDisplay
    });
    bindEvents();
    renderNotifyStatus();
    renderStorageWarning();
    if (!state.onboarded) showOnboarding();
    else bootApp();
    window.setInterval(function () {
      checkReminder();
      if (state.session.reminderEndsAt && view === 'home') renderReminderBanner();
    }, 1000);
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
