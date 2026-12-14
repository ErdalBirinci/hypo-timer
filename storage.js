/* storage.js - safe localStorage wrapper with an in-memory fallback.
   Every access is guarded: private mode, disabled storage and quota errors never break the app. */
(function (global) {
  'use strict';

  var memory = Object.create(null);
  var persistent = (function () {
    try {
      var probe = 'hypotimer.probe';
      global.localStorage.setItem(probe, '1');
      global.localStorage.removeItem(probe);
      return true;
    } catch (error) {
      return false;
    }
  })();

  function read(key) {
    var raw = null;
    if (persistent) {
      try {
        raw = global.localStorage.getItem(key);
      } catch (error) {
        persistent = false;
      }
    }
    if (raw == null && Object.prototype.hasOwnProperty.call(memory, key)) {
      raw = memory[key];
    }
    if (raw == null) return { value: null, found: false, corrupt: false };
    try {
      return { value: JSON.parse(raw), found: true, corrupt: false };
    } catch (error) {
      console.warn('[Hypo Timer] Ignored unreadable stored data for', key);
      return { value: null, found: true, corrupt: true };
    }
  }

  function get(key, fallback) {
    var result = read(key);
    return result.value == null ? fallback : result.value;
  }

  function set(key, value) {
    var raw;
    try {
      raw = JSON.stringify(value);
    } catch (error) {
      console.warn('[Hypo Timer] Data could not be serialised.', error);
      return false;
    }
    memory[key] = raw;
    if (!persistent) return false;
    try {
      global.localStorage.setItem(key, raw);
      return true;
    } catch (error) {
      console.warn('[Hypo Timer] Storage write failed.', error);
      return false;
    }
  }

  function remove(key) {
    delete memory[key];
    if (!persistent) return;
    try {
      global.localStorage.removeItem(key);
    } catch (error) { /* ignore */ }
  }

  function isPersistent() {
    return persistent;
  }

  global.HTStorage = {
    read: read,
    get: get,
    set: set,
    remove: remove,
    isPersistent: isPersistent
  };
})(window);
