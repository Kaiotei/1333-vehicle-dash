/* Vehicle Dash - ELM327 over Web Serial (Bluetooth Classic SPP / RFCOMM).
   Android Chrome 138+. Pair the OBD adapter in Android Bluetooth settings first.
   Events: 'status' {state, msg}, 'data' {key, value}, 'dtc' {codes}, 'log' {line}. */

const SPP = '00001101-0000-1000-8000-00805f9b34fb';
const F = function (c) { return c * 9 / 5 + 32; };

/* Mode 01 PIDs. tier: 0 = every cycle, 1 = rotating. */
export const PIDS = {
  '0C': { key: 'rpm',      tier: 0, n: 2, f: function (a, b) { return (a * 256 + b) / 4; } },
  '0D': { key: 'speed',    tier: 0, n: 1, f: function (a) { return a * 0.621371; } },
  '11': { key: 'throttle', tier: 0, n: 1, f: function (a) { return a * 100 / 255; } },
  '14': { key: 'o2s1',     tier: 0, n: 2, f: function (a) { return a / 200; } },
  '05': { key: 'coolant',  tier: 1, n: 1, f: function (a) { return F(a - 40); } },
  '04': { key: 'load',     tier: 1, n: 1, f: function (a) { return a * 100 / 255; } },
  '0B': { key: 'map',      tier: 1, n: 1, f: function (a) { return a; } },
  '06': { key: 'stft',     tier: 1, n: 1, f: function (a) { return (a - 128) * 100 / 128; } },
  '07': { key: 'ltft',     tier: 1, n: 1, f: function (a) { return (a - 128) * 100 / 128; } },
  '0E': { key: 'timing',   tier: 1, n: 1, f: function (a) { return a / 2 - 64; } },
  '0F': { key: 'iat',      tier: 1, n: 1, f: function (a) { return F(a - 40); } },
  '15': { key: 'o2s2',     tier: 1, n: 2, f: function (a) { return a / 200; } },
  '03': { key: 'fuelsys',  tier: 1, n: 2, f: function (a) {
    return ({ 1: 'Open loop (cold)', 2: 'Closed loop', 4: 'Open loop (load)', 8: 'Open loop (fault)', 16: 'Closed loop (fault)' })[a] || '-';
  } }
};

function hexBytes(s) {
  var out = [];
  for (var i = 0; i + 1 < s.length; i += 2) out.push(parseInt(s.substr(i, 2), 16));
  return out;
}

export function decodeDTC(a, b) {
  var sys = 'PCBU'[a >> 6];
  return sys + ((a >> 4) & 3) + (a & 15).toString(16).toUpperCase() +
    (b >> 4).toString(16).toUpperCase() + (b & 15).toString(16).toUpperCase();
}

export class OBD extends EventTarget {
  constructor() {
    super();
    this.port = null; this.reader = null; this.writer = null;
    this.buf = ''; this.pending = null; this.chain = Promise.resolve();
    this.polling = false; this.supported = null; this.protocol = '';
    this.misses = {}; this.timeouts = 0; this.rot = 0; this.wantConnected = false;
  }

