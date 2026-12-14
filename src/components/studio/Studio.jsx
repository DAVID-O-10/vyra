import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, ExternalLink, MonitorPlay, RotateCcw, Square, X } from 'lucide-react'
import { LIMITS } from '../../lib/constants'
import { AUDIO_DEFAULTS, describeAudio, validateAudioFile } from '../../lib/audio'
import { DEFAULT_FORMAT, resolveFormat } from '../../lib/formats'
import {
  clearDraft,
  hydrateAudio,
  hydrateClips,
  loadDraft,
  saveDraftAudio,
  saveDraftClips,
  saveDraftSession,
} from '../../lib/draft'
import { buildComposition } from '../../engine/arrange'
import { analyzeAudioFile } from '../../engine/audio'
import { formatDuration } from '../../lib/format'
import { DEFAULT_LOOK, LOOKS, resolveLook } from '../../engine/looks'
import {
  DEFAULT_TYPE_STYLE,
  TYPE_STYLES,
  resolveTypeStyle,
} from '../../engine/typography'
import { analyzeClip, probeClip, releaseClip, validateFile } from '../../engine/probe'
import { StudioHeader } from '../layout/StudioHeader'
import { Button } from '../ui/Button'
import { CornerTicks } from '../ui/CornerTicks'
import { Field } from '../ui/Field'
import { cx } from '../ui/cx'
import { ClipStrip } from './ClipStrip'
import { LiveFaceStage, LiveModeControls } from './LiveFaceCapture'
import { PreviewStage } from './PreviewStage'
import { ProgressPanel } from './ProgressPanel'
import { SoundPanel } from './SoundPanel'
import { UploadZone } from './UploadZone'
import { useLiveFaceCapture } from './useLiveFaceCapture'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function TypeStylePicker({ value, onChange, disabled = false, compact = false }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Headline style">
      {TYPE_STYLES.map((style) => {
        const active = style.id === value
        return (
          <button
            key={style.id}
            type="button"
            onClick={() => onChange(style.id)}
            disabled={disabled}
            aria-pressed={active}
            className={cx(
              'group flex flex-col items-start border text-left transition-colors disabled:opacity-40',
              compact ? 'gap-2 px-2.5 py-2' : 'gap-3 px-3 py-3',
              active
                ? 'border-cloud/45 bg-white/[0.045]'
                : 'border-hairline hover:border-hairline-strong hover:bg-white/[0.02]',
            )}
          >
            <span
              className={cx(
                'flex h-7 items-center leading-none',
                style.id === 'terminal' ? 'font-mono text-[15px] font-bold' : 'font-display',
                style.id === 'monument' && 'font-bold uppercase',
                active ? 'text-cloud' : 'text-steel/70',
              )}
              style={{
                letterSpacing:
                  style.id === 'monument'
                    ? '-0.05em'
                    : style.id === 'terminal'
                      ? '0.04em'
                      : '-0.02em',
              }}
            >
              {style.sample}
            </span>
            <span className="flex w-full items-baseline justify-between gap-2">
              <span className={cx('mono-label', active ? 'text-cloud' : 'text-steel/80')}>
                {style.label}
              </span>
              <span
                className={cx(
                  'h-[5px] w-[5px] shrink-0',
                  active ? 'bg-signal' : 'bg-transparent',
                )}
              />
            </span>
            {!compact && (
              <span className="mono-meta text-[9px] text-steel/45">{style.note}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

function LookPicker({ value, onChange, disabled = false, compact = false }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Grade and look">
      {LOOKS.map((look) => {
        const active = look.id === value
        return (
          <button
            key={look.id}
            type="button"
            onClick={() => onChange(look.id)}
            disabled={disabled}
            aria-pressed={active}
            className={cx(
              'group flex flex-col items-start border text-left transition-colors disabled:opacity-40',
              compact ? 'gap-2 px-2.5 py-2' : 'gap-3 px-3 py-3',
              active
                ? 'border-cloud/45 bg-white/[0.045]'
                : 'border-hairline hover:border-hairline-strong hover:bg-white/[0.02]',
            )}
          >
            <span
              className="block h-7 w-full border border-white/10"
              style={{ background: look.swatch }}
              aria-hidden="true"
            />
            <span className="flex w-full items-baseline justify-between gap-2">
              <span className={cx('mono-label', active ? 'text-cloud' : 'text-steel/80')}>
                {look.label}
              </span>
              <span
                className={cx(
                  'h-[5px] w-[5px] shrink-0',
                  active ? 'bg-signal' : 'bg-transparent',
                )}
              />
            </span>
            {!compact && (
              <span className="mono-meta text-[9px] text-steel/45">{look.note}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

function SoundSection({
  label,
  audio,
  takeDuration,
  muted,
  onAdd,
  onChange,
  onRemove,
  onToggleMute,
  disabled,
  reading,
  error,
}) {
  return (
    <div className="mt-9">
      <div className="flex items-baseline justify-between border-b border-hairline pb-3">
        <h2 className="mono-label text-steel">{label}</h2>
        <span className="mono-meta text-steel/40">OPTIONAL</span>
      </div>
      <div className="mt-4">
        <SoundPanel
          audio={audio}
          takeDuration={takeDuration}
          muted={muted}
          onAdd={onAdd}
          onChange={onChange}
          onRemove={onRemove}
          onToggleMute={onToggleMute}
          disabled={disabled}
          reading={reading}
          error={error}
        />
      </div>
    </div>
  )
}

function StageFrame({ format, children }) {
  return (
    <div className={cx('mx-auto w-full', format.wrapperClass, 'lg:max-w-none')}>
      <div
        className={cx(
          'relative w-full overflow-hidden border border-hairline bg-[#07080e]',
          format.stageClass,
        )}
        style={{ aspectRatio: format.aspect }}
      >
        {children}
        <CornerTicks tone="strong" />
      </div>
    </div>
  )
}

function IdleStage({ format }) {
  return (
    <>
      <div className="absolute inset-0 stage-glow opacity-30" aria-hidden="true" />
      <div className="absolute inset-0" aria-hidden="true">
        {[
          { left: '5%', top: '42%' },
          { left: '30.5%', top: '31%' },
          { left: '50%', top: '60%' },
          { left: '69.5%', top: '32%' },
          { left: '95%', top: '58%' },
        ].map((card, index) => (
          <div
            key={card.left}
            className="absolute aspect-[179/454] h-[55%] border border-cloud/[0.08]"
            style={{
              left: card.left,
              top: card.top,
              transform: 'translate(-50%, -50%)',
              borderTopWidth: 0,
              borderBottomWidth: 0,
            }}
          >
            <span className="absolute left-[9%] top-[4%] h-px w-[20%] bg-cloud/15" />
            <span className="absolute inset-x-0 top-[15%] bottom-[15%] border-y border-cloud/[0.07]" />
            <span
              className={cx(
                'absolute bottom-[6%] left-[9%] h-[2px] w-[14%]',
                index === 2 ? 'bg-signal/70' : 'bg-cloud/10',
              )}
            />
          </div>
        ))}
      </div>

      <div className="relative flex h-full flex-col items-center justify-center gap-5 px-6 text-center">
        <span className="relative flex h-9 w-9 items-center justify-center">
          <span className="absolute -left-px -top-px h-2.5 w-2.5 border-l border-t border-cloud/30" />
          <span className="absolute -right-px -top-px h-2.5 w-2.5 border-r border-t border-cloud/30" />
          <span className="absolute -bottom-px -left-px h-2.5 w-2.5 border-b border-l border-cloud/30" />
          <span className="absolute -bottom-px -right-px h-2.5 w-2.5 border-b border-r border-cloud/30" />
          <span className="h-1 w-1 bg-signal" />
        </span>
        <div className="max-w-[190px] border border-hairline bg-obsidian/80 px-4 py-3 backdrop-blur-[2px]">
          <p className="mono-label text-steel/70">AWAITING FOOTAGE</p>
          <p className="mono-meta mt-2 text-steel/40">ADD CLIPS TO BUILD A COMPOSITION</p>
        </div>
      </div>

      <div className="mono-meta absolute inset-x-5 bottom-4 flex justify-between text-steel/30">
        <span>{format.ratioLabel}</span>
        <span>
          {format.width}×{format.height} · FIVE PORTRAIT PLATES
        </span>
      </div>
    </>
  )
}

function ErrorStage({ errors, onRetry }) {
  return (
    <div className="relative flex h-full flex-col items-center justify-center gap-5 px-8 text-center">
      <div className="absolute inset-0 stage-glow opacity-30" aria-hidden="true" />
      <p className="mono-label text-danger">COMPOSITION FAILED</p>
      <p className="max-w-[240px] text-[13px] leading-relaxed text-steel">
        {errors[0] || 'Something interrupted the render. Your clips are still loaded.'}
      </p>
      <Button variant="ghost" size="sm" onClick={onRetry}>
        Try again
      </Button>
      <div className="mono-meta absolute inset-x-5 bottom-4 flex justify-between text-steel/30">
        <span>LOCAL</span>
        <span>NO UPLOAD</span>
      </div>
    </div>
  )
}

export function Studio() {
  const [clips, setClips] = useState([])
  const [headline, setHeadline] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [typeStyle, setTypeStyle] = useState(DEFAULT_TYPE_STYLE)
  const [look, setLook] = useState(DEFAULT_LOOK)
  const [status, setStatus] = useState('idle')
  const [stageIndex, setStageIndex] = useState(0)
  const [log, setLog] = useState('')
  const [errors, setErrors] = useState([])
  const [manifest, setManifest] = useState(null)
  const [nonce, setNonce] = useState(0)
  const [reading, setReading] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [draftState, setDraftState] = useState('restoring')
  const [draftNote, setDraftNote] = useState('')
  const [liveModalOpen, setLiveModalOpen] = useState(false)
  const [liveMargin, setLiveMargin] = useState(1.7)
  const [liveCopies, setLiveCopies] = useState(1)
  const [previewPlayback, setPreviewPlayback] = useState({ time: 0, playing: false })
  const [outputOpen, setOutputOpen] = useState(false)
  const [outputError, setOutputError] = useState('')
  const [outputChannelName] = useState(
    () => `vyra-output-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  )
  const liveCapture = useLiveFaceCapture()
  const { stopCapture } = liveCapture
  const [audio, setAudio] = useState(null)
  const [audioReading, setAudioReading] = useState(false)
  const [audioMuted, setAudioMuted] = useState(false)
  const [audioError, setAudioError] = useState('')
  const audioBytes = audio?.file?.size ?? 0

  const clipsRef = useRef(clips)
  const audioRef = useRef(audio)
  const resetTimer = useRef(null)
  const noteTimer = useRef(null)
  const retimeTimer = useRef(null)
  const outputWindowRef = useRef(null)
  const outputChannelRef = useRef(null)
  const outputFramesRef = useRef([])
  const outputTrackingRef = useRef({ faces: [], videoSize: null })
  const outputStateRef = useRef(null)
  const outputPeerRef = useRef(null)
  const outputPeerSessionRef = useRef(null)
  const outputPeerAttemptRef = useRef(0)
  const outputPendingCandidatesRef = useRef([])
  const outputReadyRef = useRef(false)
  const outputClientIdRef = useRef(null)

  const handleOutputFrames = useCallback((frames, faces, videoSize) => {
    outputFramesRef.current = frames
    outputTrackingRef.current = { faces, videoSize }
    const popup = outputWindowRef.current
    if (popup && !popup.closed) {
      outputChannelRef.current?.postMessage({
        type: 'live-frames',
        frames,
        faces,
        videoSize,
      })
    }
  }, [])

  const handlePlaybackState = useCallback((nextState) => {
    setPreviewPlayback(nextState)
  }, [])

  useEffect(() => {
    clipsRef.current = clips
  }, [clips])

  useEffect(() => {
    audioRef.current = audio
  }, [audio])

  const stopOutputPeer = useCallback(() => {
    outputPeerAttemptRef.current += 1
    outputPeerRef.current?.close()
    outputPeerRef.current = null
    outputPeerSessionRef.current = null
    outputPendingCandidatesRef.current = []
  }, [])

  const connectOutputPeer = useCallback(async () => {
    if (outputPeerRef.current || !outputReadyRef.current) return
    const stream = liveCapture.videoRef.current?.srcObject
    const channel = outputChannelRef.current
    if (!stream || !channel) return

    if (!('RTCPeerConnection' in window)) {
      const message = 'This browser cannot send live video to the output window.'
      setOutputError(message)
      channel.postMessage({ type: 'rtc-error', message })
      return
    }

    const attempt = ++outputPeerAttemptRef.current
    const sessionId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    let peer
    try {
      peer = new RTCPeerConnection()
    } catch (cause) {
      const message =
        cause instanceof Error
          ? `Unable to create the live video connection: ${cause.message}`
          : 'Unable to create the live video connection.'
      setOutputError(message)
      channel.postMessage({ type: 'rtc-error', sessionId, message })
      return
    }

    outputPeerRef.current = peer
    outputPeerSessionRef.current = sessionId
    outputPendingCandidatesRef.current = []
    let offerPosted = false
    const pendingLocalCandidates = []
    const sendCandidate = (candidate) =>
      channel.postMessage({
        type: 'rtc-candidate',
        source: 'studio',
        sessionId,
        candidate,
      })

    peer.onicecandidate = ({ candidate }) => {
      if (!candidate || outputPeerSessionRef.current !== sessionId) return
      const serialized = candidate.toJSON()
      if (offerPosted) sendCandidate(serialized)
      else pendingLocalCandidates.push(serialized)
    }
    peer.onconnectionstatechange = () => {
      if (outputPeerSessionRef.current !== sessionId) return
      if (peer.connectionState === 'connected') {
        setOutputError('')
        channel.postMessage({ type: 'rtc-connected', sessionId })
      } else if (peer.connectionState === 'failed') {
        const message = 'The live video connection to the output window failed.'
        setOutputError(message)
        channel.postMessage({ type: 'rtc-error', sessionId, message })
      }
    }

    try {
      stream.getVideoTracks().forEach((track) => peer.addTrack(track, stream))
      const offer = await peer.createOffer()
      if (attempt !== outputPeerAttemptRef.current) return
      await peer.setLocalDescription(offer)
      if (attempt !== outputPeerAttemptRef.current) return
      channel.postMessage({
        type: 'rtc-offer',
        sessionId,
        description: {
          type: peer.localDescription.type,
          sdp: peer.localDescription.sdp,
        },
      })
      offerPosted = true
      pendingLocalCandidates.splice(0).forEach(sendCandidate)
    } catch (cause) {
      if (attempt !== outputPeerAttemptRef.current) return
      stopOutputPeer()
      const message =
        cause instanceof Error
          ? `Unable to connect live video to the output window: ${cause.message}`
          : 'Unable to connect live video to the output window.'
      setOutputError(message)
      channel.postMessage({ type: 'rtc-error', sessionId, message })
    }
  }, [liveCapture.videoRef, stopOutputPeer])

  useEffect(() => {
    if (!('BroadcastChannel' in window)) return undefined

    const channel = new BroadcastChannel(outputChannelName)
    outputChannelRef.current = channel
    channel.onmessage = async ({ data }) => {
      if (data?.type === 'request') {
        outputReadyRef.current = true
        if (data.clientId !== outputClientIdRef.current) {
          outputClientIdRef.current = data.clientId
          stopOutputPeer()
        }
        const payload = { ...outputStateRef.current, sentAt: Date.now() }
        outputStateRef.current = payload
        channel.postMessage({ type: 'state', payload })
        channel.postMessage({
          type: 'live-frames',
          frames: outputFramesRef.current,
          ...outputTrackingRef.current,
        })
        if (payload.mode === 'live' && !outputPeerRef.current) connectOutputPeer()
      } else if (
        data?.type === 'rtc-answer' &&
        data.sessionId === outputPeerSessionRef.current &&
        outputPeerRef.current
      ) {
        const peer = outputPeerRef.current
        try {
          await peer.setRemoteDescription(data.description)
          if (outputPeerRef.current !== peer) return
          const candidates = outputPendingCandidatesRef.current.splice(0)
          await Promise.all(candidates.map((candidate) => peer.addIceCandidate(candidate)))
        } catch (cause) {
          if (outputPeerRef.current !== peer) return
          const message =
            cause instanceof Error
              ? `Unable to establish live video: ${cause.message}`
              : 'Unable to establish live video.'
          setOutputError(message)
          channel.postMessage({ type: 'rtc-error', sessionId: data.sessionId, message })
        }
      } else if (
        data?.type === 'rtc-candidate' &&
        data.source === 'output' &&
        data.sessionId === outputPeerSessionRef.current &&
        outputPeerRef.current
      ) {
        const peer = outputPeerRef.current
        try {
          if (peer.remoteDescription) {
            await peer.addIceCandidate(data.candidate)
          } else {
            outputPendingCandidatesRef.current.push(data.candidate)
          }
        } catch (cause) {
          if (outputPeerRef.current !== peer) return
          const message =
            cause instanceof Error
              ? `Unable to add a live video route: ${cause.message}`
              : 'Unable to add a live video route.'
          setOutputError(message)
          channel.postMessage({ type: 'rtc-error', sessionId: data.sessionId, message })
        }
      } else if (data?.type === 'rtc-error') {
        setOutputError(data.message)
      }
    }

    return () => {
      channel.close()
      outputChannelRef.current = null
      outputReadyRef.current = false
      outputClientIdRef.current = null
      stopOutputPeer()
      const popup = outputWindowRef.current
      if (popup && !popup.closed) popup.close()
    }
  }, [connectOutputPeer, outputChannelName, stopOutputPeer])

  useEffect(() => {
    if (!outputOpen || liveCapture.phase !== 'active') {
      stopOutputPeer()
      return undefined
    }

    if (outputReadyRef.current) connectOutputPeer()
    return undefined
  }, [connectOutputPeer, liveCapture.phase, outputOpen, stopOutputPeer])

  useEffect(() => {
    if (!outputOpen) return undefined
    const interval = window.setInterval(() => {
      if (!outputWindowRef.current?.closed) return
      outputWindowRef.current = null
      outputReadyRef.current = false
      outputClientIdRef.current = null
      setOutputOpen(false)
    }, 500)
    return () => window.clearInterval(interval)
  }, [outputOpen])

  useEffect(() => {
    const payload = {
      mode: liveCapture.phase === 'active' ? 'live' : manifest ? 'composition' : 'idle',
      manifest,
      sources: clips.map((clip) => ({ id: clip.id, src: clip.src })),
      time: previewPlayback.time,
      playing: previewPlayback.playing,
      sentAt: Date.now(),
      headline,
      subtitle,
      typeStyle,
      look,
      margin: liveMargin,
      copies: liveCopies,
      format: manifest?.format ?? DEFAULT_FORMAT,
    }
    outputStateRef.current = payload
    outputChannelRef.current?.postMessage({
      type: 'state',
      payload,
    })
  }, [
    clips,
    headline,
    liveCapture.phase,
    liveCopies,
    liveMargin,
    look,
    manifest,
    outputChannelName,
    previewPlayback,
    subtitle,
    typeStyle,
  ])

  useEffect(() => {
    if (!liveModalOpen) return undefined

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        stopCapture()
        setLiveModalOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [liveModalOpen, stopCapture])

  useEffect(
    () => () => {
      clipsRef.current.forEach(releaseClip)
      if (resetTimer.current) clearTimeout(resetTimer.current)
      if (noteTimer.current) clearTimeout(noteTimer.current)
    },
    [],
  )

  // Restore the last local draft once, before any autosave is allowed.
  useEffect(() => {
    let cancelled = false
    loadDraft().then(({ clips: records, session, audio: audioRecord }) => {
      if (cancelled) return
      const { clips: restored, missing } = hydrateClips(records)
      const restoredTrack = hydrateAudio(audioRecord)
      const savedSettings = session?.audio ?? session?.manifest?.audio ?? null

      let track = null
      if (restoredTrack) {
        track = {
          ...restoredTrack,
          ...(savedSettings
            ? {
                trimStart: savedSettings.trimStart ?? AUDIO_DEFAULTS.trimStart,
                loop: savedSettings.loop ?? AUDIO_DEFAULTS.loop,
                volume: savedSettings.volume ?? AUDIO_DEFAULTS.volume,
                fadeIn: savedSettings.fadeIn ?? AUDIO_DEFAULTS.fadeIn,
                fadeOut: savedSettings.fadeOut ?? AUDIO_DEFAULTS.fadeOut,
                beat: savedSettings.beat ?? restoredTrack.beat ?? null,
              }
            : {}),
        }
        setAudio(track)
      }

      if (restored.length) {
        setClips(restored)
        setDraftNote(
          `DRAFT RESTORED · ${String(restored.length).padStart(2, '0')} CLIP${
            restored.length === 1 ? '' : 'S'
          }`,
        )
        if (noteTimer.current) clearTimeout(noteTimer.current)
        noteTimer.current = setTimeout(() => setDraftNote(''), 7000)
      }
      if (session) {
        setHeadline(session.headline ?? '')
        setSubtitle(session.subtitle ?? '')
        setTypeStyle(resolveTypeStyle(session.typeStyle))
        setLook(resolveLook(session.look))
        setNonce(session.nonce ?? 0)
        if (
          session.status === 'ready' &&
          session.manifest?.frames?.length &&
          restored.length > 0 &&
          missing.length === 0
        ) {
          setManifest({
            ...session.manifest,
            typeStyle: resolveTypeStyle(
              session.typeStyle ?? session.manifest.typeStyle,
            ),
            look: resolveLook(session.look ?? session.manifest.look),
            audio: track ? describeAudio(track) : null,
          })
          setStatus('ready')
        }
      }
      const notes = []
      if (missing.length) {
        notes.push(
          `${missing.length} clip${missing.length === 1 ? '' : 's'} could not be restored (${missing.join(
            ', ',
          )}). Add ${missing.length === 1 ? 'it' : 'them'} again.`,
        )
      }
      if (savedSettings && !track) {
        notes.push('The music track could not be restored. Add it again.')
      }
      if (notes.length) setErrors(notes)
      setDraftState('ready')
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Autosave the track and the session alongside the clips. The music blob is
  // reserved inside the draft budget so clips never push it out.
  useEffect(() => {
    if (draftState !== 'ready') return undefined
    const timer = setTimeout(() => saveDraftAudio(audio), 600)
    return () => clearTimeout(timer)
  }, [audio, draftState])

  useEffect(() => {
    if (draftState !== 'ready') return undefined
    const timer = setTimeout(() => saveDraftClips(clips, audioBytes), 600)
    return () => clearTimeout(timer)
  }, [clips, audioBytes, draftState])

  useEffect(() => {
    if (draftState !== 'ready' || status === 'working') return undefined
    const timer = setTimeout(() => {
      saveDraftSession({
        headline,
        subtitle,
        typeStyle,
        look,
        nonce,
        manifest,
        audio: describeAudio(audio),
        status,
        savedAt: Date.now(),
      })
    }, 600)
    return () => clearTimeout(timer)
  }, [headline, subtitle, typeStyle, look, nonce, manifest, audio, status, draftState])

  // Warn before losing a loaded session.
  useEffect(() => {
    if (!clips.length) return undefined
    const handler = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [clips.length])

  useEffect(
    () => () => {
      if (retimeTimer.current) clearTimeout(retimeTimer.current)
    },
    [],
  )

  const format = resolveFormat(DEFAULT_FORMAT)
  const activeTypeStyle =
    TYPE_STYLES.find((style) => style.id === typeStyle) ?? TYPE_STYLES[0]
  const activeLook = LOOKS.find((item) => item.id === look) ?? LOOKS[0]
  const working = status === 'working'
  const ready = status === 'ready'
  const canCreate = clips.length > 0 && headline.trim().length > 0 && !working
  const outputFramesHandler =
    outputOpen && outputWindowRef.current && !outputWindowRef.current.closed
      ? handleOutputFrames
      : undefined
  const closeLiveModal = () => {
    stopCapture()
    setLiveModalOpen(false)
  }

  const handleOpenOutput = () => {
    if (!('BroadcastChannel' in window)) {
      setOutputError('Live output windows are not supported in this browser.')
      return
    }

    const current = outputWindowRef.current
    if (current && !current.closed) {
      current.focus()
      return
    }
    if (current?.closed) {
      outputReadyRef.current = false
      outputClientIdRef.current = null
      stopOutputPeer()
    }

    const url = new URL(window.location.href)
    url.searchParams.set('output', '1')
    url.searchParams.set('channel', outputChannelName)
    const popup = window.open(
      url.toString(),
      `vyra-output-${outputChannelName}`,
      'popup,width=1280,height=800',
    )

    if (!popup) {
      setOutputError('The output window was blocked. Allow pop-ups for this site and try again.')
      return
    }

    outputWindowRef.current = popup
    setOutputOpen(true)
    setOutputError('')
    const payload = { ...outputStateRef.current, sentAt: Date.now() }
    outputStateRef.current = payload
    outputChannelRef.current?.postMessage({
      type: 'state',
      payload,
    })
    outputChannelRef.current?.postMessage({
      type: 'live-frames',
      frames: outputFramesRef.current,
      ...outputTrackingRef.current,
    })
  }

  const handleFiles = async (files) => {
    if (working || reading) return
    const room = LIMITS.maxClips - clips.length
    if (room <= 0) {
      setErrors([`Limit of ${LIMITS.maxClips} clips reached. Remove one to add another.`])
      return
    }

    setReading(true)
    setErrors([])
    setManifest(null)
    if (status === 'ready') setStatus('idle')

    const nextErrors = []
    if (files.length > room) {
      nextErrors.push(`Only ${room} more clip${room === 1 ? '' : 's'} can be added.`)
    }

    const results = await Promise.all(
      files.slice(0, room).map(async (file) => {
        const invalid = validateFile(file, 0)
        if (invalid) return { error: `${file.name} — ${invalid}` }
        try {
          return { clip: await probeClip(file) }
        } catch (cause) {
          return {
            error: `${file.name} — ${cause instanceof Error ? cause.message : 'Could not be read.'}`,
          }
        }
      }),
    )

    const added = results.filter((result) => result.clip).map((result) => result.clip)
    results.forEach((result) => {
      if (result.error) nextErrors.push(result.error)
    })

    if (added.length) setClips((previous) => [...previous, ...added])
    setErrors(nextErrors)
    setReading(false)
  }

  const handleRemove = (id) => {
    if (working) return
    const clip = clips.find((item) => item.id === id)
    if (clip) releaseClip(clip)
    setClips((previous) => previous.filter((item) => item.id !== id))
    setManifest(null)
    setStatus('idle')
  }

  /*
   * A bed can change the clock: a detected pulse moves the entrances onto
   * consecutive beats and changes the take's length. Rebuild the arrangement
   * with the same seed (so the stage never remounts), keeping the current
   * composition when it cannot be rebuilt. Volume and fades do not move a
   * frame, so they only travel in the descriptor.
   */
  const recomposeForAudio = (nextAudio) => {
    if (!manifest) return
    try {
      setManifest(
        buildComposition({
          clips,
          headline,
          subtitle,
          nonce,
          typeStyle,
          look,
          audio: describeAudio(nextAudio),
        }),
      )
    } catch {
      // Keep the current composition if the brief cannot be rebuilt.
    }
  }

  // Trimming and looping are dragged; rebuild after the knob settles rather
  // than re-planning the whole wall on every pointer move. Read the latest
  // settings when the timer fires, so an overlapping level change is kept.
  const retimeForAudio = () => {
    if (retimeTimer.current) clearTimeout(retimeTimer.current)
    retimeTimer.current = setTimeout(() => {
      retimeTimer.current = null
      recomposeForAudio(audioRef.current)
    }, 160)
  }

  const cancelRetime = () => {
    if (!retimeTimer.current) return
    clearTimeout(retimeTimer.current)
    retimeTimer.current = null
  }

  const handleAudioFile = async (file) => {
    if (!file || working || audioReading) return
    const invalid = validateAudioFile(file)
    if (invalid) {
      setAudioError(`${file.name} — ${invalid}`)
      return
    }
    setAudioError('')
    setAudioReading(true)
    try {
      const track = await analyzeAudioFile(file)
      const next = { ...track, ...AUDIO_DEFAULTS }
      setAudio(next)
      setAudioMuted(false)
      cancelRetime()
      recomposeForAudio(next)
    } catch (cause) {
      setAudioError(
        cause instanceof Error ? cause.message : 'This track could not be read.',
      )
    } finally {
      setAudioReading(false)
    }
  }

  const handleAudioChange = (patch) => {
    if (!audio || working) return
    const next = { ...audio, ...patch }
    setAudio(next)
    const timingChanged =
      (patch.trimStart !== undefined && patch.trimStart !== audio.trimStart) ||
      (patch.loop !== undefined && patch.loop !== audio.loop)
    if (timingChanged && manifest) {
      retimeForAudio()
      return
    }
    setManifest((previous) =>
      previous ? { ...previous, audio: describeAudio(next) } : previous,
    )
  }

  const handleAudioRemove = () => {
    if (working) return
    cancelRetime()
    setAudio(null)
    setAudioMuted(false)
    setAudioError('')
    recomposeForAudio(null)
  }

  const handleCreate = async () => {
    if (!canCreate) return
    cancelRetime()
    setErrors([])
    setDraftNote('')
    setStatus('working')
    setManifest(null)
    setStageIndex(0)
    setLog(`SAMPLING ${String(clips.length).padStart(2, '0')} CLIPS…`)

    try {
      await wait(60)
      const analysed = await Promise.all(
        clips.map(async (clip) => ({ ...clip, ...(await analyzeClip(clip)) })),
      )
      setClips(analysed)
      const scored = analysed.filter((clip) => clip.analysed).length
      setStageIndex(1)
      setLog(`${String(scored).padStart(2, '0')}/${String(analysed.length).padStart(2, '0')} CLIPS SCORED`)
      await wait(420)

      const composition = buildComposition({
        clips: analysed,
        headline,
        subtitle,
        nonce,
        typeStyle,
        look,
        audio: describeAudio(audio),
      })
      setStageIndex(2)
      setLog(
        `${String(composition.frameCount).padStart(2, '0')} FRAMES · ${String(
          composition.swaps,
        ).padStart(2, '0')} SWAPS · ${resolveFormat(DEFAULT_FORMAT).ratioLabel}`,
      )
      await wait(480)

      setStageIndex(3)
      setLog(`LOADING TEXTURES · ${composition.formatLabel}`)
      setManifest(composition)
    } catch (cause) {
      setStatus('error')
      setErrors([cause instanceof Error ? cause.message : 'The composition could not be built.'])
    }
  }

  const handleReshuffle = () => {
    if (!manifest || working) return
    cancelRetime()
    const next = nonce + 1
    setNonce(next)
    setManifest(
      buildComposition({
        clips,
        headline,
        subtitle,
        nonce: next,
        typeStyle,
        look,
        audio: describeAudio(audio),
      }),
    )
  }

  const handleTypeStyleChange = (nextId) => {
    if (working) return
    const next = resolveTypeStyle(nextId)
    if (next === typeStyle) return
    setTypeStyle(next)
    if (manifest && clips.length) {
      setManifest(
        buildComposition({
          clips,
          headline,
          subtitle,
          nonce,
          typeStyle: next,
          look,
          audio: describeAudio(audio),
        }),
      )
    }
  }

  const handleLookChange = (nextId) => {
    if (working) return
    const next = resolveLook(nextId)
    if (next === look) return
    setLook(next)
    if (manifest && clips.length) {
      setManifest(
        buildComposition({
          clips,
          headline,
          subtitle,
          nonce,
          typeStyle,
          look: next,
          audio: describeAudio(audio),
        }),
      )
    }
  }

  const handlePrepared = () => {
    setStatus('ready')
    setLog('')
  }

  const handleEdit = () => {
    setManifest(null)
    setStatus('idle')
    setStageIndex(0)
    setLog('')
  }

  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true)
      if (resetTimer.current) clearTimeout(resetTimer.current)
      resetTimer.current = setTimeout(() => setConfirmReset(false), 3000)
      return
    }
    if (resetTimer.current) clearTimeout(resetTimer.current)
    cancelRetime()
    setConfirmReset(false)
    clipsRef.current.forEach(releaseClip)
    clearDraft()
    setClips([])
    setHeadline('')
    setSubtitle('')
    setTypeStyle(DEFAULT_TYPE_STYLE)
    setLook(DEFAULT_LOOK)
    setManifest(null)
    setErrors([])
    setStatus('idle')
    setStageIndex(0)
    setLog('')
    setNonce(0)
    setDraftNote('')
    setAudio(null)
    setAudioMuted(false)
    setAudioError('')
  }

  return (
    <div className="relative min-h-[100dvh] bg-obsidian">
      <StudioHeader status={status} />

      <main className="mx-auto max-w-[1440px] px-5 pb-16 pt-7 lg:px-10 lg:pt-9">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[22px] font-medium tracking-[-0.02em] text-cloud">
              Create a cinematic composition
            </h1>
            <p className="mono-meta mt-2 text-steel/50">
              UPLOAD · WORDS · ONE AUTOMATED PASS
            </p>
            {draftNote && (
              <p className="mono-meta mt-2 text-signal/80">{draftNote}</p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant={liveCapture.phase === 'active' ? 'primary' : 'ghost'}
              size="sm"
              onClick={() => {
                if (liveCapture.phase === 'active') stopCapture()
                else setLiveModalOpen(true)
              }}
              disabled={['selecting', 'loading'].includes(liveCapture.phase)}
              aria-label={liveCapture.phase === 'active' ? 'Stop live mode' : 'Start live mode'}
            >
              {liveCapture.phase === 'active' ? (
                <Square className="h-3.5 w-3.5" strokeWidth={1.5} />
              ) : (
                <MonitorPlay className="h-3.5 w-3.5" strokeWidth={1.5} />
              )}
              {liveCapture.phase === 'active' ? 'Stop live mode' : 'Live mode'}
            </Button>
            <Button variant="ghost" size="sm" onClick={handleOpenOutput}>
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
              Output window
            </Button>
            <span className="mono-meta hidden shrink-0 text-steel/40 md:block">
              {ready ? 'COMPOSITION READY' : working ? 'PROCESSING' : 'NEW SESSION'}
            </span>
          </div>
        </div>
        {outputError && (
          <p className="mono-meta mb-5 text-right text-danger" role="alert">
            {outputError}
          </p>
        )}

        <div className="grid gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-5 xl:col-span-4">
            <div className="lg:sticky lg:top-[84px]">
              {ready && manifest ? (
                <>
                  <div className="border border-hairline">
                    <div className="flex items-center justify-between border-b border-hairline px-4 py-2.5">
                      <span className="mono-label text-steel/70">BRIEF</span>
                      <span className="mono-meta text-steel/40">
                        {format.ratioLabel} · {String(manifest.frameCount).padStart(2, '0')}{' '}
                        FRAMES · {formatDuration(manifest.duration)}
                      </span>
                    </div>
                    <div className="px-4 py-5">
                      <p className="font-display text-[21px] leading-[1.1] tracking-[-0.02em] text-cloud">
                        {headline}
                      </p>
                      {subtitle && (
                        <p className="mono-meta mt-3 leading-relaxed text-steel">
                          {subtitle.toUpperCase()}
                        </p>
                      )}
                      <p className="mono-meta mt-5 text-steel/45">
                        {clips.length} CLIPS · {String(manifest.swaps).padStart(2, '0')} SWAPS
                      </p>
                    </div>
                    <div className="flex border-t border-hairline">
                      <button
                        type="button"
                        onClick={handleEdit}
                        className="mono-label flex-1 px-4 py-3 text-left text-steel transition-colors hover:text-cloud"
                      >
                        EDIT BRIEF
                      </button>
                      <button
                        type="button"
                        onClick={handleReset}
                        className="mono-label border-l border-hairline px-4 py-3 text-steel transition-colors hover:text-cloud"
                      >
                        {confirmReset ? 'CONFIRM?' : 'START OVER'}
                      </button>
                    </div>
                  </div>

                  <div className="mt-9">
                    <div className="flex items-baseline justify-between border-b border-hairline pb-3">
                      <span className="mono-label text-steel">TYPE</span>
                      <span className="mono-meta text-steel/40">RESTYLES</span>
                    </div>
                    <div className="mt-4">
                      <TypeStylePicker
                        value={typeStyle}
                        onChange={handleTypeStyleChange}
                        disabled={working}
                        compact
                      />
                    </div>
                  </div>

                  <div className="mt-9">
                    <div className="flex items-baseline justify-between border-b border-hairline pb-3">
                      <span className="mono-label text-steel">LOOK</span>
                      <span className="mono-meta text-steel/40">FILTERS</span>
                    </div>
                    <div className="mt-4">
                      <LookPicker
                        value={look}
                        onChange={handleLookChange}
                        disabled={working}
                        compact
                      />
                    </div>
                  </div>

                  <SoundSection
                    label="SOUND"
                    audio={audio}
                    takeDuration={manifest.duration}
                    muted={audioMuted}
                    onAdd={handleAudioFile}
                    onChange={handleAudioChange}
                    onRemove={handleAudioRemove}
                    onToggleMute={() => setAudioMuted((value) => !value)}
                    disabled={working}
                    reading={audioReading}
                    error={audioError}
                  />

                  <div className="mt-9">
                    <div className="flex items-baseline justify-between border-b border-hairline pb-3">
                      <span className="mono-label text-steel">TECHNICAL</span>
                      <span className="mono-meta text-steel/40">AUTO</span>
                    </div>
                    <dl className="mt-1">
                      {[
                        ['FORMAT', `${manifest.formatLabel} / ${manifest.width}×${manifest.height}`],
                        ['TYPE', activeTypeStyle.label],
                        ['LOOK', activeLook.label],
                        [
                          'SOUND',
                          audio
                            ? audio.beat
                              ? `${Math.round(audio.beat.bpm)} BPM BED`
                              : `${formatDuration(audio.duration)} BED`
                            : 'SILENT',
                        ],
                        ['STAGE', 'FRAMES ON BLACK'],
                        ['MOTION', 'CLIP-LED DRIFT'],
                        ['FRAMES', String(manifest.frameCount).padStart(2, '0')],
                        [
                          'SWAPS',
                          `${String(manifest.swaps ?? 0).padStart(2, '0')} ${
                            manifest.swaps === 1 ? 'HANDOVER' : 'HANDOVERS'
                          }`,
                        ],
                        ['OUTPUT', `${manifest.fps} FPS / ${formatDuration(manifest.duration)}`],
                      ].map(([label, value]) => (
                        <div
                          key={label}
                          className="flex items-baseline justify-between gap-4 border-b border-white/[0.06] py-2.5"
                        >
                          <dt className="mono-meta shrink-0 text-steel/50">{label}</dt>
                          <dd className="mono-meta truncate uppercase tracking-[0.14em] text-cloud/80">
                            {value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <p className="mono-meta mt-4 text-steel/35">
                      {audio
                        ? 'MUSIC MUXED AT EXPORT · RENDERED LOCALLY'
                        : 'SILENT MASTER · RENDERED AND EXPORTED LOCALLY'}
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-baseline justify-between border-b border-hairline pb-3">
                    <h2 className="mono-label text-steel">01 — FOOTAGE</h2>
                    <span className="mono-meta text-steel/50">
                      {String(clips.length).padStart(2, '0')}/{LIMITS.maxClips}
                    </span>
                  </div>

                  <div className="mt-4">
                    <UploadZone
                      onFiles={handleFiles}
                      disabled={working || reading}
                      reading={reading}
                      count={clips.length}
                    />
                    <ClipStrip clips={clips} onRemove={handleRemove} disabled={working} />
                  </div>

                  <div className="mt-9 flex items-baseline justify-between border-b border-hairline pb-3">
                    <h2 className="mono-label text-steel">02 — WORDS</h2>
                    <span className="mono-meta text-steel/40">TWO LINES</span>
                  </div>

                  <div className="mt-5 space-y-7">
                    <Field
                      label="HEADLINE / TOP"
                      value={headline}
                      onChange={setHeadline}
                      maxLength={LIMITS.headlineMax}
                      placeholder="Your headline"
                      font="display"
                      disabled={working}
                      hint="Set tight above the film, in the top band of every card."
                    />
                    <Field
                      label="SUPPORTING / BOTTOM"
                      value={subtitle}
                      onChange={setSubtitle}
                      maxLength={LIMITS.subtitleMax}
                      placeholder="Supporting text along the lower edge"
                      disabled={working}
                      hint="Set tight below the film, in the bottom band of every card."
                    />
                  </div>

                  <div className="mt-9 flex items-baseline justify-between border-b border-hairline pb-3">
                    <h2 className="mono-label text-steel">03 — TYPE</h2>
                    <span className="mono-meta text-steel/40">HEADLINE VOICE</span>
                  </div>

                  <div className="mt-4">
                    <TypeStylePicker
                      value={typeStyle}
                      onChange={handleTypeStyleChange}
                      disabled={working}
                    />
                    <p className="mono-meta mt-2.5 text-[9px] text-steel/40">
                      {activeTypeStyle.note.toUpperCase()} · LINES ARRIVE IN SEQUENCE
                    </p>
                  </div>

                  <div className="mt-9 flex items-baseline justify-between border-b border-hairline pb-3">
                    <h2 className="mono-label text-steel">04 — LOOK</h2>
                    <span className="mono-meta text-steel/40">FILM FILTER</span>
                  </div>

                  <div className="mt-4">
                    <LookPicker
                      value={look}
                      onChange={handleLookChange}
                      disabled={working}
                    />
                    <p className="mono-meta mt-2.5 text-[9px] text-steel/40">
                      {activeLook.note.toUpperCase()} · NATURAL SHOWS THE CLIP AS SHOT
                    </p>
                  </div>

                  <SoundSection
                    label="05 — SOUND"
                    audio={audio}
                    takeDuration={manifest?.duration ?? 0}
                    muted={audioMuted}
                    onAdd={handleAudioFile}
                    onChange={handleAudioChange}
                    onRemove={handleAudioRemove}
                    onToggleMute={() => setAudioMuted((value) => !value)}
                    disabled={working}
                    reading={audioReading}
                    error={audioError}
                  />

                  {errors.length > 0 && (
                    <div role="alert" className="mt-5 space-y-1.5 border-l border-danger/60 pl-3">
                      {errors.map((message) => (
                        <p key={message} className="mono-meta text-danger">
                          {message}
                        </p>
                      ))}
                    </div>
                  )}

                  <Button
                    size="lg"
                    className="mt-7 w-full"
                    onClick={handleCreate}
                    disabled={!canCreate}
                  >
                    {working ? (
                      <>
                        <span className="anim-pulse h-1.5 w-1.5 bg-obsidian" />
                        Composing
                      </>
                    ) : (
                      <>
                        Create my masterpiece
                        <ArrowRight
                          className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
                          strokeWidth={1.5}
                        />
                      </>
                    )}
                  </Button>

                  <div className="mt-3 flex items-center justify-between">
                    <span className="mono-meta text-[9px] text-steel/40">
                      NOTHING IS UPLOADED
                    </span>
                    {clips.length > 0 && (
                      <button
                        type="button"
                        onClick={handleReset}
                        disabled={working}
                        className="mono-label flex items-center gap-1.5 text-steel/60 transition-colors hover:text-cloud disabled:opacity-40"
                      >
                        <RotateCcw className="h-3 w-3" strokeWidth={1.5} />
                        {confirmReset ? 'CONFIRM?' : 'START OVER'}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 xl:col-span-8">
            {manifest ? (
              <PreviewStage
                key={manifest.id}
                manifest={manifest}
                clips={clips}
                audio={audio}
                muted={audioMuted}
                onReshuffle={handleReshuffle}
                onPrepared={handlePrepared}
                liveCapture={liveCapture}
                liveMargin={liveMargin}
                liveFilter={look}
                liveCopies={liveCopies}
                headline={headline}
                subtitle={subtitle}
                typeStyle={typeStyle}
                onOutputFrames={outputFramesHandler}
                onPlaybackState={handlePlaybackState}
              />
            ) : status === 'working' ? (
              <div className={cx('mx-auto w-full', format.wrapperClass, 'lg:max-w-none')}>
                <div className="mb-3 flex items-center justify-between">
                  <span className="mono-label text-steel/70">PREVIEW</span>
                  <span className="mono-meta text-steel/50">
                    BUILDING · {format.ratioLabel}
                  </span>
                </div>
                <StageFrame format={format}>
                  <ProgressPanel
                    stageIndex={stageIndex}
                    log={log}
                    formatLabel={format.ratioLabel}
                  />
                  <LiveFaceStage
                    active={liveCapture.phase === 'active'}
                    videoRef={liveCapture.videoRef}
                    faces={liveCapture.faces}
                    margin={liveMargin}
                    filter={look}
                    copies={liveCopies}
                    headline={headline}
                    subtitle={subtitle}
                    typeStyle={typeStyle}
                    onOutputFrames={outputFramesHandler}
                  />
                </StageFrame>
              </div>
            ) : status === 'error' ? (
              <StageFrame format={format}>
                <ErrorStage errors={errors} onRetry={handleCreate} />
                <LiveFaceStage
                  active={liveCapture.phase === 'active'}
                  videoRef={liveCapture.videoRef}
                  faces={liveCapture.faces}
                  margin={liveMargin}
                  filter={look}
                  copies={liveCopies}
                  headline={headline}
                  subtitle={subtitle}
                  typeStyle={typeStyle}
                  onOutputFrames={outputFramesHandler}
                />
              </StageFrame>
            ) : (
              <div className={cx('mx-auto w-full', format.wrapperClass, 'lg:max-w-none')}>
                <div className="mb-3 flex items-center justify-between">
                  <span className="mono-label text-steel/70">PREVIEW</span>
                  <span className="mono-meta text-steel/50">IDLE · {format.ratioLabel}</span>
                </div>
                <StageFrame format={format}>
                  <IdleStage format={format} />
                  <LiveFaceStage
                    active={liveCapture.phase === 'active'}
                    videoRef={liveCapture.videoRef}
                    faces={liveCapture.faces}
                    margin={liveMargin}
                    filter={look}
                    copies={liveCopies}
                    headline={headline}
                    subtitle={subtitle}
                    typeStyle={typeStyle}
                    onOutputFrames={outputFramesHandler}
                  />
                </StageFrame>
                <p className="mono-meta mt-3 text-center text-steel/40">
                  THE COMPOSITION APPEARS HERE AFTER CREATE
                </p>
              </div>
            )}
            {liveCapture.phase === 'active' && (
              <LiveModeControls
                margin={liveMargin}
                onMarginChange={setLiveMargin}
                copies={liveCopies}
                onCopiesChange={setLiveCopies}
                filter={look}
                onFilterChange={handleLookChange}
              />
            )}
            {liveCapture.phase === 'error' && !liveModalOpen && (
              <p className="mono-meta mt-3 text-danger" role="alert">
                {liveCapture.error}
              </p>
            )}
          </div>
        </div>
      </main>

      <video ref={liveCapture.videoRef} autoPlay muted playsInline className="hidden" />

      {liveModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-obsidian/80 p-5 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="live-mode-title"
            className="w-full max-w-md border border-hairline bg-obsidian p-6 shadow-2xl sm:p-8"
          >
            <div className="flex items-start justify-between gap-5">
              <div>
                <p className="mono-label text-signal-soft">LIVE MODE</p>
                <h2 id="live-mode-title" className="mt-3 font-display text-2xl text-cloud">
                  Choose a capture window
                </h2>
              </div>
              <button
                type="button"
                onClick={closeLiveModal}
                className="flex h-8 w-8 shrink-0 items-center justify-center border border-hairline text-steel transition-colors hover:border-hairline-strong hover:text-cloud"
                aria-label="Close live mode dialog"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>
            <p className="mt-4 text-sm leading-6 text-steel">
              Choose a window in your browser&apos;s sharing picker. Faces are detected in your
              browser and placed in the preview frames.
            </p>

            {liveCapture.phase === 'loading' && (
              <p className="mono-meta mt-5 text-steel" role="status">
                LOADING FACE DETECTOR…
              </p>
            )}
            {liveCapture.error && (
              <p className="mono-meta mt-5 text-danger" role="alert">
                {liveCapture.error}
              </p>
            )}

            <div className="mt-7 flex flex-wrap gap-2">
              <Button
                size="md"
                onClick={async () => {
                  const started = await liveCapture.startCapture()
                  if (started) setLiveModalOpen(false)
                }}
                disabled={['selecting', 'loading'].includes(liveCapture.phase)}
              >
                <MonitorPlay className="h-4 w-4" strokeWidth={1.5} />
                {liveCapture.phase === 'selecting' ? 'Choose a window…' : 'Choose window'}
              </Button>
              <Button variant="ghost" size="md" onClick={closeLiveModal}>
                Cancel
              </Button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
