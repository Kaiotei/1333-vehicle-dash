/* Vehicle Dash - weather widget (Open-Meteo + NWS alerts), located by the phone's GPS
   since the vehicle moves; the position stays in this browser. Refreshes every 10 minutes. */

var WX_CODES = {
  0: 'Clear', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Rime fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle',
  56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain',
  66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Rain showers', 81: 'Showers', 82: 'Violent showers', 85: 'Snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Storm + hail', 99: 'Storm + hail'
};

/* Road condition from current conditions. Returns [level, text]. */
function road(c) {
  var t = c.temperature_2m, code = c.weather_code, wet = (c.precipitation || 0) > 0;
  if ([56, 57, 66, 67].indexOf(code) >= 0) return ['bad', 'Icy - freezing rain'];
  if ((c.snowfall || 0) > 0 || [71, 73, 75, 77, 85, 86].indexOf(code) >= 0) return ['bad', 'Snow on roads'];
  if (t <= 33 && wet) return ['bad', 'Ice likely'];
  if ([95, 96, 99].indexOf(code) >= 0) return ['warn', 'Storms - hydroplane risk'];
  if ([65, 82].indexOf(code) >= 0) return ['warn', 'Heavy rain'];
  if ([45, 48].indexOf(code) >= 0 || (c.visibility != null && c.visibility < 1000)) return ['warn', 'Fog - low visibility'];
  if ((c.wind_gusts_10m || 0) > 40) return ['warn', 'High wind gusts'];
  if (wet || [51, 53, 55, 61, 63, 80, 81].indexOf(code) >= 0) return ['info', 'Wet roads'];
  if (t <= 37) return ['info', 'Watch bridges for black ice'];
  return ['ok', 'Dry'];
}

export function startWeather(box, onAlerts, onCurrent) {
  var pos = null;
  try { pos = JSON.parse(localStorage.getItem('vdash_lastpos')); } catch (e) {}

  function render(c, alerts) {
    var r = road(c);
    box.querySelector('.wx-temp').textContent = Math.round(c.temperature_2m) + '°';
    box.querySelector('.wx-sky').textContent = WX_CODES[c.weather_code] || '';
    var rd = box.querySelector('.wx-road');
    rd.textContent = r[1];
    rd.dataset.level = r[0];
    var al = box.querySelector('.wx-alert');
    al.hidden = !alerts.length;
    al.innerHTML = alerts.length ? '<span>' + alerts[0].properties.event.replace(/[<>&]/g, '') + (alerts.length > 1 ? ' +' + (alerts.length - 1) : '') + '</span>' : '';
    onAlerts(alerts);
    onCurrent && onCurrent(c, pos);
  }

  function load() {
    if (!pos) return;
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + pos[0] + '&longitude=' + pos[1] +
      '&current=temperature_2m,weather_code,precipitation,snowfall,visibility,wind_gusts_10m,is_day,cloud_cover,wind_speed_10m,wind_direction_10m' +
      '&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch';
    var wx = fetch(url).then(function (r) { return r.json(); });
    var al = fetch('https://api.weather.gov/alerts/active?point=' + pos[0].toFixed(4) + ',' + pos[1].toFixed(4))
      .then(function (r) { return r.json(); }).then(function (d) { return d.features || []; }).catch(function () { return []; });
    Promise.all([wx, al]).then(function (res) { render(res[0].current, res[1]); }).catch(function () {
      box.querySelector('.wx-sky').textContent = 'Weather offline';
    });
  }

  function locate() {
    if (!navigator.geolocation) return load();
    navigator.geolocation.getCurrentPosition(function (p) {
      pos = [+p.coords.latitude.toFixed(3), +p.coords.longitude.toFixed(3)];
      try { localStorage.setItem('vdash_lastpos', JSON.stringify(pos)); } catch (e) {}
      load();
    }, function () {
      if (!pos) box.querySelector('.wx-sky').textContent = 'Allow location for weather';
      load();
    }, { maximumAge: 300000, timeout: 15000 });
  }

  locate();
  setInterval(locate, 600000);
}