  static available() { return 'serial' in navigator; }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail: detail })); }
  status(state, msg) { this.state = state; this.emit('status', { state: state, msg: msg || '' }); }

  /* User gesture: pick the paired adapter from Chrome's port chooser. */
  async pick() {
    var port = await navigator.serial.requestPort({ allowedBluetoothServiceClassIds: [SPP], filters: [{ bluetoothServiceClassId: SPP }] });
    return this.connect(port);
  }

  /* No gesture needed: reopen a port this site was already granted. */
  async autoConnect() {
    if (!OBD.available()) return false;
    var ports = await navigator.serial.getPorts();
    if (!ports.length) return false;
    await this.connect(ports[0]);
    return true;
  }

  async connect(port) {
    this.wantConnected = true;
    this.status('connecting', 'Opening Bluetooth link');
    try {
      await port.open({ baudRate: 38400 });
    } catch (e) {
      if (!/already open/i.test(e.message)) { this.status('error', 'Could not open: ' + e.message); this.retry(port); return; }
    }
    this.port = port;
    this.writer = port.writable.getWriter();
    var dec = new TextDecoderStream();
    this.pipe = port.readable.pipeTo(dec.writable).catch(function () {});
    this.reader = dec.readable.getReader();
    this.readLoop();
    try {
      await this.init();
      this.startPolling();
    } catch (e) {
      this.status('error', e.message);
      await this.close();
      this.retry(port);
    }
  }

  retry(port) {
    var self = this;
    if (!this.wantConnected) return;
    clearTimeout(this.retryT);
    this.retryT = setTimeout(function () { if (self.wantConnected && !self.port) self.connect(port); }, 5000);
  }

  async readLoop() {
    try {
      while (true) {
        var r = await this.reader.read();
        if (r.done) break;
        this.buf += r.value;
        var i = this.buf.indexOf('>');
        if (i >= 0 && this.pending) {
          var resp = this.buf.slice(0, i);
          this.buf = this.buf.slice(i + 1);
          var p = this.pending; this.pending = null;
          clearTimeout(p.t); p.resolve(resp);
        }
      }
    } catch (e) { /* link dropped */ }
    if (this.port) {
      var port = this.port;
      await this.close();
      this.status('lost', 'Link lost - retrying');
      this.retry(port);
    }
  }

  async close() {
    this.polling = false;
    var port = this.port; this.port = null;
    if (this.pending) { clearTimeout(this.pending.t); this.pending.resolve(''); this.pending = null; }
    try { await this.reader.cancel(); } catch (e) {}
    try { await this.pipe; } catch (e) {}
    try { this.writer.releaseLock(); } catch (e) {}
    try { if (port) await port.close(); } catch (e) {}
    this.reader = this.writer = null;
  }

  async disconnect() {
    this.wantConnected = false;
    clearTimeout(this.retryT);
    await this.close();
    this.status('idle', 'Disconnected');
  }

  /* Serialized command: write, wait for the '>' prompt. */
  send(cmd, timeout) {
    var self = this;
    var run = function () {
      if (!self.writer) return Promise.resolve('');
      return new Promise(function (resolve) {
        self.buf = '';
        self.pending = { resolve: resolve, t: setTimeout(function () {
          self.pending = null; self.timeouts++; resolve('TIMEOUT');
        }, timeout || 2000) };
        self.writer.write(new TextEncoder().encode(cmd + '\r')).catch(function () { resolve(''); });
      }).then(function (r) {
        var clean = r.replace(/SEARCHING\.\.\./g, '').replace(/\r/g, '\n').split('\n')
          .map(function (l) { return l.trim(); }).filter(Boolean).join('\n');
        self.emit('log', { line: cmd + ' -> ' + clean.replace(/\n/g, ' | ') });
        if (clean !== 'TIMEOUT') self.timeouts = 0;
        return clean;
      });
    };
    this.chain = this.chain.then(run, run);
    return this.chain;
  }

  async init() {
    this.status('connecting', 'Resetting adapter');
    await this.send('ATZ', 4000);
    for (var c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1']) await this.send(c, 1500);
    this.status('connecting', 'Talking to PCM (J1850 VPW)');
    await this.send('ATSP0', 1500);
    var r = await this.send('0100', 12000);
    if (r.indexOf('4100') < 0) {
      await this.send('ATSP2', 1500);
      r = await this.send('0100', 8000);
    }
    if (r.indexOf('4100') < 0) throw new Error('No reply from the vehicle. Key on? (' + (r || 'silent') + ')');
    this.supported = this.parseSupport(r);
    this.protocol = (await this.send('ATDPN', 1500)).replace(/^A/, '');
    this.status('live', 'Connected');
  }

  parseSupport(r) {
    var line = r.split('\n').find(function (l) { return l.indexOf('4100') === 0; });
    var set = {};
    if (!line) return null;
    var b = hexBytes(line.slice(4, 12));
    for (var i = 0; i < 32; i++) {
      if (b[i >> 3] & (0x80 >> (i & 7))) set[('0' + (i + 1).toString(16).toUpperCase()).slice(-2)] = true;
    }
    return set;
  }

  pidList(tier) {
    var self = this;
    return Object.keys(PIDS).filter(function (p) {
      return PIDS[p].tier === tier && (!self.supported || self.supported[p]) && (self.misses[p] || 0) < 3;
    });
  }

  async readPid(pid) {
    var r = await this.send('01' + pid, 1500);
    var line = r.split('\n').find(function (l) { return l.indexOf('41' + pid) === 0; });
    if (!line) { this.misses[pid] = (this.misses[pid] || 0) + 1; return; }
    this.misses[pid] = 0;
    var b = hexBytes(line.slice(4));
    var d = PIDS[pid];
    this.emit('data', { key: d.key, value: d.f(b[0], b[1]) });
  }

  async startPolling() {
    if (this.polling) return;
    this.polling = true;
    var cycle = 0;
    while (this.polling && this.port) {
      for (var p of this.pidList(0)) { if (!this.polling) break; await this.readPid(p); }
      var slow = this.pidList(1);
      if (slow.length) await this.readPid(slow[this.rot++ % slow.length]);
      if (cycle++ % 10 === 0) {
        var v = parseFloat(await this.send('ATRV', 1500));
        if (!isNaN(v)) this.emit('data', { key: 'volts', value: v });
      }
      if (this.timeouts >= 4) { this.status('lost', 'Adapter not answering'); this.timeouts = 0; await this.init().catch(function () {}); }
      if (this.pending === null && this.queueJob) { var j = this.queueJob; this.queueJob = null; await j(); }
    }
  }

  /* Run a one-off job between poll cycles (DTC read / clear / freeze frame). */
  job(fn) {
    var self = this;
    if (!this.port) return Promise.reject(new Error('Not connected'));
    return new Promise(function (resolve, reject) {
      self.queueJob = function () { return fn().then(resolve, reject); };
    });
  }

  readDTC() {
    var self = this;
    return this.job(async function () {
      var r = await self.send('03', 5000);
      var codes = [];
      r.split('\n').forEach(function (l) {
        if (l.indexOf('43') !== 0) return;
        var b = hexBytes(l.slice(2));
        if (/^[6-9]$/.test(self.protocol)) b = b.slice(1); /* CAN carries a count byte */
        for (var i = 0; i + 1 < b.length; i += 2) {
          if (b[i] || b[i + 1]) codes.push(decodeDTC(b[i], b[i + 1]));
        }
      });
      var pend = await self.send('07', 5000);
      var pending = [];
      pend.split('\n').forEach(function (l) {
        if (l.indexOf('47') !== 0) return;
        var b = hexBytes(l.slice(2));
        for (var i = 0; i + 1 < b.length; i += 2) if (b[i] || b[i + 1]) pending.push(decodeDTC(b[i], b[i + 1]));
      });
      var mil = await self.send('0101', 2000);
      var ml = mil.split('\n').find(function (l) { return l.indexOf('4101') === 0; });
      var milOn = ml ? !!(parseInt(ml.substr(4, 2), 16) & 0x80) : null;
      var out = { codes: codes, pending: pending, mil: milOn, freeze: codes.length ? await self.freezeFrame() : null };
      self.emit('dtc', out);
      return out;
    });
  }

  async freezeFrame() {
    var ff = {};
    for (var pid of ['05', '0C', '0D', '04', '06', '07', '0B']) {
      var r = await this.send('02' + pid + '00', 2000);
      var line = r.split('\n').find(function (l) { return l.indexOf('42' + pid) === 0; });
      if (!line) continue;
      var b = hexBytes(line.slice(6));
      ff[PIDS[pid].key] = PIDS[pid].f(b[0], b[1]);
    }
    return Object.keys(ff).length ? ff : null;
  }

  clearDTC() {
    var self = this;
    return this.job(async function () {
      var r = await self.send('04', 5000);
      return r.indexOf('44') >= 0;
    });
  }
}

