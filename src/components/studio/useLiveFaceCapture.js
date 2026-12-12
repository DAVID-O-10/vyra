import { useCallback, useEffect, useRef, useState } from 'react'
import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision'

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm'
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_full_range/float16/1/blaze_face_full_range.tflite'

function assignTrackIds(faces, previousTracks, timestamp, nextTrackId) {
  const tracks = previousTracks.filter((track) => timestamp - track.lastSeen < 700)
  const pairs = []

  faces.forEach((face, faceIndex) => {
    const centerX = face.box.originX + face.box.width / 2
    const centerY = face.box.originY + face.box.height / 2

    tracks.forEach((track) => {
      const trackCenterX = track.box.originX + track.box.width / 2
      const trackCenterY = track.box.originY + track.box.height / 2
      const distance = Math.hypot(centerX - trackCenterX, centerY - trackCenterY)
      const maxDistance =
        Math.max(face.box.width, face.box.height, track.box.width, track.box.height) * 2.2

      if (distance <= maxDistance) pairs.push({ faceIndex, trackId: track.id, distance })
    })
  })

  pairs.sort((a, b) => a.distance - b.distance)
  const assignedFaces = new Map()
  const assignedTracks = new Set()
  pairs.forEach(({ faceIndex, trackId }) => {
    if (assignedFaces.has(faceIndex) || assignedTracks.has(trackId)) return
    assignedFaces.set(faceIndex, trackId)
    assignedTracks.add(trackId)
  })

  const updatedTracks = new Map(tracks.map((track) => [track.id, track]))
  const trackedFaces = faces.map((face, faceIndex) => {
    const trackId = assignedFaces.get(faceIndex) ?? nextTrackId++
    updatedTracks.set(trackId, { id: trackId, box: face.box, lastSeen: timestamp })
    return { ...face, trackId }
  })

  return {
    faces: trackedFaces,
    tracks: [...updatedTracks.values()],
    nextTrackId,
  }
}

export function useLiveFaceCapture() {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const detectorRef = useRef(null)
  const requestRef = useRef(0)
  const animationRef = useRef(0)
  const lastDetectionRef = useRef(0)
  const processFrameRef = useRef(null)
  const faceTracksRef = useRef([])
  const nextTrackIdRef = useRef(0)
  const [phase, setPhase] = useState('idle')
  const [error, setError] = useState('')
  const [faces, setFaces] = useState([])

  const releaseCapture = useCallback(() => {
    cancelAnimationFrame(animationRef.current)
    animationRef.current = 0

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }

    if (videoRef.current) videoRef.current.srcObject = null

    detectorRef.current?.close()
    detectorRef.current = null
    faceTracksRef.current = []
  }, [])

  const stopCapture = useCallback(() => {
    requestRef.current += 1
    releaseCapture()
    setError('')
    setPhase('idle')
  }, [releaseCapture])

  processFrameRef.current = (timestamp, requestId) => {
    if (requestId !== requestRef.current || !detectorRef.current) return

    animationRef.current = requestAnimationFrame((nextTimestamp) =>
      processFrameRef.current?.(nextTimestamp, requestId),
    )

    if (timestamp - lastDetectionRef.current < 100) return
    lastDetectionRef.current = timestamp

    const video = videoRef.current
    if (!video?.videoWidth) return

    try {
      const detections = detectorRef.current.detectForVideo(video, timestamp).detections
      const detectedFaces = detections
        .filter((face) => face.boundingBox)
        .map((face) => ({
          box: face.boundingBox,
          confidence: face.categories?.[0]?.score ?? null,
        }))
      const tracked = assignTrackIds(
        detectedFaces,
        faceTracksRef.current,
        timestamp,
        nextTrackIdRef.current,
      )
      faceTracksRef.current = tracked.tracks
      nextTrackIdRef.current = tracked.nextTrackId
      setFaces(tracked.faces)
    } catch (cause) {
      releaseCapture()
      setPhase('error')
      setError(
        cause instanceof Error
          ? `Face detection stopped: ${cause.message}`
          : 'Face detection stopped unexpectedly.',
      )
    }
  }

  const startCapture = useCallback(async () => {
    const requestId = ++requestRef.current
    setError('')
    setFaces([])
    faceTracksRef.current = []
    nextTrackIdRef.current = 0

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setPhase('error')
      setError('Window capture is not available in this browser. Try the latest Chrome or Edge.')
      return false
    }

    setPhase('selecting')

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          displaySurface: 'window',
          frameRate: { ideal: 30 },
        },
        audio: false,
      })

      if (requestId !== requestRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return false
      }

      streamRef.current = stream
      videoRef.current.srcObject = stream
      await videoRef.current.play()

      if (requestId !== requestRef.current) return false

      setPhase('loading')
      const vision = await FilesetResolver.forVisionTasks(WASM_URL)
      const detector = await FaceDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL },
        runningMode: 'VIDEO',
        minDetectionConfidence: 0.35,
      })

      if (requestId !== requestRef.current) {
        detector.close()
        return false
      }

      detectorRef.current = detector
      lastDetectionRef.current = 0
      setPhase('active')
      animationRef.current = requestAnimationFrame((timestamp) =>
        processFrameRef.current?.(timestamp, requestId),
      )

      stream.getVideoTracks()[0]?.addEventListener(
        'ended',
        () => {
          if (requestId === requestRef.current) stopCapture()
        },
        { once: true },
      )

      return true
    } catch (cause) {
      if (requestId !== requestRef.current) return false
      releaseCapture()
      setPhase('error')
      setError(
        cause instanceof Error
          ? cause.name === 'NotAllowedError'
            ? 'Window sharing was cancelled or permission was denied.'
            : `Unable to start live mode: ${cause.message}`
          : 'Unable to start live mode.',
      )
      return false
    }
  }, [releaseCapture, stopCapture])

  useEffect(
    () => () => {
      requestRef.current += 1
      cancelAnimationFrame(animationRef.current)
      streamRef.current?.getTracks().forEach((track) => track.stop())
      detectorRef.current?.close()
    },
    [],
  )

  return { videoRef, phase, error, faces, startCapture, stopCapture }
}
