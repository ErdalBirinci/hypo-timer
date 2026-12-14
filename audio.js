/* audio.js - Web Audio alarm, vibration, notifications and Screen Wake Lock.
   Every API is feature-detected and fails silently: the app must keep working without it. */
(function (global) {
  'use strict';

  var ctx = null;
  var alarmTimer = null;
  var alarmToken = 0;
  var wakeLock = null;

  function ensureContext() {
    if (ctx) return ctx;
    try {
      var AudioCtor = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtor) return null;
      ctx = new AudioCtor();
    } catch (error) {
      ctx = null;
    }
    return ctx;
  }

  function unlock() {
    var context = ensureContext();
    if (!context) return false;
    if (context.state === 'suspended') {
      context.resume().catch(function () { /* a later gesture can retry */ });
    }
    return context.state === 'running';
  }

  ['pointerdown', 'touchstart', 'keydown'].forEach(function (eventName) {
    global.addEventListener(eventName, unlock, { passive: true });
  });

  function isAudioUnlocked() {
    return !!ctx && ctx.state === 'running';
  }

  function beep() {
    var context = ensureContext();
    if (!context) return false;
    if (context.state === 'suspended') {
      context.resume().catch(function () { return false; });
    }
    if (context.state !== 'running') return false;
    var start = context.currentTime + 0.03;
    var pattern = [
      { at: 0.00, hz: 880, length: 0.18 },
      { at: 0.30, hz: 880, length: 0.18 },
      { at: 0.60, hz: 880, length: 0.18 },
      { at: 1.10, hz: 620, length: 0.20 },
      { at: 1.40, hz: 620, length: 0.20 },
      { at: 1.70, hz: 620, length: 0.20 }
    ];
    try {
      pattern.forEach(function (note) {
        var osc = context.createOscillator();
        var gain = context.createGain();
        var noteStart = start + note.at;
        var noteEnd = noteStart + note.length;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(note.hz, noteStart);
        gain.gain.setValueAtTime(0, noteStart);
        gain.gain.linearRampToValueAtTime(0.28, noteStart + 0.015);
        gain.gain.setValueAtTime(0.28, noteEnd - 0.03);
        gain.gain.linearRampToValueAtTime(0, noteEnd);
        osc.connect(gain);
        gain.connect(context.destination);
        osc.start(noteStart);
        osc.stop(noteEnd + 0.02);
      });
      return true;
    } catch (error) {
      return false;
    }
  }

  function vibrate(pattern) {
    if (!navigator.vibrate) return false;
    try {
      // Browsers reject vibration before the first tap; skip quietly instead of logging an error.
      if (navigator.userActivation && navigator.userActivation.hasBeenActive === false) return false;
      return navigator.vibrate(pattern);
    } catch (error) {
      return false;
    }
  }

  function startAlarm(options) {
    var opts = options || {};
    stopAlarm();
    var token = ++alarmToken;
    function fire() {
      if (token !== alarmToken) return;
      if (opts.sound !== false) beep();
      if (opts.vibration !== false) vibrate([400, 180, 400, 180, 400, 700]);
      if (typeof opts.onBeat === 'function') {
        try { opts.onBeat(); } catch (error) { /* UI hook must never break the alarm */ }
      }
    }
    fire();
    alarmTimer = global.setInterval(fire, 7000);
  }

  function stopAlarm() {
    alarmToken += 1;
    if (alarmTimer) {
      global.clearInterval(alarmTimer);
      alarmTimer = null;
    }
    vibrate(0);
  }

  function isAlarmOn() {
    return alarmTimer !== null;
  }

  function notificationsSupported() {
    return typeof global.Notification !== 'undefined';
  }

  function notificationPermission() {
    if (!notificationsSupported()) return 'unsupported';
    return global.Notification.permission;
  }

  function requestNotificationPermission() {
    if (!notificationsSupported()) return Promise.resolve('unsupported');
    try {
      return global.Notification.requestPermission().catch(function () {
        return notificationPermission();
      });
    } catch (error) {
      return Promise.resolve(notificationPermission());
    }
  }

  function notify(title, body, tag) {
    if (!notificationsSupported() || global.Notification.permission !== 'granted') return;
    var options = {
      body: body,
      tag: tag || 'hypotimer-alert',
      renotify: true,
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-96.png',
      silent: false
    };
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
        navigator.serviceWorker.getRegistration().then(function (registration) {
          if (registration && registration.showNotification) {
            registration.showNotification(title, options).catch(function () { /* ignore */ });
          } else {
            fallbackNotification(title, options);
          }
        }).catch(function () {
          fallbackNotification(title, options);
        });
      } else {
        fallbackNotification(title, options);
      }
    } catch (error) {
      /* ignored */
    }
  }

  function fallbackNotification(title, options) {
    try {
      var notification = new global.Notification(title, options);
      notification.onclick = function () {
        try { global.focus(); notification.close(); } catch (error) { /* ignore */ }
      };
    } catch (error) { /* ignore */ }
  }

  function requestWakeLock() {
    if (!('wakeLock' in navigator) || !navigator.wakeLock) return Promise.resolve(null);
    if (global.document.visibilityState !== 'visible') return Promise.resolve(null);
    try {
      return navigator.wakeLock.request('screen').then(function (lock) {
        wakeLock = lock;
        try {
          lock.addEventListener('release', function () {
            if (wakeLock === lock) wakeLock = null;
          });
        } catch (error) { /* ignore */ }
        return lock;
      }).catch(function () {
        return null;
      });
    } catch (error) {
      return Promise.resolve(null);
    }
  }

  function releaseWakeLock() {
    if (!wakeLock) return;
    try {
      wakeLock.release();
    } catch (error) { /* ignore */ }
    wakeLock = null;
  }

  function hasWakeLock() {
    return !!wakeLock;
  }

  global.HTAudio = {
    unlock: unlock,
    isAudioUnlocked: isAudioUnlocked,
    beep: beep,
    vibrate: vibrate,
    startAlarm: startAlarm,
    stopAlarm: stopAlarm,
    isAlarmOn: isAlarmOn,
    notificationPermission: notificationPermission,
    notificationsSupported: notificationsSupported,
    requestNotificationPermission: requestNotificationPermission,
    notify: notify,
    requestWakeLock: requestWakeLock,
    releaseWakeLock: releaseWakeLock,
    hasWakeLock: hasWakeLock
  };
})(window);
