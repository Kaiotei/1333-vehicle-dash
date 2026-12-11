/* Vehicle Dash - vehicle data. Blank slate: nothing here describes one particular vehicle.
   VEHICLE is filled in by boot.js from the setup answers and the VIN decode, before the app loads.
   Schedule intervals and part lives are typical figures for planning, not guarantees: the owner's
   manual for the vehicle always wins. */

export const VEHICLE = {
  nick: 'My vehicle', name: '', year: '', make: '', model: '', trim: '', engine: '', trans: '', drive: '', fuel: '',
  body: '', plant: '', gvwr: '', odo: null, goal: 0, paint: 0x9aa3a8, twoTone: false, lift: 0, guard: false, four: false, rwd: false
};

/* Health zones. pos = normalized position on the model:
   x lateral (-1 left .. 1 right), y height (0 ground .. 1 roof), z length (-1 rear .. 1 front). */
export const ZONES = {
  engine:     { label: 'Engine',              pos: [0, 0.72, 0.70] },
  cooling:    { label: 'Cooling',             pos: [0, 0.55, 0.95] },
  electrical: { label: 'Charging & Battery',  pos: [-0.55, 0.70, 0.82] },
  steering:   { label: 'Front Susp. & Steering', pos: [0.9, 0.28, 0.62] },
  brakes:     { label: 'Brakes',              pos: [-0.9, 0.28, 0.62] },
  drivetrain: { label: 'Trans & Drivetrain',  pos: [0, 0.18, 0.05] },
  rear:       { label: 'Rear Suspension',     pos: [0.9, 0.28, -0.62] },
  exhaust:    { label: 'Exhaust',             pos: [-0.45, 0.12, -0.85] },
  body:       { label: 'Body & HVAC',         pos: [0, 0.98, -0.1] }
};

/* Typical maintenance, leaning to the "severe service" side (short trips, cold, towing), which fits
   most everyday driving. four: 4WD only; rwd: rear- or four-wheel drive only. */
export const SCHEDULE = [
  { id: 'oil',      zone: 'engine',     name: 'Engine oil & filter',        miles: 5000,  months: 6,  spec: 'Use the grade on the oil filler cap or in the manual. Every 3,000 to 5,000 miles for mostly short trips, towing or lots of idling.' },
  { id: 'rotate',   zone: 'brakes',     name: 'Rotate tires',               miles: 6000,  months: 6,  spec: 'Check tread depth and brake pads while the wheels are off.' },
  { id: 'chassis',  zone: 'steering',   name: 'Inspect steering & front end', miles: 12000, months: 12, spec: 'Ball joints, tie rods, bushings and boots.' },
  { id: 'brakeins', zone: 'brakes',     name: 'Inspect brakes',             miles: 12000, months: 12, spec: 'Pads, rotors, hoses and calipers.' },
  { id: 'air',      zone: 'engine',     name: 'Engine air filter',          miles: 15000, months: 12, spec: 'Sooner on dusty or dirt roads.' },
  { id: 'cabin',    zone: 'body',       name: 'Cabin air filter',           miles: 15000, months: 12, spec: '' },
  { id: 'plugs',    zone: 'engine',     name: 'Spark plugs',                miles: 60000, months: 60, spec: 'Copper plugs last about 30,000 miles; platinum and iridium 60,000 to 100,000. The manual gives the type and gap.' },
  { id: 'atf',      zone: 'drivetrain', name: 'Transmission fluid',         miles: 60000, months: 60, spec: 'Use exactly the fluid the manual names. Even "lifetime" fluid is worth changing around 60,000 miles.' },
  { id: 'tcase',    zone: 'drivetrain', name: 'Transfer case fluid',        miles: 30000, months: 36, spec: 'Fluid type per the manual.', four: true },
  { id: 'fdiff',    zone: 'drivetrain', name: 'Front axle oil',             miles: 30000, months: 36, spec: 'Gear oil grade per the manual.', four: true },
  { id: 'rdiff',    zone: 'drivetrain', name: 'Rear axle oil',              miles: 30000, months: 36, spec: 'Gear oil grade per the manual. Limited-slip axles need friction modifier.', rwd: true },
  { id: 'coolant',  zone: 'cooling',    name: 'Coolant flush',              miles: 60000, months: 60, spec: 'Use the coolant type the manual names; do not mix types.' },
  { id: 'hoses',    zone: 'cooling',    name: 'Inspect hoses & fan',        miles: 15000, months: 12, spec: 'Cracks, soft spots, leaks. The fan should run when the engine is hot.' },
  { id: 'belt',     zone: 'engine',     name: 'Serpentine belt (inspect/replace)', miles: 60000, months: 60, spec: 'Inspect for cracks at 30,000 miles.' },
  { id: 'brakefl',  zone: 'brakes',     name: 'Brake fluid flush',          miles: 30000, months: 24, spec: 'The reservoir cap says which fluid (usually DOT 3 or DOT 4).' },
  { id: 'battery',  zone: 'electrical', name: 'Battery & terminals',        miles: 0,     months: 12, spec: 'Clean the terminals; have it load tested once it is over 4 years old.' },
  { id: 'shocks',   zone: 'rear',       name: 'Shocks & springs inspect',   miles: 12000, months: 12, spec: 'Leaks, worn bushings, bouncing after bumps.' },
  { id: 'exhaustins', zone: 'exhaust',  name: 'Inspect exhaust',            miles: 12000, months: 12, spec: 'Leaks, hangers and heat shields.' },
  { id: 'wipers',   zone: 'body',       name: 'Wiper blades',               miles: 0,     months: 12, spec: '' },
  { id: 'inspect',  zone: 'body',       name: 'Safety inspection or registration', miles: 0, months: 12, spec: 'If your state requires one. The sticker or card shows the month.' }
];

