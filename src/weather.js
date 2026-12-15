// All visitors see the same regional conditions. No device location is needed.
const forecast = 'https://api.open-meteo.com/v1/forecast?latitude=38.85&longitude=-97.79&current=temperature_2m,relative_humidity_2m,cloud_cover,wind_speed_10m,wind_gusts_10m,precipitation,rain,surface_pressure,visibility&wind_speed_unit=ms&timezone=auto'
const defaults = {
  lat: 39, wind: 2.2, gust: 15, temp: 15, alt: 23, pressure: 0,
  humidity: 50, cloud: 28, rain: 0, haze: 22
}
const ranges = {
  hour: [0, 23.75, 4], day: [1, 366], lat: [-80, 80, 1000],
  wind: [0, 15, 10], gust: [0, 80], temp: [-10, 46], alt: [-100, 4800],
  pressure: [-80, 80], humidity: [0, 100], cloud: [0, 100], rain: [0, 100], haze: [0, 100]
}
const { sin, cos, PI, min, max, round } = Math

// Local solar hour and fractional year, in the scene's east, north, up axes.
export function sun({ day, hour, lat = defaults.lat }) {
  const a = 2 * PI / 365 * (day - 1 + (hour - 12) / 24)
  const l = lat * PI / 180
  const h = (hour - 12) * PI / 12
  const d = .006918 - .399912 * cos(a) + .070257 * sin(a)
    - .006758 * cos(2*a) + .000907 * sin(2*a) - .002697 * cos(3*a) + .00148 * sin(3*a)
  return [
    -cos(d) * sin(h),
    cos(l) * sin(d) - sin(l) * cos(d) * cos(h),
    sin(l) * sin(d) + cos(l) * cos(d) * cos(h)
  ]
}

export const isDaytime = s => sun(s)[2] > 0

// Accumulate meters traveled so gusts only change the next step, never past motion.
export function advanceClouds(distance, wind, dt) {
  return distance + (max(0, wind) * 1.8 + 2) * min(.1, max(0, dt))
}

function bounded(key, value) {
  const [low, high, scale = 1] = ranges[key]
  return min(high, max(low, round(value * scale) / scale))
}

function clock(year, month, date, hour, minute) {
  return {
    day: (Date.UTC(year, month - 1, date) - Date.UTC(year, 0, 0)) / 86400000,
    hour: hour + Math.floor(minute / 15) / 4
  }
}

const region = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric'
})

function regionalTime() {
  const parts = Object.fromEntries(region.formatToParts(new Date()).map(p => [p.type, Number(p.value)]))
  return clock(parts.year, parts.month, parts.day, parts.hour, parts.minute)
}

function conditions(c) {
  const time = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(c?.time)
  if (!time || !Number.isFinite(c.temperature_2m)) throw Error('Missing forecast')
  const wind = c.wind_speed_10m ?? defaults.wind
  const visibility = (c.visibility ?? 24000) / 1000
  const values = {
    ...clock(...time.slice(1).map(Number)),
    temp: c.temperature_2m, humidity: c.relative_humidity_2m ?? defaults.humidity,
    cloud: c.cloud_cover ?? defaults.cloud, wind,
    gust: ((c.wind_gusts_10m ?? wind) / max(wind, .5) - 1) * 100,
    rain: 25 * max(c.precipitation ?? 0, c.rain ?? 0),
    haze: min(90, max(5, 90 - (visibility - 1) / 23 * 85)),
    pressure: (c.surface_pressure ?? 1013.25) - 1013.25
  }
  for (const key of Object.keys(values)) {
    if (!Number.isFinite(values[key])) throw Error('Invalid forecast')
    values[key] = bounded(key, values[key])
  }
  return values
}

export function createWeather(onChange = () => {}) {
  const current = { ...defaults, ...regionalTime() }
  const s = { ...current }
  const overrides = new Set()
  let source = 'loading', timer, request

  function apply() {
    for (const key of Object.keys(current)) {
      if (!overrides.has(key)) s[key] = current[key]
    }
    onChange()
  }

  async function refresh() {
    request?.abort()
    const controller = new AbortController()
    request = controller
    const timeout = setTimeout(() => controller.abort(), 6000)
    try {
      const response = await fetch(forecast, { signal: controller.signal, cache: 'no-store' })
      if (!response.ok) throw Error('Forecast unavailable')
      const data = await response.json()
      if (request !== controller) return
      Object.assign(current, conditions(data.current))
      source = 'live'
    } catch {
      if (request !== controller) return
      Object.assign(current, regionalTime())
      source = 'offline'
    } finally {
      clearTimeout(timeout)
    }
    request = null
    apply()
  }

  function set(key, value) {
    if (!Object.hasOwn(ranges, key) || !Number.isFinite(Number(value))) return
    overrides.add(key)
    s[key] = bounded(key, Number(value))
    onChange()
  }

  return {
    s, set,
    get status() { return overrides.size ? 'manual' : source },
    start() {
      clearInterval(timer)
      timer = setInterval(refresh, 15 * 60 * 1000)
      return refresh()
    },
    stop() {
      clearInterval(timer)
      request?.abort()
      request = null
    },
    makeDay() { set('hour', 12) },
    resume() {
      overrides.clear()
      source = 'loading'
      apply()
      return refresh()
    }
  }
}
