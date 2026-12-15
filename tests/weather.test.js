import test from 'node:test'
import assert from 'node:assert/strict'
import { advanceClouds, createWeather, isDaytime, sun } from '../src/weather.js'

const response = (values = {}) => ({
  ok: true,
  async json() {
    return { current: {
      time: '2024-12-31T23:45', temperature_2m: 10, relative_humidity_2m: 85,
      wind_speed_10m: 5, wind_gusts_10m: 7, precipitation: 2, cloud_cover: 89,
      ...values
    } }
  }
})

function setup(t, fetch, changed) {
  t.mock.method(globalThis, 'fetch', fetch)
  const weather = createWeather(changed)
  t.after(() => weather.stop())
  return weather
}

test('gusts and weather changes alter cloud speed without reversing or jumping', () => {
  let distance = 10000
  for (const wind of [5, 7, 9, 7, 5, 0, 15, 0]) {
    const next = advanceClouds(distance, wind, 1 / 60)
    assert.ok(next > distance)
    assert.ok(Math.abs(next - distance - (wind * 1.8 + 2) / 60) < 1e-10)
    distance = next
  }
})

test('cloud travel is frame-rate independent and bounded on tab resume', () => {
  for (const fps of [10, 30, 60, 120]) {
    let distance = 0
    for (let i = 0; i < fps; i++) distance = advanceClouds(distance, 5, 1 / fps)
    assert.ok(Math.abs(distance - 11) < 1e-10)
  }
  assert.equal(advanceClouds(10, 5, 60), 11.1)
  assert.equal(advanceClouds(10, 5, 0), 10)
  assert.equal(advanceClouds(10, 5, -1), 10)
})

test('the button follows the seasonal sun, including dawn and dusk', () => {
  for (const day of [1, 80, 172, 266, 355, 366]) {
    assert.equal(isDaytime({ day, hour: 0 }), false)
    assert.equal(isDaytime({ day, hour: 12 }), true)
    assert.equal(isDaytime({ day, hour: 23.75 }), false)
    assert.ok(Math.abs(Math.hypot(...sun({ day, hour: 12 })) - 1) < 1e-10)
  }
  for (const hour of [6, 18]) {
    assert.equal(isDaytime({ day: 172, hour }), true)
    assert.equal(isDaytime({ day: 355, hour }), false)
  }
})

test('noon preserves weather and date, and resume restores all live values', async t => {
  const wx = setup(t, async () => response())
  await wx.start()
  assert.equal(wx.status, 'live')
  assert.equal(wx.s.hour, 23.75)
  assert.equal(wx.s.day, 366)
  assert.equal(wx.s.rain, 50)
  assert.equal(wx.s.gust, 40)
  const live = { ...wx.s }
  wx.set('rain', 92)
  wx.makeDay()
  assert.equal(wx.status, 'manual')
  assert.deepEqual(wx.s, { ...live, rain: 92, hour: 12 })
  assert.ok(isDaytime(wx.s))
  await wx.resume()
  assert.equal(wx.status, 'live')
  assert.deepEqual(wx.s, live)
})

test('late forecasts refresh untouched fields without moving the sun back', async t => {
  let finish
  const wx = setup(t, () => new Promise(resolve => { finish = resolve }))
  const pending = wx.start()
  wx.makeDay()
  wx.set('cloud', 21)
  finish(response({ temperature_2m: 17 }))
  await pending
  assert.equal(wx.s.temp, 17)
  assert.equal(wx.s.cloud, 21)
  assert.equal(wx.s.hour, 12)
  assert.equal(wx.status, 'manual')
})

test('superseded and stopped requests cannot overwrite fresh data or notify', async t => {
  const queue = []
  let changes = 0
  const wx = setup(t, () => new Promise(resolve => queue.push(resolve)), () => changes++)
  const first = wx.start()
  const second = wx.resume()
  queue[1](response({ temperature_2m: 24 }))
  await second
  queue[0](response())
  await first
  assert.equal(wx.s.temp, 24)
  const last = wx.start()
  wx.stop()
  const count = changes
  queue[2](response())
  await last
  assert.equal(changes, count)
  assert.equal(wx.s.temp, 24)
})

test('offline time uses the property timezone across midnight and recovers', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-01-01T05:58:00Z') })
  const replies = [{ ok: false }, { ok: true, json: () => ({}) }, response()]
  const wx = setup(t, async () => replies.shift())
  await wx.start()
  assert.equal(wx.status, 'offline')
  assert.equal(wx.s.day, 365)
  assert.equal(wx.s.hour, 23.75)
  wx.makeDay()
  assert.ok(isDaytime(wx.s))
  t.mock.timers.tick(120000)
  await wx.resume()
  assert.equal(wx.status, 'offline')
  assert.equal(wx.s.day, 1)
  assert.equal(wx.s.hour, 0)
  await wx.resume()
  assert.equal(wx.status, 'live')
})

test('sliders clamp and snap without accepting invalid control keys', () => {
  const wx = createWeather()
  wx.set('wind', '4.89')
  wx.set('hour', 24)
  wx.set('day', 0)
  wx.set('hour', NaN)
  wx.set('unexpected', 40)
  assert.equal(wx.s.wind, 4.9)
  assert.equal(wx.s.hour, 23.75)
  assert.equal(wx.s.day, 1)
  assert.equal(wx.s.unexpected, undefined)
})
