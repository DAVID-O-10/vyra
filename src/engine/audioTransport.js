import { audioGainAt, bedOffset, normalizeAudioSettings } from '../lib/audio'
import { decodeAudioFile } from './audio'

/*
 * The preview's audio transport. It owns one AudioContext, one gain stage and
 * one buffer source, and follows the picture clock: play, pause, scrub and
 * relaunch all restart the source at the take's current position. With no
 * track attached it does nothing at all.
 */
export class AudioTransport {
  constructor({ onError } = {}) {
    this.context = null
    this.gain = null
    this.buffer = null
    this.trackId = null
    this.descriptor = null
    this.duration = 0
    this.takeTime = 0
    this.muted = false
    this.playing = false
    this.source = null
    this.loadToken = 0
    this.loading = false
    this.onError = onError ?? null
  }

  ensureContext() {
    if (this.context) return this.context
    const Ctor =
      typeof window === 'undefined'
        ? null
        : window.AudioContext || window.webkitAudioContext
    if (!Ctor) throw new Error('This browser cannot play audio.')
    this.context = new Ctor()
    this.gain = this.context.createGain()
    this.gain.gain.value = 0
    this.gain.connect(this.context.destination)
    return this.context
  }

  async loadTrack(track) {
    const id = track?.id ?? null
    if (!id) {
      this.loadToken += 1
      this.loading = false
      this.trackId = null
      this.buffer = null
      this.stopSource()
      this.applyGain(this.takeTime)
      return
    }

    if (id === this.trackId && (this.buffer || this.loading)) return

    const token = this.loadToken + 1
    this.loadToken = token
    this.trackId = id
    this.buffer = null
    this.loading = false
    this.stopSource()

    if (track.buffer) {
      this.buffer = track.buffer
      if (this.playing) this.start()
      else this.applyGain(this.takeTime)
      return
    }
    if (!track.file) return

    this.loading = true
    try {
      const buffer = await decodeAudioFile(track.file)
      if (token !== this.loadToken) return
      this.loading = false
      this.buffer = buffer
      if (this.playing) this.start()
      else this.applyGain(this.takeTime)
    } catch (error) {
      if (token !== this.loadToken) return
      this.loading = false
      this.buffer = null
      this.onError?.(error)
    }
  }

  setSettings(descriptor, duration) {
    const previous = this.descriptor
    const previousDuration = this.duration
    this.descriptor = descriptor
    this.duration = duration

    if (!descriptor) {
      this.stopSource()
      this.applyGain(this.takeTime)
      return
    }

    if (this.playing && this.buffer) {
      const restart =
        !previous ||
        previous.trimStart !== descriptor.trimStart ||
        previous.loop !== descriptor.loop ||
        previousDuration !== duration
      if (restart) this.start()
      else this.applyGain(this.takeTime)
      return
    }
    this.applyGain(this.takeTime)
  }

  setMuted(muted) {
    this.muted = Boolean(muted)
    this.applyGain(this.takeTime)
  }

  playAt(takeTime) {
    this.takeTime = Math.max(0, takeTime)
    this.playing = true
    if (!this.buffer || !this.descriptor) {
      this.applyGain(this.takeTime)
      return
    }
    try {
      const context = this.ensureContext()
      if (context.state === 'suspended') context.resume().catch(() => {})
    } catch (error) {
      this.onError?.(error)
      return
    }
    this.start()
  }

  seek(takeTime) {
    this.takeTime = Math.max(0, takeTime)
    if (this.playing) this.start()
    else this.applyGain(this.takeTime)
  }

  tick(takeTime) {
    this.takeTime = takeTime
    this.applyGain(takeTime)
  }

  pause() {
    this.playing = false
    this.stopSource()
  }

  start() {
    const descriptor = this.descriptor
    const buffer = this.buffer
    if (!descriptor || !buffer) return

    let context
    try {
      context = this.ensureContext()
    } catch (error) {
      this.onError?.(error)
      return
    }

    this.stopSource()
    const offset = bedOffset(this.takeTime, descriptor, buffer.duration)
    if (offset == null) {
      this.applyGain(this.takeTime)
      return
    }

    const settings = normalizeAudioSettings(descriptor, buffer.duration, this.duration)
    const source = context.createBufferSource()
    source.buffer = buffer
    if (settings.loop) {
      source.loop = true
      source.loopStart = settings.trimStart
      source.loopEnd = buffer.duration
    }
    source.connect(this.gain)
    source.onended = () => {
      if (this.source === source) this.source = null
    }
    try {
      source.start(0, Math.min(offset, Math.max(0, buffer.duration - 0.01)))
    } catch {
      source.disconnect()
      return
    }
    this.source = source
    this.applyGain(this.takeTime)
  }

  applyGain(takeTime) {
    if (!this.gain) return
    this.gain.gain.value =
      this.muted || !this.descriptor
        ? 0
        : audioGainAt(takeTime, this.descriptor, this.duration)
  }

  stopSource() {
    const source = this.source
    this.source = null
    if (!source) return
    try {
      source.stop()
    } catch {
      // A source that has already ended cannot be stopped again.
    }
    try {
      source.disconnect()
    } catch {
      // Ignore a disconnected source.
    }
  }

  destroy() {
    this.playing = false
    this.stopSource()
    this.buffer = null
    this.descriptor = null
    if (this.context) {
      this.context.close?.().catch?.(() => {})
      this.context = null
      this.gain = null
    }
  }
}
