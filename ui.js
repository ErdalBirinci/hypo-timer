/* ui.js - DOM helpers, modal dialog, toast, numeric keypad and hand-drawn SVG charts.
   No external libraries. User data is only ever inserted with textContent. */
(function (global) {
  'use strict';
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function qs(selector, root) {
    return (root || global.document).querySelector(selector);
  }

  function qsa(selector, root) {
    return Array.prototype.slice.call((root || global.document).querySelectorAll(selector));
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function el(tag, props, children) {
    var node = global.document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (key) {
        var value = props[key];
        if (value == null || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'dataset') Object.keys(value).forEach(function (name) { node.dataset[name] = value[name]; });
        else if (key === 'onClick') node.addEventListener('click', value);
        else if (key === 'attrs') {
          Object.keys(value).forEach(function (name) { node.setAttribute(name, value[name]); });
        } else node.setAttribute(key, value === true ? '' : value);
      });
    }
    (children || []).forEach(function (child) {
      if (child == null) return;
      node.appendChild(typeof child === 'string' ? global.document.createTextNode(child) : child);
    });
    return node;
  }

  function svgEl(tag, attrs) {
    var node = global.document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (name) {
        if (attrs[name] != null) node.setAttribute(name, attrs[name]);
      });
    }
    return node;
  }

  /* ---------- dialog ---------- */

  var activeDialogResolve = null;

  function openDialog(options) {
    var opts = options || {};
    var dialog = qs('#appDialog');
    if (!dialog) return Promise.resolve(null);
    var titleEl = qs('#appDialogTitle', dialog);
    var bodyEl = qs('#appDialogBody', dialog);
    var actionsEl = qs('#appDialogActions', dialog);

    // Only one modal at a time: settle the previous promise and close it.
    if (activeDialogResolve) {
      var previous = activeDialogResolve;
      activeDialogResolve = null;
      previous(null);
      try { dialog.close(); } catch (error) { /* already closed */ }
    }

    titleEl.textContent = opts.title || '';
    clear(bodyEl);
    if (opts.content) {
      bodyEl.appendChild(opts.content);
    } else if (opts.body) {
      var paragraph = el('p', { text: opts.body });
      bodyEl.appendChild(paragraph);
    }
    clear(actionsEl);

    return new Promise(function (resolve) {
      var settled = false;

      function finish(value) {
        if (settled) return;
        settled = true;
        if (activeDialogResolve === finish) activeDialogResolve = null;
        dialog.removeEventListener('cancel', onCancel);
        dialog.removeEventListener('close', onClose);
        try { dialog.close(); } catch (error) { /* already closed */ }
        resolve(value);
      }

      function onCancel(event) {
        if (event) event.preventDefault();
        finish(opts.dismissValue === undefined ? null : opts.dismissValue);
      }

      function onClose() {
        finish(opts.dismissValue === undefined ? null : opts.dismissValue);
      }

      activeDialogResolve = finish;

      var actions = opts.actions && opts.actions.length
        ? opts.actions
        : [{ label: 'OK', value: 'ok', primary: true }];

      actions.forEach(function (action) {
        var variant = action.danger ? 'btn-danger' : action.primary ? 'btn-primary' : 'btn-secondary';
        var button = el('button', { type: 'button', class: 'btn ' + variant });
        button.textContent = action.label;
        button.addEventListener('click', function () {
          if (typeof action.onClick === 'function') {
            var result;
            try {
              result = action.onClick();
            } catch (error) {
              console.warn('[Hypo Timer] Dialog action failed.', error);
              result = false;
            }
            if (result === false) return;
          }
          finish(action.value === undefined ? null : action.value);
        });
        actionsEl.appendChild(button);
      });

      dialog.addEventListener('cancel', onCancel);
      dialog.addEventListener('close', onClose);

      try {
        dialog.showModal();
      } catch (error) {
        finish(null);
        return;
      }

      global.setTimeout(function () {
        var focusTarget = bodyEl.querySelector('input, textarea, select, button') ||
          actionsEl.querySelector('button');
        if (focusTarget && focusTarget.focus) focusTarget.focus();
      }, 40);
    });
  }

  function confirm(options) {
    var opts = options || {};
    return openDialog({
      title: opts.title,
      body: opts.body,
      dismissValue: false,
      actions: [
        { label: opts.cancelLabel || 'Cancel', value: false, primary: false },
        {
          label: opts.confirmLabel || 'OK',
          value: true,
          primary: !opts.danger,
          danger: !!opts.danger
        }
      ]
    }).then(function (value) {
      return value === true;
    });
  }

  /* ---------- toast ---------- */

  var toastTimer = null;

  function toast(message, tone) {
    var node = qs('#toast');
    if (!node) return;
    node.textContent = message;
    node.className = 'toast is-visible' + (tone === 'warn' ? ' is-warn' : '');
    if (toastTimer) global.clearTimeout(toastTimer);
    toastTimer = global.setTimeout(function () {
      node.className = 'toast';
    }, 4200);
  }

  /* ---------- numeric keypad ---------- */

  function createKeypad(container, options) {
    var opts = options || {};
    var unit = opts.unit || 'mg/dL';
    var labels = opts.labels || {};
    var value = '';

    function maxLength() {
      return unit === 'mmol/L' ? 4 : 3;
    }

    function emit() {
      if (typeof opts.onChange === 'function') opts.onChange(value);
    }

    function setValue(next) {
      value = String(next || '');
      emit();
    }

    function press(key) {
      if (key === 'back') {
        value = value.slice(0, -1);
        emit();
        return;
      }
      if (key === '.') {
        if (unit !== 'mmol/L' || value.indexOf('.') !== -1) return;
        value = value ? value + '.' : '0.';
        emit();
        return;
      }
      if (!/^\d$/.test(key)) return;
      if (value.length >= maxLength()) return;
      if (value === '0') value = key;
      else value = value + key;
      emit();
    }

    function build() {
      clear(container);
      container.classList.add('keypad');
      container.setAttribute('role', 'group');
      container.setAttribute('aria-label', labels.keypad || 'Keypad');
      var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
      keys.forEach(function (key) {
        container.appendChild(makeKey(key, key));
      });
      if (unit === 'mmol/L') {
        var decimal = makeKey('.', '.');
        decimal.classList.add('keypad-decimal');
        decimal.setAttribute('aria-label', labels.decimal || 'Decimal point');
        container.appendChild(decimal);
      } else {
        var spacer = el('span', { class: 'keypad-spacer', attrs: { 'aria-hidden': 'true' } });
        container.appendChild(spacer);
      }
      container.appendChild(makeKey('0', '0'));
      var back = makeKey('back', '⌫');
      back.classList.add('keypad-back');
      back.setAttribute('aria-label', labels.deleteDigit || 'Delete');
      container.appendChild(back);
    }

    function makeKey(key, label) {
      var button = el('button', {
        type: 'button',
        class: 'keypad-key',
        text: label
      });
      button.dataset.key = key;
      button.addEventListener('click', function () { press(key); });
      return button;
    }

    build();

    return {
      getValue: function () { return value; },
      setValue: setValue,
      reset: function () { setValue(''); },
      setUnit: function (nextUnit) {
        unit = nextUnit;
        value = '';
        build();
        emit();
      },
      refreshLabels: function (nextLabels) {
        labels = nextLabels || labels;
        container.setAttribute('aria-label', labels.keypad || 'Keypad');
        var back = container.querySelector('.keypad-back');
        if (back) back.setAttribute('aria-label', labels.deleteDigit || 'Delete');
        var decimal = container.querySelector('.keypad-decimal');
        if (decimal) decimal.setAttribute('aria-label', labels.decimal || 'Decimal point');
      },
      maxLength: maxLength
    };
  }

  /* ---------- SVG charts ---------- */

  function weeklyChart(mount, config) {
    clear(mount);
    var rows = config.rows || [];
    var width = 360;
    var height = 210;
    var padLeft = 30;
    var padRight = 8;
    var padTop = 22;
    var padBottom = 40;
    var plotWidth = width - padLeft - padRight;
    var plotHeight = height - padTop - padBottom;
    // Counts are whole numbers: use a multiple of four so every gridline is an integer.
    var rawMax = rows.reduce(function (max, row) { return Math.max(max, row.value); }, 0);
    var maxValue = Math.max(4, Math.ceil(rawMax / 4) * 4);
    var svg = svgEl('svg', {
      viewBox: '0 0 ' + width + ' ' + height,
      class: 'chart-svg',
      role: 'img',
      'aria-label': config.ariaLabel || 'Chart',
      preserveAspectRatio: 'xMidYMid meet'
    });
    var title = svgEl('title');
    title.textContent = config.ariaLabel || 'Chart';
    svg.appendChild(title);

    var gridCount = 4;
    for (var g = 0; g <= gridCount; g += 1) {
      var y = padTop + (plotHeight / gridCount) * g;
      svg.appendChild(svgEl('line', {
        x1: padLeft, y1: y, x2: width - padRight, y2: y,
        class: 'chart-grid'
      }));
      var gridValue = Math.round(maxValue - (maxValue / gridCount) * g);
      var label = svgEl('text', {
        x: padLeft - 6, y: y + 3.5,
        class: 'chart-axis-label',
        'text-anchor': 'end'
      });
      label.textContent = String(gridValue);
      svg.appendChild(label);
    }

    var slot = plotWidth / Math.max(1, rows.length);
    var barWidth = Math.min(26, slot * 0.62);
    rows.forEach(function (row, index) {
      var barHeight = maxValue > 0 ? (row.value / maxValue) * plotHeight : 0;
      var x = padLeft + slot * index + (slot - barWidth) / 2;
      var y = padTop + plotHeight - barHeight;
      if (row.value > 0) {
        svg.appendChild(svgEl('rect', {
          x: x, y: y, width: barWidth, height: Math.max(3, barHeight),
          rx: 4, class: 'chart-bar'
        }));
        var countLabel = svgEl('text', {
          x: x + barWidth / 2, y: Math.max(padTop + 8, y - 6),
          class: 'chart-value-label',
          'text-anchor': 'middle'
        });
        countLabel.textContent = String(row.value);
        svg.appendChild(countLabel);
      }
      var axisLabel = svgEl('text', {
        x: x + barWidth / 2,
        y: padTop + plotHeight + 16,
        class: 'chart-axis-label',
        'text-anchor': 'middle'
      });
      axisLabel.textContent = row.label;
      svg.appendChild(axisLabel);
    });

    mount.appendChild(svg);
  }

  function tagChart(mount, config) {
    clear(mount);
    var rows = config.rows || [];
    var width = 360;
    var rowHeight = 34;
    var height = Math.max(40, rows.length * rowHeight + 8);
    var labelWidth = 132;
    var countWidth = 30;
    var barStart = labelWidth + 10;
    var barMax = width - barStart - countWidth;
    var maxValue = rows.reduce(function (max, row) { return Math.max(max, row.value); }, 0) || 1;
    var svg = svgEl('svg', {
      viewBox: '0 0 ' + width + ' ' + height,
      class: 'chart-svg',
      role: 'img',
      'aria-label': config.ariaLabel || 'Chart',
      preserveAspectRatio: 'xMidYMid meet'
    });
    var title = svgEl('title');
    title.textContent = config.ariaLabel || 'Chart';
    svg.appendChild(title);

    rows.forEach(function (row, index) {
      var y = index * rowHeight + 8;
      var label = svgEl('text', {
        x: 0, y: y + 17,
        class: 'chart-axis-label chart-tag-label'
      });
      label.textContent = row.label;
      svg.appendChild(label);

      svg.appendChild(svgEl('rect', {
        x: barStart, y: y + 4, width: barMax, height: 14,
        rx: 7, class: 'chart-track'
      }));
      var barWidth = Math.max(6, (row.value / maxValue) * barMax);
      svg.appendChild(svgEl('rect', {
        x: barStart, y: y + 4, width: barWidth, height: 14,
        rx: 7, class: 'chart-bar'
      }));
      var count = svgEl('text', {
        x: width - 2, y: y + 17,
        class: 'chart-value-label',
        'text-anchor': 'end'
      });
      count.textContent = String(row.value);
      svg.appendChild(count);
    });

    mount.appendChild(svg);
  }

  global.HTui = {
    qs: qs,
    qsa: qsa,
    clear: clear,
    el: el,
    openDialog: openDialog,
    confirm: confirm,
    toast: toast,
    createKeypad: createKeypad,
    weeklyChart: weeklyChart,
    tagChart: tagChart
  };
})(window);
