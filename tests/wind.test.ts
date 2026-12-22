import { describe, expect, it } from 'vitest'
import { coastline, region } from '../src/content/maps/saltwind'
import { Wind, windToward } from '../src/render/weather/wind'

describe('wind', () => {
  it('carries gusts and clouds downwind, without a jump when the speed changes', () => {
    const wind = new Wind()
    const { uGustDrift, uCloudDrift } = wind.uniforms
    // The offset is added to the sample point, so a pattern moves the opposite way.
    wind.update(5, 2, true)
    expect(uGustDrift.value.x).toBeCloseTo(-10 * windToward.x)
    expect(uGustDrift.value.y).toBeCloseTo(-10 * windToward.z)
    const clouds = uCloudDrift.value.clone()
    wind.update(18, 0, false)
    expect(uCloudDrift.value).toEqual(clouds)
    wind.update(18, 1, false)
    expect(uGustDrift.value.length()).toBeCloseTo(28)
    expect(uCloudDrift.value.clone().normalize().dot(uGustDrift.value.clone().normalize())).toBeCloseTo(1)
    wind.update(18, 0, true)
    expect(uGustDrift.value.length()).toBe(0)
  })

  it('drives rain across the view by the side the wind comes from', () => {
    const wind = new Wind()
    wind.update(18, 0, true)
    const { x, z } = windToward
    expect(wind.across({ x, z })).toBeCloseTo(6.3)
    expect(wind.across({ x: -x, z: -z })).toBeCloseTo(-6.3)
    expect(wind.across({ x: -z, z: x })).toBeCloseTo(0)
  })
})

it('puts Saltwind lakes inside the coastline and the map edge in open sea', () => {
  const radius = (x: number, z: number) => Math.hypot((x - coastline.x) / coastline.rx, z / coastline.rz)
  // openWater() in render/water/basin.ts fades from .86 to 1.04.
  expect(radius(120, -3190)).toBeLessThan(.86)
  expect(radius(23200, -310)).toBeLessThan(.92)
  for (const [x, z] of [[region.west, 0], [region.east, 0], [0, region.north], [0, region.south]]) {
    expect(radius(x, z)).toBeGreaterThan(1.04)
  }
})