/* Tracked components. inst = install month (set from the part card; null = original or unknown).
   life = typical service life (years / miles), estimates for planning. pos = normalized spot on the model.
   sym: 'x' = both sides, 'xz' = all four corners. consumable = filters/fluids, excluded from the % replaced figure.
   four: solid-axle 4WD parts, dropped for other vehicles. */
export const COMPONENTS = [
  // Engine
  { id: 'plugs',     zone: 'engine', name: 'Spark plugs',            life: [5, 60000],   pos: [0, 0.75, 0.60] },
  { id: 'coil',      zone: 'engine', name: 'Ignition coils',         life: [8, 100000],  pos: [0.05, 0.78, 0.62] },
  { id: 'belt',      zone: 'engine', name: 'Serpentine belt',        life: [5, 60000],   pos: [0, 0.60, 0.86] },
  { id: 'tensioner', zone: 'engine', name: 'Belt tensioner',         life: [7, 100000],  pos: [0.2, 0.60, 0.86] },
  { id: 'idler',     zone: 'engine', name: 'Idler pulley',           life: [7, 100000],  pos: [-0.12, 0.62, 0.86] },
  { id: 'alt',       zone: 'electrical', name: 'Alternator',         life: [10, 150000], pos: [0.4, 0.60, 0.82] },
  { id: 'starter',   zone: 'electrical', name: 'Starter',            life: [8, 100000],  pos: [-0.35, 0.35, 0.50] },
  { id: 'battery',   zone: 'electrical', name: 'Battery',            life: [5, 0],       pos: [-0.6, 0.65, 0.86] },
  { id: 'cps',       zone: 'engine', name: 'Crankshaft position sensor', life: [8, 100000], pos: [-0.2, 0.45, 0.55] },
  { id: 'airf',      zone: 'engine', name: 'Engine air filter',      life: [1, 15000],   pos: [-0.6, 0.70, 0.78], consumable: true },
  { id: 'oilf',      zone: 'engine', name: 'Oil filter',             life: [0.5, 5000],  pos: [0.3, 0.40, 0.62], consumable: true },
  { id: 'fuelpump',  zone: 'drivetrain', name: 'Fuel pump & filter', life: [15, 200000], pos: [0, 0.25, -0.70] },
  // Cooling
  { id: 'radiator',  zone: 'cooling', name: 'Radiator',              life: [12, 150000], pos: [0, 0.55, 0.96] },
  { id: 'wpump',     zone: 'cooling', name: 'Water pump',            life: [8, 100000],  pos: [0, 0.55, 0.88] },
  { id: 'fanclutch', zone: 'cooling', name: 'Radiator fan',          life: [10, 120000], pos: [0, 0.60, 0.90] },
  { id: 'tstat',     zone: 'cooling', name: 'Thermostat',            life: [6, 100000],  pos: [0, 0.72, 0.82] },
  { id: 'heatercore', zone: 'cooling', name: 'Heater core',          life: [15, 0],      pos: [0.3, 0.60, 0.35] },
  // Front suspension & steering
  { id: 'balljoints', zone: 'steering', name: 'Ball joints',         life: [7, 80000],   pos: [0.75, 0.25, 0.62], sym: 'x' },
  { id: 'tierods',   zone: 'steering', name: 'Tie rod ends',         life: [7, 80000],   pos: [0.45, 0.20, 0.68], sym: 'x' },
  { id: 'draglink',  zone: 'steering', name: 'Drag link end',        life: [7, 80000],   pos: [0.2, 0.22, 0.66], four: true },
  { id: 'trackbar',  zone: 'steering', name: 'Track bar',            life: [8, 100000],  pos: [-0.3, 0.30, 0.58], four: true },
  { id: 'fca',       zone: 'steering', name: 'Front control arms',   life: [8, 100000],  pos: [0.55, 0.15, 0.45], sym: 'x' },
  { id: 'fsprings',  zone: 'steering', name: 'Front springs',        life: [12, 150000], pos: [0.6, 0.42, 0.62], sym: 'x' },
  { id: 'fshocks',   zone: 'steering', name: 'Front shocks or struts', life: [6, 60000], pos: [0.66, 0.38, 0.58], sym: 'x' },
  { id: 'fsway',     zone: 'steering', name: 'Sway bar links',       life: [6, 60000],   pos: [0.7, 0.30, 0.76], sym: 'x' },
  { id: 'damper',    zone: 'steering', name: 'Steering damper',      life: [6, 60000],   pos: [0.1, 0.20, 0.72], four: true },
  { id: 'psteer',    zone: 'steering', name: 'Power steering pump',  life: [12, 150000], pos: [0.35, 0.55, 0.85] },
  // Rear suspension
  { id: 'rca',       zone: 'rear', name: 'Rear control arms',        life: [8, 100000],  pos: [0.5, 0.15, -0.45], sym: 'x' },
  { id: 'rsprings',  zone: 'rear', name: 'Rear springs',             life: [12, 150000], pos: [0.6, 0.42, -0.62], sym: 'x' },
  { id: 'rshocks',   zone: 'rear', name: 'Rear shocks',              life: [6, 60000],   pos: [0.66, 0.38, -0.58], sym: 'x' },
  { id: 'rsway',     zone: 'rear', name: 'Rear sway bar links',      life: [10, 0],      pos: [0.5, 0.25, -0.76], sym: 'x' },
  // Brakes & wheels
  { id: 'rbrakes',   zone: 'brakes', name: 'Rear rotors & pads',     life: [5, 50000],   pos: [0.86, 0.25, -0.62], sym: 'x' },
  { id: 'fbrakes',   zone: 'brakes', name: 'Front rotors & pads',    life: [4, 40000],   pos: [0.86, 0.25, 0.62], sym: 'x' },
  { id: 'calipers',  zone: 'brakes', name: 'Brake calipers',         life: [10, 100000], pos: [0.82, 0.28, 0.60], sym: 'xz' },
  { id: 'tires',     zone: 'brakes', name: 'Tires',                  life: [6, 60000],   pos: [0.92, 0.20, 0.62], sym: 'xz' },
  // Exhaust
  { id: 'manifold',  zone: 'exhaust', name: 'Exhaust manifold',      life: [20, 250000], pos: [-0.4, 0.50, 0.60] },
  { id: 'o2',        zone: 'exhaust', name: 'O2 sensors',            life: [8, 100000],  pos: [-0.3, 0.30, 0.40] },
  { id: 'cat',       zone: 'exhaust', name: 'Catalytic converter',   life: [15, 150000], pos: [-0.2, 0.15, 0.20] },
  { id: 'muffler',   zone: 'exhaust', name: 'Muffler',               life: [8, 0],       pos: [-0.4, 0.15, -0.62] },
  // Drivetrain
  { id: 'trans',     zone: 'drivetrain', name: 'Transmission fluid & filter', life: [5, 60000], pos: [0, 0.25, 0.30], consumable: true },
  { id: 'ujoints',   zone: 'drivetrain', name: 'Driveshaft joints',  life: [10, 100000], pos: [0, 0.18, -0.10] },
  { id: 'skid',      zone: 'drivetrain', name: 'Skid plates',        life: [15, 0],      pos: [0, 0.12, -0.80], four: true },
  // Body
  { id: 'windshield', zone: 'body', name: 'Windshield',              life: [20, 0],      pos: [0, 0.85, 0.35] },
  { id: 'windows',   zone: 'body', name: 'Window regulators & motors', life: [10, 0],    pos: [1.0, 0.72, 0.0], sym: 'x' },
  { id: 'headlights', zone: 'body', name: 'Headlight assemblies',    life: [8, 0],       pos: [0.6, 0.60, 1.0], sym: 'x' },
  { id: 'taill',     zone: 'body', name: 'Tail lamp, left',          life: [10, 0],      pos: [-0.8, 0.60, -1.0] },
  { id: 'tailr',     zone: 'body', name: 'Tail lamp, right',         life: [10, 0],      pos: [0.8, 0.60, -1.0] },
  { id: 'cabinf',    zone: 'body', name: 'Cabin air filter',         life: [1, 15000],   pos: [0.3, 0.65, 0.50], consumable: true }
];
COMPONENTS.forEach(function (c) { c.inst = null; c.brand = ''; });

