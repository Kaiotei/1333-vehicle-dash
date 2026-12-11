/* Vehicle Dash - first-run setup and VIN decode, then the app.
   Setup answers stay in this browser (setup-kit.js, key vdash_profile). The VIN is decoded once with
   NHTSA's free vPIC service and cached as vdash_vin; nothing else leaves the device. */
import { VEHICLE, fitTo } from './vehicle-data.js?v=1';

function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

var PAINT = { silver: 0xa9adb2, white: 0xe8e8e4, black: 0x1c1d1f, grey: 0x5d6166, red: 0x8e1b1b, blue: 0x1f3d73, green: 0x2f4a33, tan: 0xc2ad8a };
var VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
var num = function (s) { var n = parseFloat(String(s || '').replace(/[^0-9.]/g, '')); return isFinite(n) ? n : null; };

var setup = SetupKit.start({
  key: 'vdash_profile',
  title: 'Set up your vehicle dash',
  defaults: { nick: 'My vehicle', vin: '', odo: '', paint: 'silver', twoTone: false, lift: '0', guard: false, goal: '' },
  steps: [
    { q: 'Tell us about your vehicle.', hint: 'Everything you enter stays in this browser, on this device.', fields: [
      { id: 'nick', type: 'text', label: 'What do you call it?', placeholder: 'e.g. Big Blue', max: 24 },
      { id: 'vin', type: 'text', label: 'VIN: 17 characters, on the dash at the bottom of the windshield or on the driver door sticker. It fills in the year, make, model and engine.', placeholder: 'Optional', max: 17 },
      { id: 'odo', type: 'text', label: 'Current mileage', placeholder: 'e.g. 84500', max: 9 }
    ] },
    { q: 'How does it look?', hint: 'The 3D view is a general SUV shape, painted and set up to match.', fields: [
      { id: 'paint', type: 'radio', label: 'Paint', options: [['silver', 'Silver'], ['white', 'White'], ['black', 'Black'], ['grey', 'Grey'], ['red', 'Red'], ['blue', 'Blue'], ['green', 'Green'], ['tan', 'Tan or champagne']] },
      { id: 'twoTone', type: 'check', label: 'Black lower body (bedliner or two-tone)' },
      { id: 'lift', type: 'radio', label: 'Ride height', options: [['0', 'Stock'], ['1', '1 inch lift'], ['2', '2 inch lift'], ['3', '3 inch lift'], ['4', '4 inch lift']] },
      { id: 'guard', type: 'check', label: 'Front brush guard' }
    ] },
    { q: 'Anything to aim for?', hint: 'Optional. Leave it empty to skip.', fields: [
      { id: 'goal', type: 'text', label: 'A mileage goal, like 300000', placeholder: 'Optional', max: 9 }
    ] }
  ],
  validate: function (a) {
    var vin = String(a.vin || '').trim().toUpperCase();
    if (vin && !VIN_RE.test(vin)) return 'A VIN is 17 letters and numbers (never I, O or Q). Leave it empty to skip.';
    if (a.odo && num(a.odo) == null) return 'Mileage should be a number.';
    if (a.goal && num(a.goal) == null) return 'The goal should be a number of miles.';
    return '';
  }
});
window.VDASH_SETUP = setup;
var cfg = setup.cfg;

function title(s) { return String(s || '').toLowerCase().replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }); }
function cyl(r) {
  var n = r.EngineCylinders, c = r.EngineConfiguration || '';
  if (!n) return '';
  return (/V/.test(c) ? 'V' : /In-?Line/i.test(c) ? 'I' : /Flat|Horizontal/i.test(c) ? 'H' : '') + n;
}

async function decode(vin) {
  var cached = load('vdash_vin', null);
  if (cached && cached.vin === vin) return cached.r;
  var res = await fetch('https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/' + encodeURIComponent(vin) + '?format=json');
  if (!res.ok) throw new Error('VIN lookup failed');
  var r = ((await res.json()).Results || [])[0] || null;
  if (r) save('vdash_vin', { vin: vin, r: r });
  return r;
}

var vin = String(cfg.vin || '').trim().toUpperCase();
var r = null;
if (VIN_RE.test(vin)) { try { r = await decode(vin); } catch (e) { r = (load('vdash_vin', {}) || {}).r || null; } }

VEHICLE.nick = cfg.nick || 'My vehicle';
VEHICLE.paint = PAINT[cfg.paint] || PAINT.silver;
VEHICLE.twoTone = !!cfg.twoTone;
VEHICLE.lift = Math.max(0, Math.min(4, +cfg.lift || 0));
VEHICLE.guard = !!cfg.guard;
VEHICLE.goal = num(cfg.goal) || 0;
if (r && r.Make) {
  VEHICLE.year = r.ModelYear || '';
  VEHICLE.make = title(r.Make);
  VEHICLE.model = r.Model || '';
  VEHICLE.trim = r.Trim || r.Series || '';
  VEHICLE.engine = [r.DisplacementL ? (+r.DisplacementL).toFixed(1) + 'L' : '', cyl(r), r.FuelTypePrimary && r.FuelTypePrimary !== 'Gasoline' ? r.FuelTypePrimary : ''].filter(Boolean).join(' ');
  VEHICLE.trans = [r.TransmissionSpeeds ? r.TransmissionSpeeds + '-speed' : '', (r.TransmissionStyle || '').toLowerCase()].filter(Boolean).join(' ');
  VEHICLE.drive = r.DriveType || '';
  VEHICLE.fuel = r.FuelTypePrimary || '';
  VEHICLE.body = r.BodyClass || '';
  VEHICLE.gvwr = r.GVWR || '';
  VEHICLE.plant = [title(r.PlantCity), title(r.PlantState) || title(r.PlantCountry)].filter(Boolean).join(', ');
}
VEHICLE.name = [VEHICLE.year, VEHICLE.make, VEHICLE.model, VEHICLE.trim].filter(Boolean).join(' ');
VEHICLE.four = /4WD|4x4|4-Wheel/i.test(VEHICLE.drive);
VEHICLE.rwd = VEHICLE.four || !VEHICLE.drive || /AWD|All-Wheel|RWD|Rear-Wheel/i.test(VEHICLE.drive);

// mileage typed in setup becomes the odometer once; after that the dash keeps counting
var odo = num(cfg.odo);
if (odo != null && load('vdash_odo_set', null) !== odo) { save('vdash_odo', odo); save('vdash_odo_set', odo); }
VEHICLE.odo = odo;

fitTo(VEHICLE, load('vdash_inst', {}));

document.title = VEHICLE.nick;
document.getElementById('boot-name').textContent = VEHICLE.nick;
document.getElementById('plate-name').textContent = VEHICLE.nick;
document.getElementById('plate-sub').textContent = [VEHICLE.year && VEHICLE.make ? VEHICLE.year + ' ' + VEHICLE.make + ' ' + VEHICLE.model : '', VEHICLE.engine].filter(Boolean).join(' · ') || 'Add your VIN in setup';
document.getElementById('setup-open').addEventListener('click', setup.open);

await import('./app.js?v=1');
