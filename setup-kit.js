/* 1333 SI setup kit v1 - a first-run setup wizard any app can describe as data.
   Copied into each app folder (packages must be self-contained).

   var setup = SetupKit.start({
     key: 'moon_profile',                 // localStorage key for this app's answers
     title: 'Set up your moon calendar',
     defaults: { title: 'Moon Calendar', church: true },
     steps: [{ q: 'Question', hint: 'Optional line', fields: [
       { id: 'title', type: 'text', label: 'Name', placeholder: 'e.g. ...', max: 40 },
       { id: 'church', type: 'check', label: 'Show the church calendar' },
       { id: 'size', type: 'radio', label: 'Text size', options: [['s', 'Small'], ['m', 'Medium']] },
       { id: 'notes', type: 'textarea', label: 'One per line', max: 2000 }
     ]}]
   });
   setup.cfg      -> defaults merged with the saved answers (validated, unknown keys dropped)
   setup.firstRun -> true until the visitor finishes or skips once
   setup.open()   -> reopen the wizard (wire it to a "Settings" button)

   Answers live only in this browser. Every string is rendered with textContent.
   Loading the kit also: opens outside links in the default browser inside the desktop app,
   and registers sw.js for offline use on the web.
   Style it with CSS variables: --kit-bg --kit-text --kit-mute --kit-accent --kit-accent-text --kit-line --kit-font */