/* Synthetic data for ?demo=1 - same events as OBD. */
export class DemoOBD extends EventTarget {
  static available() { return true; }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail: detail })); }
  async autoConnect() { this.pick(); return true; }
  async pick() {
    var self = this, t0 = performance.now();
    this.state = 'live';
    this.emit('status', { state: 'live', msg: 'Demo data' });
    clearInterval(this.iv);
    this.iv = setInterval(function () {
      var t = (performance.now() - t0) / 1000;
      var drive = (Math.sin(t / 20) + 1) / 2;
      var speed = Math.max(0, drive * 62 + Math.sin(t / 3) * 3);
      var rpm = 680 + drive * 1500 + Math.max(0, Math.sin(t / 2.5)) * 500;
      var d = {
        rpm: rpm, speed: speed, throttle: 8 + drive * 30 + Math.max(0, Math.sin(t / 2.5)) * 20,
        o2s1: 0.45 + 0.4 * Math.sin(t * 5), o2s2: 0.68 + 0.02 * Math.sin(t),
        coolant: Math.min(203, 120 + t * 2), load: 20 + drive * 40, map: 32 + drive * 45,
        stft: 2 * Math.sin(t * 2), ltft: 6.3, timing: 12 + drive * 18, iat: 88,
        fuelsys: t > 30 ? 'Closed loop' : 'Open loop (cold)', volts: 14.1 + 0.1 * Math.sin(t)
      };
      Object.keys(d).forEach(function (k) { self.emit('data', { key: k, value: d[k] }); });
    }, 250);
  }
  async disconnect() { clearInterval(this.iv); this.emit('status', { state: 'idle', msg: 'Demo stopped' }); }
  readDTC() {
    var out = { codes: ['P0171'], pending: ['P0442'], mil: true, freeze: { coolant: 199, rpm: 742, speed: 0, load: 21, stft: 9.4, ltft: 14.1, map: 35 } };
    this.emit('dtc', out);
    return Promise.resolve(out);
  }
  clearDTC() { return Promise.resolve(true); }
}