export const PARTS = [];
export const SEED_LOG = [];
export const KNOWN = [];

/* Drop what does not apply (4WD-only items on a 2WD vehicle, rear axle oil on front-wheel drive),
   and apply the install months the owner set on the part cards. Called once by boot.js. */
export function fitTo(v, installs) {
  for (var i = SCHEDULE.length - 1; i >= 0; i--) if ((SCHEDULE[i].four && !v.four) || (SCHEDULE[i].rwd && !v.rwd)) SCHEDULE.splice(i, 1);
  for (var j = COMPONENTS.length - 1; j >= 0; j--) if (COMPONENTS[j].four && !v.four) COMPONENTS.splice(j, 1);
  COMPONENTS.forEach(function (c) { if (installs && /^\d{4}-\d{2}$/.test(installs[c.id] || '')) c.inst = installs[c.id]; });
}

/* Generic OBD-II powertrain codes (SAE P0). Maker-specific and unknown codes fall back to a system description. */
export const DTC = {
  P0106: 'MAP sensor range/performance', P0107: 'MAP sensor low', P0108: 'MAP sensor high',
  P0112: 'Intake air temp sensor low', P0113: 'Intake air temp sensor high',
  P0117: 'Coolant temp sensor low', P0118: 'Coolant temp sensor high', P0121: 'Throttle position sensor range',
  P0122: 'Throttle position sensor low', P0123: 'Throttle position sensor high',
  P0125: 'Slow to reach closed-loop temp (thermostat?)', P0130: 'O2 sensor circuit B1S1',
  P0131: 'O2 sensor low B1S1', P0132: 'O2 sensor high B1S1', P0133: 'O2 sensor slow response B1S1',
  P0134: 'O2 sensor no activity B1S1', P0135: 'O2 heater B1S1', P0136: 'O2 sensor circuit B1S2',
  P0137: 'O2 sensor low B1S2', P0138: 'O2 sensor high B1S2', P0139: 'O2 sensor slow B1S2',
  P0140: 'O2 sensor no activity B1S2', P0141: 'O2 heater B1S2',
  P0171: 'System too lean (vacuum or exhaust leak, fuel pressure)', P0172: 'System too rich',
  P0174: 'System too lean, bank 2', P0175: 'System too rich, bank 2',
  P0201: 'Injector 1 circuit', P0202: 'Injector 2 circuit', P0203: 'Injector 3 circuit',
  P0204: 'Injector 4 circuit', P0205: 'Injector 5 circuit', P0206: 'Injector 6 circuit',
  P0300: 'Random misfire', P0301: 'Misfire cylinder 1', P0302: 'Misfire cylinder 2', P0303: 'Misfire cylinder 3',
  P0304: 'Misfire cylinder 4', P0305: 'Misfire cylinder 5', P0306: 'Misfire cylinder 6',
  P0307: 'Misfire cylinder 7', P0308: 'Misfire cylinder 8',
  P0320: 'Distributor/RPM signal', P0325: 'Knock sensor circuit', P0335: 'Crankshaft position sensor',
  P0340: 'Camshaft position sensor', P0350: 'Ignition coil circuit',
  P0401: 'EGR insufficient flow', P0420: 'Catalyst efficiency below threshold', P0430: 'Catalyst efficiency below threshold, bank 2',
  P0440: 'EVAP system', P0441: 'EVAP purge flow', P0442: 'EVAP small leak (gas cap?)', P0455: 'EVAP large leak (gas cap?)',
  P0456: 'EVAP very small leak', P0460: 'Fuel level sensor', P0500: 'Vehicle speed sensor',
  P0505: 'Idle air control', P0507: 'Idle speed higher than expected', P0522: 'Oil pressure sensor low',
  P0562: 'System voltage low', P0563: 'System voltage high',
  P0600: 'Engine computer serial communication', P0601: 'Engine computer internal checksum', P0700: 'Transmission control fault',
  P0705: 'Transmission range sensor', P0711: 'Trans temp sensor range', P0712: 'Trans temp sensor low',
  P0713: 'Trans temp sensor high', P0715: 'Input/turbine speed sensor', P0720: 'Output speed sensor',
  P0740: 'Torque converter clutch circuit', P0750: 'Shift solenoid A', P0755: 'Shift solenoid B'
};

export const DTC_SYSTEM = {
  P00: 'Fuel/air metering & aux emissions', P01: 'Fuel & air metering', P02: 'Fuel injector circuit',
  P03: 'Ignition / misfire', P04: 'Auxiliary emission controls', P05: 'Speed / idle control',
  P06: 'Computer & output circuits', P07: 'Transmission', P08: 'Transmission', P09: 'Transmission',
  P1: 'Maker-specific powertrain (look it up for your make)', B: 'Body', C: 'Chassis', U: 'Network'
};
