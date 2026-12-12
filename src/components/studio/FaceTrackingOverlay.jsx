import { useEffect, useRef, useState } from 'react'

const EXIT_DURATION = 420

function isValidFace(face) {
  if (!face?.box) return false
  const { originX, originY, width, height } = face.box
  return (
    Number.isFinite(originX) &&
    Number.isFinite(originY) &&
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0
  )
}

export function FaceTrackingOverlay({ faces, width, height }) {
  const [tracks, setTracks] = useState([])
  const groupsRef = useRef(new Map())
  const positionsRef = useRef(new Map())

  useEffect(() => {
    const now = performance.now()
    // Keep stale tracks mounted long enough for the SVG exit animation to finish.
    // eslint-disable-next-line react/set-state-in-effect
    setTracks((previous) => {
      const activeFaces = faces.filter(isValidFace)
      const activeIds = new Set(
        activeFaces.map((face, index) => face.trackId ?? index),
      )
      const next = activeFaces.map((face, index) => ({
        ...face,
        trackId: face.trackId ?? index,
        lostAt: null,
      }))
      const fading = previous
        .filter((face) => !activeIds.has(face.trackId))
        .map((face) => ({ ...face, lostAt: face.lostAt ?? now }))
        .filter((face) => now - face.lostAt < EXIT_DURATION)
      return [...next, ...fading]
    })
    const expiry = window.setTimeout(() => {
      const currentTime = performance.now()
      setTracks((previous) =>
        previous.filter(
          (face) => face.lostAt === null || currentTime - face.lostAt < EXIT_DURATION,
        ),
      )
    }, EXIT_DURATION)
    return () => window.clearTimeout(expiry)
  }, [faces])

  useEffect(() => {
    const targets = new Map(
      tracks.map((face) => [
        face.trackId,
        { box: face.box, active: face.lostAt === null },
      ]),
    )
    let frameId = 0
    let previousTime = 0
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const animate = (timestamp) => {
      const delta = Math.min(previousTime ? timestamp - previousTime : 16, 50)
      previousTime = timestamp
      let moving = false

      targets.forEach(({ box, active }, trackId) => {
        const group = groupsRef.current.get(trackId)
        if (!group) return

        let position = positionsRef.current.get(trackId)
        if (!position) {
          position = {
            x: box.originX + box.width * 0.08,
            y: box.originY + box.height * 0.08,
            width: box.width * 0.84,
            height: box.height * 0.84,
            opacity: 0,
          }
          positionsRef.current.set(trackId, position)
        }

        const blend = reducedMotion ? 1 : 1 - Math.exp(-delta / 90)
        const next = {
          x: position.x + (box.originX - position.x) * blend,
          y: position.y + (box.originY - position.y) * blend,
          width: position.width + (box.width - position.width) * blend,
          height: position.height + (box.height - position.height) * blend,
          opacity: position.opacity + ((active ? 1 : 0) - position.opacity) * blend,
        }
        group.setAttribute(
          'transform',
          `translate(${next.x} ${next.y}) scale(${next.width / 100} ${next.height / 100})`,
        )
        group.style.opacity = String(next.opacity)
        positionsRef.current.set(trackId, next)

        if (
          Math.abs(next.x - box.originX) > 0.2 ||
          Math.abs(next.y - box.originY) > 0.2 ||
          Math.abs(next.width - box.width) > 0.2 ||
          Math.abs(next.height - box.height) > 0.2 ||
          Math.abs(next.opacity - (active ? 1 : 0)) > 0.01
        ) {
          moving = true
        }
      })

      for (const trackId of positionsRef.current.keys()) {
        if (!targets.has(trackId)) positionsRef.current.delete(trackId)
      }

      if (moving) frameId = requestAnimationFrame(animate)
    }

    frameId = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frameId)
  }, [height, tracks, width])

  if (!width || !height) return null

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
    >
      {tracks.map((face) => (
        <g
          key={face.trackId}
          ref={(element) => {
            if (element) groupsRef.current.set(face.trackId, element)
            else groupsRef.current.delete(face.trackId)
          }}
          className={face.lostAt === null ? 'face-track--active' : 'face-track--lost'}
          style={{ opacity: 0 }}
        >
          <rect
            x="0"
            y="0"
            width="100"
            height="100"
            className="face-track-outline"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d="M 0 25 V 0 H 25 M 75 0 H 100 V 25 M 100 75 V 100 H 75 M 25 100 H 0 V 75"
            className="face-track-corners"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      ))}
    </svg>
  )
}