(function () {
  'use strict';

  function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function make(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function fieldsOf(spec) {
    var out = [];
    spec.steps.forEach(function (s) { s.fields.forEach(function (f) { out.push(f); }); });
    return out;
  }

  // Keep defaults for everything, then take only valid answers for known fields.
  function clean(spec, saved) {
    var cfg = JSON.parse(JSON.stringify(spec.defaults || {}));
    saved = saved && typeof saved === 'object' ? saved : {};
    fieldsOf(spec).forEach(function (f) {
      var v = saved[f.id];
      if (v === undefined) return;
      if (f.type === 'check') { if (typeof v === 'boolean') cfg[f.id] = v; }
      else if (f.type === 'radio') { if (f.options.some(function (o) { return o[0] === v; })) cfg[f.id] = v; }
      else if (typeof v === 'string') { cfg[f.id] = v.trim().slice(0, f.max || 200) || (f.type === 'text' ? cfg[f.id] : ''); }
    });
    return cfg;
  }

  function start(spec) {
    var saved = load(spec.key);
    var api = { cfg: clean(spec, saved), firstRun: !saved, open: open };
    var built = false, step = 0, inputs = {}, wrap, box, stepEls = [], dots = [], countEl, errEl, backBtn, nextBtn, skipBtn, closeBtn;

    function build() {
      built = true;
      wrap = make('div', 'sk-wrap');
      wrap.hidden = true;
      box = make('div', 'sk-box');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      var head = make('div', 'sk-head');
      var title = make('h2', 'sk-title', spec.title);
      title.id = 'sk-title-' + spec.key;
      box.setAttribute('aria-labelledby', title.id);
      countEl = make('span', 'sk-count');
      closeBtn = make('button', 'sk-x', '✕');
      closeBtn.type = 'button';
      closeBtn.setAttribute('aria-label', 'Close');
      closeBtn.onclick = close;
      head.appendChild(title); head.appendChild(countEl); head.appendChild(closeBtn);
      box.appendChild(head);

      var dotRow = make('div', 'sk-dots');
      dotRow.setAttribute('aria-hidden', 'true');
      spec.steps.forEach(function () { var d = make('i'); dots.push(d); dotRow.appendChild(d); });
      if (spec.steps.length > 1) box.appendChild(dotRow);

      var form = make('form', 'sk-form');
      form.noValidate = true;
      spec.steps.forEach(function (s) {
        var sec = make('section', 'sk-step');
        sec.appendChild(make('h3', 'sk-q', s.q));
        if (s.hint) sec.appendChild(make('p', 'sk-hint', s.hint));
        s.fields.forEach(function (f) { sec.appendChild(fieldEl(f)); });
        stepEls.push(sec);
        form.appendChild(sec);
      });
      errEl = make('p', 'sk-err');
      errEl.setAttribute('aria-live', 'polite');
      form.appendChild(errEl);

      var nav = make('div', 'sk-nav');
      skipBtn = make('button', 'sk-btn sk-ghost');
      skipBtn.type = 'button';
      skipBtn.onclick = function () { if (api.firstRun) finish(); else close(); };
      backBtn = make('button', 'sk-btn sk-ghost', 'Back');
      backBtn.type = 'button';
      backBtn.onclick = function () { show(step - 1); };
      nextBtn = make('button', 'sk-btn sk-main');
      nextBtn.type = 'submit';
      nav.appendChild(skipBtn); nav.appendChild(make('span', 'sk-gap')); nav.appendChild(backBtn); nav.appendChild(nextBtn);
      form.appendChild(nav);
      form.onsubmit = function (e) {
        e.preventDefault();
        if (step < spec.steps.length - 1) show(step + 1); else finish();
      };
      box.appendChild(form);
      wrap.appendChild(box);
      document.body.appendChild(wrap);
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !wrap.hidden && !api.firstRun) close(); });
    }

    function fieldEl(f) {
      var row = make('div', 'sk-field');
      var id = 'sk-' + spec.key + '-' + f.id;
      if (f.type === 'check') {
        var lab = make('label', 'sk-check');
        var cb = make('input');
        cb.type = 'checkbox'; cb.id = id;
        lab.appendChild(cb);
        lab.appendChild(document.createTextNode(' ' + f.label));
        row.appendChild(lab);
        inputs[f.id] = cb;
      } else if (f.type === 'radio') {
        var fs = make('fieldset', 'sk-radios');
        fs.appendChild(make('legend', 'sk-label', f.label));
        var group = [];
        f.options.forEach(function (o) {
          var l = make('label', 'sk-check');
          var r = make('input');
          r.type = 'radio'; r.name = id; r.value = o[0];
          l.appendChild(r);
          l.appendChild(document.createTextNode(' ' + o[1]));
          fs.appendChild(l);
          group.push(r);
        });
        row.appendChild(fs);
        inputs[f.id] = group;
      } else {
        var label = make('label', 'sk-label', f.label);
        label.htmlFor = id;
        var inp = make(f.type === 'textarea' ? 'textarea' : 'input', 'sk-input');
        if (f.type !== 'textarea') { inp.type = 'text'; inp.autocomplete = 'off'; }
        else inp.rows = f.rows || 4;
        inp.id = id;
        if (f.placeholder) inp.placeholder = f.placeholder;
        if (f.max) inp.maxLength = f.max;
        row.appendChild(label);
        row.appendChild(inp);
        inputs[f.id] = inp;
      }
      if (f.hint) row.appendChild(make('p', 'sk-hint', f.hint));
      return row;
    }

    function fill() {
      fieldsOf(spec).forEach(function (f) {
        var v = api.cfg[f.id], el = inputs[f.id];
        if (f.type === 'check') el.checked = !!v;
        else if (f.type === 'radio') el.forEach(function (r) { r.checked = r.value === v; });
        else el.value = f.type === 'text' && api.firstRun ? '' : (v || '');
      });
    }

    function collect() {
      var out = {};
      fieldsOf(spec).forEach(function (f) {
        var el = inputs[f.id];
        if (f.type === 'check') out[f.id] = el.checked;
        else if (f.type === 'radio') { var c = el.filter(function (r) { return r.checked; })[0]; if (c) out[f.id] = c.value; }
        else out[f.id] = el.value;
      });
      return out;
    }

    function show(n) {
      step = n;
      stepEls.forEach(function (s, i) { s.hidden = i !== n; });
      dots.forEach(function (d, i) { d.className = i <= n ? 'on' : ''; });
      countEl.textContent = spec.steps.length > 1 ? 'Step ' + (n + 1) + ' of ' + spec.steps.length : '';
      backBtn.hidden = n === 0;
      nextBtn.textContent = n === spec.steps.length - 1 ? 'Finish' : 'Next';
      errEl.textContent = '';
      var first = stepEls[n].querySelector('input, textarea');
      if (first) first.focus();
    }

    function finish() {
      var answers = collect();
      if (spec.validate) {
        var msg = spec.validate(answers);
        if (msg) { errEl.textContent = msg; return; }
      }
      if (!store(spec.key, answers)) {
        errEl.textContent = 'This browser is blocking storage, so your setup cannot be saved. Allow site data for this page and try again.';
        return;
      }
      if (spec.onDone) spec.onDone(clean(spec, answers)); else location.reload();
    }

    function open() {
      if (!built) build();
      fill();
      closeBtn.hidden = api.firstRun;
      skipBtn.textContent = api.firstRun ? 'Skip for now' : 'Cancel';
      wrap.hidden = false;
      show(0);
    }
    function close() { if (wrap) wrap.hidden = true; }

    if (api.firstRun) {
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', open);
      else open();
    }
    return api;
  }

  // Desktop app (Tauri): the app window must never navigate away, so every outside link
  // opens in the default browser instead.
  var TAURI = window.__TAURI__;
  if (TAURI && TAURI.opener) {
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a || !/^https?:/i.test(a.href) || a.origin === location.origin) return;
      e.preventDefault();
      TAURI.opener.openUrl(a.href);
    });
    var nativeOpen = window.open;
    window.open = function (url) {
      if (url && /^https?:/i.test(String(url))) { TAURI.opener.openUrl(String(url)); return null; }
      return nativeOpen.apply(window, arguments);
    };
  }

  // Installable web app: offline support from sw.js. Over http(s) only, never from a file,
  // and not inside the desktop app, which is offline already.
  if (!TAURI && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }

  window.SetupKit = { start: start };
})();
