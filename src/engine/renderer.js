import * as THREE from 'three'
import { clamp } from '../lib/format'
import { resolveFormat } from '../lib/formats'
import { DEFAULT_LOOK, LOOK_DEFS, resolveLook } from './looks'
import { VIDEO_ASPECT, frameBoxAt, visibleBoxes } from './frames'
import { drawTypography, ensureFonts } from './typography'

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const FRAGMENT = /* glsl */ `
  precision highp float;

  uniform sampler2D uMap;
  uniform vec2 uCover;
  uniform vec3 uShadow;
  uniform vec3 uHigh;
  uniform float uOpacity;
  uniform float uContrast;
  uniform float uLift;
  uniform float uGamma;
  uniform float uZoom;
  uniform float uMode;
  uniform float uVignette;

  varying vec2 vUv;

  void main() {
    vec2 uv = (vUv - 0.5) * (uCover / uZoom) + 0.5;
    vec3 color = texture2D(uMap, clamp(uv, 0.001, 0.999)).rgb;

    // Natural is the default: the clip keeps its own colour. The two filters
    // are opt-in grades, never the house look.
    vec3 graded = color;
    if (uMode > 1.5) {
      float luma = dot(color, vec3(0.299, 0.587, 0.114));
      luma = clamp((luma - 0.5) * uContrast + 0.5 + uLift, 0.0, 1.0);
      graded = mix(uShadow, uHigh, pow(luma, uGamma));
    } else if (uMode > 0.5) {
      float luma = dot(color, vec3(0.299, 0.587, 0.114));
      luma = clamp((luma - 0.5) * uContrast + 0.5 + uLift, 0.0, 1.0);
      graded = vec3(mix(0.02, 0.99, luma));
    } else {
      graded = clamp((color - 0.5) * uContrast + 0.5, 0.0, 1.0);
    }

    float vignette = 1.0 - smoothstep(0.36, 0.82, distance(vUv, vec2(0.5)));
    graded *= mix(1.0 - uVignette, 1.0, vignette);

    // Hairline frame around the film, one pixel wide at any scale.
    float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    float width = max(fwidth(vUv.x), fwidth(vUv.y));
    float frame = 1.0 - smoothstep(0.0, width * 1.6, edge);
    graded = mix(graded, vec3(0.957, 0.961, 0.98), frame * 0.16);

    gl_FragColor = vec4(graded, uOpacity);
  }
`

function coverFor(video, aspect) {
  const videoAspect = (video.videoWidth || 1920) / (video.videoHeight || 1080)
  return videoAspect > aspect
    ? new THREE.Vector2(aspect / videoAspect, 1)
    : new THREE.Vector2(1, videoAspect / aspect)
}

function safeSeek(video, time) {
  if (!Number.isFinite(video.duration) || video.duration <= 0) return
  try {
    video.currentTime = clamp(time, 0, Math.max(0, video.duration - 0.04))
  } catch {
    // Ignore transient seek failures while the clip is still loading.
  }
}

function playVideo(video) {
  const played = video.play()
  if (played?.catch) played.catch(() => {})
}

function waitForVideo(video, timeout = 15000) {
  return new Promise((resolve, reject) => {
    if (video.readyState >= 2 && video.videoWidth) {
      resolve()
      return
    }
    let settled = false
    const done = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      video.removeEventListener('loadeddata', onLoad)
      video.removeEventListener('error', onError)
      if (error) reject(error)
      else resolve()
    }
    const onLoad = () => done()
    const onError = () => done(new Error('A clip could not be decoded for playback.'))
    const timer = setTimeout(() => done(new Error('A clip took too long to load.')), timeout)
    video.addEventListener('loadeddata', onLoad, { once: true })
    video.addEventListener('error', onError, { once: true })
  })
}

