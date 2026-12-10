export function hashString(value) {
  let hash = 2166136261
  const str = String(value)
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export function mulberry32(seed) {
  let a = seed >>> 0
  return function random() {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function pick(random, list) {
  return list[Math.floor(random() * list.length) % list.length]
}

export function range(random, min, max) {
  return min + random() * (max - min)
}

export const easeOutCubic = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3)
export const easeInOutSine = (t) =>
  -(Math.cos(Math.PI * Math.min(1, Math.max(0, t))) - 1) / 2
export const easeOutQuart = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 4)
