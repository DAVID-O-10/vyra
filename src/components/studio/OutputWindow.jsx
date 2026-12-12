import { useCallback, useEffect, useRef, useState } from 'react'
import { CompositionRenderer } from '../../engine/renderer'
import { DEFAULT_FORMAT, previewFor, resolveFormat } from '../../lib/formats'
import { CornerTicks } from '../ui/CornerTicks'
import { cx } from '../ui/cx'
import { LiveFaceStage } from './LiveFaceCapture'

export function OutputWindow() {
  const [output, setOutput] = useState(null)
  const [liveFrames, setLiveFrames] = useState([])
  const [liveTracking, setLiveTracking] = useState({ faces: [], videoSize: null })
  const [liveStream, setLiveStream] = useState(null)
  const [error, setError] = useState('')
  const [clientId] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2)}`)
  const containerRef = useRef(null)
  const outputRef = useRef(null)
  const rendererRef = useRef(null)
  const peerRef = useRef(null)
  const peerSessionRef = useRef(null)
  const pendingCandidatesRef = useRef([])

  const channelName =
    new URLSearchParams(window.location.search).get('channel') ?? 'vyra-output'
  const manifest = output?.manifest
  const compositionId = manifest?.id
  const format = resolveFormat(manifest?.format ?? DEFAULT_FORMAT)
  const isLiveOutput = output?.mode === 'live'
  const handleStreamError = useCallback((message) => {
    setError(`Live video playback failed: ${message}`)
  }, [])

  useEffect(() => {
    outputRef.current = output
  }, [output])

  useEffect(() => {
    if (!('BroadcastChannel' in window)) {
      setError('This browser does not support live output windows.')
      return undefined
    }

    const channel = new BroadcastChannel(channelName)
    channel.onmessage = async ({ data }) => {
      if (data?.type === 'state') {
        setOutput(data.payload)
        if (data.payload?.mode !== 'live') {
          setLiveStream(null)
          setLiveFrames([])
          setLiveTracking({ faces: [], videoSize: null })
          peerRef.current?.close()
          peerRef.current = null
          peerSessionRef.current = null
          pendingCandidatesRef.current = []
        }
      } else if (data?.type === 'live-frames') {
        setLiveFrames(Array.isArray(data.frames) ? data.frames : [])
        setLiveTracking({
          faces: Array.isArray(data.faces) ? data.faces : [],
          videoSize: data.videoSize ?? null,
        })
      } else if (data?.type === 'rtc-offer') {
        if (!('RTCPeerConnection' in window)) {
          const message = 'This browser cannot receive live video.'
          setError(message)
          channel.postMessage({ type: 'rtc-error', sessionId: data.sessionId, message })
          return
        }

        peerRef.current?.close()
        let peer
        try {
          peer = new RTCPeerConnection()
        } catch (cause) {
          const message =
            cause instanceof Error
              ? `Unable to create the live video receiver: ${cause.message}`
              : 'Unable to create the live video receiver.'
          setError(message)
          channel.postMessage({ type: 'rtc-error', sessionId: data.sessionId, message })
          return
        }

        peerRef.current = peer
        peerSessionRef.current = data.sessionId
        pendingCandidatesRef.current = []
        setLiveStream(null)
        peer.ontrack = (event) => {
          if (peerSessionRef.current !== data.sessionId) return
          const stream = event.streams[0] ?? new MediaStream([event.track])
          setLiveStream(stream)
        }
        peer.onicecandidate = ({ candidate }) => {
          if (!candidate || peerSessionRef.current !== data.sessionId) return
          channel.postMessage({
            type: 'rtc-candidate',
            source: 'output',
            sessionId: data.sessionId,
            candidate: candidate.toJSON(),
          })
        }
        peer.onconnectionstatechange = () => {
          if (peerSessionRef.current !== data.sessionId) return
          if (peer.connectionState === 'connected') {
            setError('')
            channel.postMessage({ type: 'rtc-connected', sessionId: data.sessionId })
          } else if (peer.connectionState === 'failed') {
            const message = 'The live video connection could not be established.'
            setError(message)
            channel.postMessage({ type: 'rtc-error', sessionId: data.sessionId, message })
          }
        }

        try {
          await peer.setRemoteDescription(data.description)
          if (peerRef.current !== peer) return
          const candidates = pendingCandidatesRef.current.splice(0)
          await Promise.all(candidates.map((candidate) => peer.addIceCandidate(candidate)))
          if (peerRef.current !== peer) return
          const answer = await peer.createAnswer()
          await peer.setLocalDescription(answer)
          if (peerRef.current !== peer) return
          channel.postMessage({
            type: 'rtc-answer',
            sessionId: data.sessionId,
            description: {
              type: peer.localDescription.type,
              sdp: peer.localDescription.sdp,
            },
          })
        } catch (cause) {
          if (peerRef.current !== peer) return
          const message =
            cause instanceof Error
              ? `Unable to receive live video: ${cause.message}`
              : 'Unable to receive live video.'
          setError(message)
          channel.postMessage({ type: 'rtc-error', sessionId: data.sessionId, message })
          if (peerRef.current === peer) {
            peer.close()
            peerRef.current = null
            peerSessionRef.current = null
          }
        }
      } else if (
        data?.type === 'rtc-candidate' &&
        data.source === 'studio' &&
        data.sessionId === peerSessionRef.current &&
        peerRef.current
      ) {
        const peer = peerRef.current
        try {
          if (peer.remoteDescription) {
            await peer.addIceCandidate(data.candidate)
          } else {
            pendingCandidatesRef.current.push(data.candidate)
          }
        } catch (cause) {
          if (peerRef.current !== peer) return
          const message =
            cause instanceof Error
              ? `Unable to add a live video route: ${cause.message}`
              : 'Unable to add a live video route.'
          setError(message)
          channel.postMessage({ type: 'rtc-error', sessionId: data.sessionId, message })
        }
      } else if (data?.type === 'rtc-connected') {
        setError('')
      } else if (data?.type === 'rtc-error') {
        setError(data.message)
      }
    }
    channel.postMessage({ type: 'request', clientId })

    return () => {
      channel.close()
      peerRef.current?.close()
      peerRef.current = null
      peerSessionRef.current = null
      pendingCandidatesRef.current = []
    }
  }, [channelName, clientId])

  useEffect(() => {
    const container = containerRef.current
    if (!container || !manifest || !output?.sources?.length || !compositionId) {
      return undefined
    }

    let cancelled = false
    let frameId = 0
    let rendererPlaying = true
    let renderer

    try {
      const preview = previewFor(manifest.format)
      renderer = new CompositionRenderer({
        width: preview.width,
        height: preview.height,
      })
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Unable to open the output preview: ${cause.message}`
          : 'Unable to open the output preview.',
      )
      return undefined
    }

    renderer.canvas.style.display = 'block'
    renderer.canvas.style.width = '100%'
    renderer.canvas.style.height = '100%'
    rendererRef.current = renderer
    container.replaceChildren(renderer.canvas)

    renderer
      .prepare(manifest, output.sources)
      .then(() => {
        if (cancelled) {
          renderer.destroy()
          return
        }

        const current = outputRef.current
        renderer.updateManifest(current?.manifest ?? manifest)
        renderer.startAt(current?.time ?? output.time ?? 0)
        const draw = () => {
          if (cancelled) return
          const current = outputRef.current
          if (current?.mode === 'composition') {
            if (current.playing && !rendererPlaying) {
              renderer.resume()
              rendererPlaying = true
            } else if (!current.playing && rendererPlaying) {
              renderer.pause()
              rendererPlaying = false
            }
            const elapsed = current.playing
              ? Math.max(0, (Date.now() - current.sentAt) / 1000)
              : 0
            const time = Math.min(
              current.manifest.duration,
              current.time + elapsed,
            )
            renderer.draw(time)
          } else if (rendererPlaying) {
            renderer.pause()
            rendererPlaying = false
          }
          frameId = requestAnimationFrame(draw)
        }
        draw()
      })
      .catch((cause) => {
        if (cancelled) return
        setError(
          cause instanceof Error
            ? `Unable to render the output preview: ${cause.message}`
            : 'Unable to render the output preview.',
        )
      })

    return () => {
      cancelled = true
      cancelAnimationFrame(frameId)
      container.replaceChildren()
      renderer.destroy()
      if (rendererRef.current === renderer) rendererRef.current = null
    }
  }, [compositionId])

  useEffect(() => {
    const renderer = rendererRef.current
    const current = outputRef.current
    if (!renderer?.ready || !current?.manifest) return
    renderer.updateManifest(current.manifest)
    renderer.draw(current.time ?? 0)
  }, [
    manifest?.id,
    manifest?.look,
    manifest?.text?.headline,
    manifest?.text?.subtitle,
    manifest?.typeStyle,
  ])

  return (
    <main
      className={cx(
        'flex items-center justify-center bg-[#05060a]',
        isLiveOutput ? 'h-[100dvh] w-full overflow-hidden' : 'min-h-[100dvh] p-3 sm:p-5',
      )}
    >
      <div className={cx(isLiveOutput ? 'h-full w-full' : `mx-auto w-full ${format.wrapperClass}`)}>
        <div
          className={cx(
            'relative overflow-hidden bg-[#07080e]',
            isLiveOutput
              ? 'h-full w-full'
              : `w-full border border-hairline ${format.stageClass}`,
          )}
          style={isLiveOutput ? undefined : { aspectRatio: format.aspect }}
        >
          <div ref={containerRef} className="absolute inset-0 overflow-hidden" />

          {output?.mode === 'live' && (
            <LiveFaceStage
              active
              fullScreen
              videoRef={null}
              faces={[]}
              margin={output.margin}
              filter={output.look}
              copies={output.copies}
              headline={output.headline}
              subtitle={output.subtitle}
              typeStyle={output.typeStyle}
              imageFrames={liveFrames}
              liveStream={liveStream}
              trackingFaces={liveTracking.faces}
              videoSize={liveTracking.videoSize}
              onStreamError={handleStreamError}
            />
          )}

          {(!output || output.mode === 'idle') && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center">
              <span className="mono-label text-steel/70">WAITING FOR PREVIEW</span>
              <p className="mono-meta text-steel/40">
                OPEN THE LIVE OUTPUT FROM THE VYRA STUDIO
              </p>
            </div>
          )}

          {error && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-obsidian/90 p-6">
              <p className="mono-meta max-w-lg text-center text-danger" role="alert">
                {error}
              </p>
            </div>
          )}

          <CornerTicks tone="strong" />
        </div>
      </div>
      <div className="grain-overlay pointer-events-none fixed inset-0 z-50" aria-hidden="true" />
    </main>
  )
}