function makeGrainCanvas() {
  const canvas = document.createElement('canvas')
  canvas.width = 160
  canvas.height = 160
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const image = ctx.createImageData(canvas.width, canvas.height)
  for (let i = 0; i < image.data.length; i += 4) {
    const value = 90 + Math.random() * 90
    image.data[i] = value
    image.data[i + 1] = value
    image.data[i + 2] = value
    image.data[i + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

/*
 * The stage is composition, not camera work: a flat black landscape field with
 * portrait frames on it. Each frame mesh is driven only by its own segment, so
 * the renderer never moves the set as a whole. Text is drawn on the same 2D
 * canvas in the same pass, which keeps the preview and the export identical.
 */
export class CompositionRenderer {
  constructor({ width, height } = {}) {
    const base = resolveFormat('landscape')
    this.width = width ?? base.width
    this.height = height ?? base.height
    this.canvas = document.createElement('canvas')
    this.canvas.width = this.width
    this.canvas.height = this.height
    const ctx = this.canvas.getContext('2d')
    if (!ctx) throw new Error('This browser cannot draw the composition.')
    this.ctx = ctx

    this.glCanvas = document.createElement('canvas')
    this.glCanvas.width = this.width
    this.glCanvas.height = this.height

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.glCanvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(this.width, this.height, false)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.setClearColor(0x090b12, 1)

    this.scene = new THREE.Scene()
    this.camera = new THREE.OrthographicCamera(0, this.width, this.height, 0, -100, 100)
    this.camera.position.set(0, 0, 10)
    this.camera.lookAt(0, 0, 0)

    this.videos = new Map()
    this.frames = []
    this.manifest = null
    this.ready = false
    this.playing = false
    this.lookDef = LOOK_DEFS[DEFAULT_LOOK]
    this.lastTime = 0
    this.typeGeo = []

    this.grainCanvas = makeGrainCanvas()
    this.grainPattern = ctx.createPattern(this.grainCanvas, 'repeat')

    this.halationCanvas = document.createElement('canvas')
    this.halationCanvas.width = Math.max(1, Math.ceil(this.width / 4))
    this.halationCanvas.height = Math.max(1, Math.ceil(this.height / 4))
    this.halationCtx = this.halationCanvas.getContext('2d')
  }

  applyLook(lookId) {
    const next = LOOK_DEFS[resolveLook(lookId)] ?? LOOK_DEFS[DEFAULT_LOOK]
    this.lookDef = next
    for (const mesh of this.frames) {
      const uniforms = mesh.material.uniforms
      uniforms.uShadow.value.set(...next.shadow)
      uniforms.uHigh.value.set(...next.high)
      uniforms.uGamma.value = next.gamma
      uniforms.uContrast.value = next.contrast
      uniforms.uLift.value = clamp(next.lift, -0.07, 0.02)
      uniforms.uMode.value = next.mode
      uniforms.uVignette.value = next.vignette
    }
  }

  updateManifest(manifest) {
    const lookChanged = (manifest.look ?? DEFAULT_LOOK) !== (this.manifest?.look ?? DEFAULT_LOOK)
    this.manifest = manifest
    if (lookChanged) this.applyLook(manifest.look)
  }

  async prepare(manifest, sources) {
    this.manifest = manifest
    this.lookDef = LOOK_DEFS[resolveLook(manifest.look)] ?? LOOK_DEFS[DEFAULT_LOOK]
    await ensureFonts()

    const byId = new Map(sources.map((source) => [source.id, source]))
    const needed = [...new Set(manifest.frames.map((segment) => segment.assetId))]

    await Promise.all(
      needed.map(async (id) => {
        const source = byId.get(id)
        if (!source) return
        const video = document.createElement('video')
        video.src = source.src
        video.muted = true
        video.loop = false
        video.playsInline = true
        video.preload = 'auto'
        video.setAttribute('playsinline', '')
        video.load()
        try {
          await waitForVideo(video)
        } catch {
          return
        }
        const texture = new THREE.VideoTexture(video)
        texture.colorSpace = THREE.SRGBColorSpace
        texture.minFilter = THREE.LinearFilter
        texture.magFilter = THREE.LinearFilter
        texture.generateMipmaps = false
        this.videos.set(id, { video, texture })
      }),
    )

    this.buildFrames()
    this.applyLook(manifest.look)
    this.ready = true
    this.draw(0)
    return this
  }

  buildFrames() {
    const geometry = new THREE.PlaneGeometry(1, 1)

    for (const segment of this.manifest.frames) {
      const entry = this.videos.get(segment.assetId)
      if (!entry) continue

      const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        extensions: { derivatives: true },
        uniforms: {
          uMap: { value: entry.texture },
          uCover: { value: coverFor(entry.video, VIDEO_ASPECT) },
          uShadow: { value: new THREE.Vector3(...this.lookDef.shadow) },
          uHigh: { value: new THREE.Vector3(...this.lookDef.high) },
          uOpacity: { value: 0 },
          uContrast: { value: this.lookDef.contrast },
          uLift: { value: clamp(this.lookDef.lift, -0.07, 0.02) },
          uGamma: { value: this.lookDef.gamma },
          uZoom: { value: 1 },
          uMode: { value: this.lookDef.mode },
          uVignette: { value: this.lookDef.vignette },
        },
      })

      const mesh = new THREE.Mesh(geometry, material)
      mesh.userData = { segment }
      mesh.visible = false
      this.scene.add(mesh)
      this.frames.push(mesh)
    }
  }

  setVideoFor(segment, time) {
    const entry = this.videos.get(segment.assetId)
    if (!entry) return
    const entered = segment.enterAt ? time >= segment.enterAt : true
    safeSeek(entry.video, entered ? segment.inPoint + (time - segment.enterAt) : 0)
  }

  syncVideos(time) {
    for (const segment of this.manifest.frames) {
      const entry = this.videos.get(segment.assetId)
      if (!entry) continue
      const { video } = entry
      const entered = time >= segment.enterAt
      const running = entered && time < segment.enterAt + segment.playable - 0.02

      if (!this.playing) {
        if (!video.paused) video.pause()
        continue
      }

      if (running) {
        if (video.paused) {
          safeSeek(video, segment.inPoint + (time - segment.enterAt))
          playVideo(video)
        }
      } else if (!video.paused) {
        video.pause()
      }
    }
  }

  startAt(time = 0) {
    this.playing = true
    for (const segment of this.manifest.frames) this.setVideoFor(segment, time)
    this.syncVideos(time)
  }

  pause() {
    for (const { video } of this.videos.values()) video.pause()
    this.playing = false
  }

  resume() {
    if (!this.playing) {
      this.playing = true
      for (const segment of this.manifest.frames) this.setVideoFor(segment, this.lastTime)
    }
    this.syncVideos(this.lastTime)
  }

  seek(time) {
    this.lastTime = time
    for (const segment of this.manifest.frames) this.setVideoFor(segment, time)
    this.syncVideos(time)
  }

  /*
   * Exact, awaited seek for the export. Playback is paused; every visible clip
   * is asked for the frame at `time` and the promise settles when all of them
   * have delivered it. Slow or throttled machines therefore export fewer, fully
   * correct frames rather than drifting picture against soundless time.
   */
  async seekTo(time, { force = false } = {}) {
    if (!this.manifest) return
    const jobs = []

    for (const segment of this.manifest.frames) {
      const entry = this.videos.get(segment.assetId)
      if (!entry) continue
      const { video } = entry
      if (!(video.duration > 0) || video.readyState < 2) continue
      const box = frameBoxAt(segment, time, this.width, this.height)
      if (!box || box.opacity <= 0.01) continue

      const local = clamp(time - segment.enterAt, 0, Math.max(0, segment.playable - 0.02))
      const target = clamp(
        segment.inPoint + local,
        0,
        Math.max(0, video.duration - 0.04),
      )
      if (Math.abs(video.currentTime - target) < 1e-4) continue
      if (!force && Math.abs(video.currentTime - target) < 0.008) continue

      jobs.push(
        new Promise((resolve) => {
          let settled = false
          const finish = () => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            video.removeEventListener('seeked', finish)
            resolve()
          }
          const timer = setTimeout(finish, 700)
          video.addEventListener('seeked', finish, { once: true })
          try {
            video.currentTime = target
          } catch {
            finish()
          }
        }),
      )
    }

    if (jobs.length) await Promise.all(jobs)
  }

  updateScene(t) {
    const manifest = this.manifest
    const progress = clamp(t / manifest.duration, 0, 1)

    for (const mesh of this.frames) {
      const segment = mesh.userData.segment
      const box = frameBoxAt(segment, t, this.width, this.height)
      if (!box || box.opacity <= 0.001) {
        mesh.visible = false
        continue
      }
      mesh.visible = true
      // The mesh is the film inset, not the whole card: the bands belong to the
      // matte and carry the words.
      mesh.position.set(box.video.cx, this.height - box.video.cy, 0)
      mesh.scale.set(box.video.w, box.video.h, 1)
      mesh.rotation.z = -box.rotation
      const uniforms = mesh.material.uniforms
      uniforms.uOpacity.value = box.opacity
      // A slow push keeps still footage alive, and the clip's own motion
      // punches the film, so a cut lands with weight on the frame it belongs
      // to. The zoom happens inside the inset, so it can never move a card.
      uniforms.uZoom.value =
        1 +
        0.02 * progress +
        0.003 * Math.sin(t * 0.3 + (segment.px ?? 0)) +
        0.1 * (box.punch ?? 0.45)
    }
  }

  drawGrain(t) {
    const strength = this.lookDef.grain
    if (!strength || !this.grainPattern) return
    const ctx = this.ctx
    const offsetX = (t * 37) % 160
    const offsetY = (t * 53) % 160
    ctx.save()
    ctx.globalAlpha = strength
    ctx.globalCompositeOperation = 'overlay'
    ctx.translate(-offsetX, -offsetY)
    ctx.fillStyle = this.grainPattern
    ctx.fillRect(0, 0, this.width + 160, this.height + 160)
    ctx.restore()
  }

  drawHalation() {
    const strength = this.lookDef.halation
    if (!strength || !this.halationCtx) return
    const { width: w, height: h } = this.halationCanvas
    const glow = this.halationCtx
    glow.clearRect(0, 0, w, h)
    glow.filter = 'blur(4px) brightness(1.18) contrast(1.9)'
    glow.drawImage(this.glCanvas, 0, 0, w, h)
    glow.filter = 'none'

    const ctx = this.ctx
    ctx.save()
    ctx.globalCompositeOperation = 'screen'
    ctx.globalAlpha = strength
    ctx.drawImage(this.halationCanvas, 0, 0, this.width, this.height)
    ctx.restore()
  }

  frameBoxes(t) {
    if (!this.manifest) return []
    return visibleBoxes(this.manifest, t, this.width, this.height)
  }

  draw(t) {
    if (!this.ready || !this.manifest) return
    const time = clamp(t, 0, this.manifest.duration)
    this.lastTime = time
    const ctx = this.ctx

    this.syncVideos(time)

    ctx.save()
    ctx.fillStyle = '#090b12'
    ctx.fillRect(0, 0, this.width, this.height)

    this.updateScene(time)
    this.renderer.render(this.scene, this.camera)
    ctx.drawImage(this.glCanvas, 0, 0, this.width, this.height)
    this.drawHalation()

    const boxes = this.frameBoxes(time)
    this.typeGeo = drawTypography(
      ctx,
      {
        width: this.width,
        height: this.height,
        text: this.manifest.text,
        formatLabel: this.manifest.formatLabel ?? '16:9',
        typeStyle: this.manifest.typeStyle,
        frames: boxes,
      },
      time,
    )
    this.drawGrain(time)

    const fadeIn = clamp(time / 0.55, 0, 1)
    const fadeOut = clamp((this.manifest.duration - time) / 0.6, 0, 1)
    const fade = Math.min(fadeIn, fadeOut)
    if (fade < 1) {
      ctx.fillStyle = `rgba(9, 11, 18, ${1 - fade})`
      ctx.fillRect(0, 0, this.width, this.height)
    }

    ctx.restore()
  }

  destroy() {
    this.playing = false
    for (const { video, texture } of this.videos.values()) {
      video.pause()
      texture.dispose()
      video.removeAttribute('src')
      video.load()
      video.remove()
    }
    this.videos.clear()

    for (const mesh of this.frames) {
      mesh.geometry.dispose()
      mesh.material.dispose()
      this.scene.remove(mesh)
    }
    this.frames = []

    this.renderer.dispose()
    if (this.renderer.forceContextLoss) this.renderer.forceContextLoss()
    this.ready = false
  }
}
