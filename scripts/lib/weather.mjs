// Morning weather facts for Jutarnja doza: Belgrade now and today, a few Serbian cities, sun and moon.
// Source: Open-Meteo (free, no key). Returns a plain-text block for the prompt, or null when the service fails.

const PLACES = [
  { name: 'Beograd', lat: 44.8125, lon: 20.4612 },
  { name: 'Novi Sad', lat: 45.2671, lon: 19.8335 },
  { name: 'Niš', lat: 43.3209, lon: 21.8958 },
  { name: 'Kragujevac', lat: 44.0128, lon: 20.9114 },
  { name: 'Zlatibor', lat: 43.7286, lon: 19.6997 },
];

// WMO weather codes, in Serbian.
const CODE = {
  0: 'vedro', 1: 'pretežno vedro', 2: 'delimično oblačno', 3: 'oblačno', 45: 'magla', 48: 'magla sa injem',
  51: 'slaba rosulja', 53: 'rosulja', 55: 'jaka rosulja', 56: 'ledena rosulja', 57: 'jaka ledena rosulja',
  61: 'slaba kiša', 63: 'kiša', 65: 'jaka kiša', 66: 'ledena kiša', 67: 'jaka ledena kiša',
  71: 'slab sneg', 73: 'sneg', 75: 'jak sneg', 77: 'snežna zrnca', 80: 'slabi pljuskovi', 81: 'pljuskovi', 82: 'jaki pljuskovi',
  85: 'snežni pljuskovi', 86: 'jaki snežni pljuskovi', 95: 'grmljavina', 96: 'grmljavina sa gradom', 99: 'jaka grmljavina sa gradom',
};
const desc = (c) => CODE[c] || 'promenljivo';
const round = (x) => Math.round(x);
const hm = (iso) => iso.slice(11, 16);

// Moon phase from the mean synodic month, counted from the new moon of 6 January 2000, 18:14 UTC.
export function moon(date = new Date()) {
  const SYN = 29.530588853;
  const age = ((((date - Date.UTC(2000, 0, 6, 18, 14)) / 86400e3) % SYN) + SYN) % SYN;
  const lit = Math.round(((1 - Math.cos((2 * Math.PI * age) / SYN)) / 2) * 100);
  const name =
    age < 1.2 || age > SYN - 1.2 ? 'mlad mesec' :
    age < 6.4 ? 'rastući srp' :
    age < 8.4 ? 'prva četvrt' :
    age < 13.8 ? 'rastući mesec' :
    age < 15.8 ? 'pun mesec' :
    age < 21.1 ? 'opadajući mesec' :
    age < 23.1 ? 'poslednja četvrt' : 'opadajući srp';
  const toFull = Math.round((SYN / 2 - age + SYN) % SYN);
  const toNew = Math.round(SYN - age);
  return { name, lit, toFull, toNew };
}

export async function morningWeather(log = console.log) {
  const q = new URLSearchParams({
    latitude: PLACES.map((p) => p.lat).join(','),
    longitude: PLACES.map((p) => p.lon).join(','),
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,sunrise,sunset,daylight_duration',
    timezone: 'Europe/Belgrade',
    forecast_days: '1',
    wind_speed_unit: 'kmh',
  });
  let data;
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(20e3) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
    if (!Array.isArray(data)) data = [data];
  } catch (e) {
    log(`weather unavailable (${e.message}); bulletin without weather`);
    return null;
  }
  const [bg, ...rest] = data;
  const d = bg.daily;
  const c = bg.current;
  const daylight = Math.round(d.daylight_duration[0] / 60);
  const m = moon();
  const lines = [
    `Beograd sada: ${round(c.temperature_2m)} °C (subjektivni osećaj ${round(c.apparent_temperature)} °C), ${desc(c.weather_code)}, vetar ${round(c.wind_speed_10m)} km/h.`,
    `Beograd danas: ${desc(d.weather_code[0])}, najniža ${round(d.temperature_2m_min[0])} °C, najviša ${round(d.temperature_2m_max[0])} °C, verovatnoća padavina ${d.precipitation_probability_max[0] ?? 0} %, padavine ${String(d.precipitation_sum[0] ?? 0).replace('.', ',')} mm, vetar do ${round(d.wind_speed_10m_max[0])} km/h.`,
    `Ostatak Srbije danas: ${rest.map((r, i) => `${PLACES[i + 1].name} ${desc(r.daily.weather_code[0])}, od ${round(r.daily.temperature_2m_min[0])} do ${round(r.daily.temperature_2m_max[0])} °C`).join('; ')}.`,
    `Sunce u Beogradu: izlazi u ${hm(d.sunrise[0])}, zalazi u ${hm(d.sunset[0])}, dan traje ${Math.floor(daylight / 60)} sati i ${daylight % 60} minuta.`,
    `Mesec: ${m.name}, osvetljeno ${m.lit} %${m.name === 'pun mesec' || m.name === 'mlad mesec' ? '' : m.toFull < m.toNew ? `, pun mesec za ${m.toFull} dana` : `, mlad mesec za ${m.toNew} dana`}.`,
  ];
  log(`weather: ${lines[0]}`);
  return lines.join('\n');
}
