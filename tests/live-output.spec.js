import { expect, test } from '@playwright/test'

test('streams live video full-screen and animates detected face coordinates', async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 960, height: 540 } })
  const source = await context.newPage()
  await source.goto('http://127.0.0.1:5173/')

  const channelName = `vyra-live-test-${Date.now()}`
  await source.evaluate((name) => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 360
    const context = canvas.getContext('2d')
    const stream = canvas.captureStream(30)
    const peer = new RTCPeerConnection()
    const channel = new BroadcastChannel(name)
    const sessionId = `test-${Date.now()}`
    const pendingLocalCandidates = []
    const pendingRemoteCandidates = []
    let offerPosted = false
    let offerStarted = false

    context.fillStyle = '#171b2a'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#9d7dff'
    context.fillRect(0, 0, 80, canvas.height)
    window.setInterval(() => {
      context.fillStyle = `hsl(${Date.now() / 30 % 360} 45% 28%)`
      context.fillRect(80, 0, canvas.width - 80, canvas.height)
    }, 33)

    peer.addTrack(stream.getVideoTracks()[0], stream)
    peer.onicecandidate = ({ candidate }) => {
      if (!candidate) return
      const message = {
        type: 'rtc-candidate',
        source: 'studio',
        sessionId,
        candidate: candidate.toJSON(),
      }
      if (offerPosted) channel.postMessage(message)
      else pendingLocalCandidates.push(message)
    }

    channel.onmessage = async ({ data }) => {
      if (data.type === 'request') {
        channel.postMessage({
          type: 'state',
          payload: {
            mode: 'live',
            margin: 1.7,
            look: 'natural',
            copies: 1,
            headline: 'Face captured',
            subtitle: 'Live tracking',
            typeStyle: 'plate',
          },
        })
        channel.postMessage({
          type: 'live-frames',
          frames: [],
          faces: [],
          videoSize: { width: canvas.width, height: canvas.height },
        })
        if (offerStarted) return
        offerStarted = true
        const offer = await peer.createOffer()
        await peer.setLocalDescription(offer)
        channel.postMessage({
          type: 'rtc-offer',
          sessionId,
          description: { type: peer.localDescription.type, sdp: peer.localDescription.sdp },
        })
        offerPosted = true
        pendingLocalCandidates.splice(0).forEach((message) => channel.postMessage(message))
      } else if (data.type === 'rtc-answer' && data.sessionId === sessionId) {
        await peer.setRemoteDescription(data.description)
        await Promise.all(
          pendingRemoteCandidates.splice(0).map((candidate) => peer.addIceCandidate(candidate)),
        )
      } else if (
        data.type === 'rtc-candidate' &&
        data.source === 'output' &&
        data.sessionId === sessionId
      ) {
        if (peer.remoteDescription) await peer.addIceCandidate(data.candidate)
        else pendingRemoteCandidates.push(data.candidate)
      }
    }

    window.__vyraLiveTest = {
      channel,
      peer,
      postFaces(faces) {
        channel.postMessage({
          type: 'live-frames',
          faces,
          videoSize: { width: canvas.width, height: canvas.height },
          frames: faces.map((face, faceIndex) => ({
            faceIndex,
            copy: 0,
            confidence: face.confidence,
            image: `data:image/svg+xml,${encodeURIComponent(
              '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="400"><rect width="100%" height="100%" fill="#171b2a"/></svg>',
            )}`,
          })),
        })
      },
    }
  }, channelName)

  const output = await context.newPage()
  await output.goto(`http://127.0.0.1:5173/?output=1&channel=${channelName}`)
  await expect(output.getByText('AI VISION / LIVE TRACKING')).toBeVisible()
  const video = output.locator('video')
  await expect
    .poll(() => video.evaluate((element) => element.videoWidth), { timeout: 10_000 })
    .toBe(640)
  await expect.poll(() => video.evaluate((element) => element.videoHeight)).toBe(360)

  const stage = output.locator('main > div').first()
  await expect
    .poll(() =>
      stage.evaluate((element) => ({
        width: Math.round(element.getBoundingClientRect().width),
        height: Math.round(element.getBoundingClientRect().height),
      })),
    )
    .toEqual({ width: 960, height: 540 })
  await expect(video).toHaveCSS('object-fit', 'contain')

  const face = {
    trackId: 7,
    box: { originX: 120, originY: 60, width: 120, height: 140 },
    confidence: 0.94,
  }
  await source.evaluate((faces) => window.__vyraLiveTest.postFaces(faces), [face])
  const firstTrack = output.locator('svg g').first()
  await expect(firstTrack).toHaveCount(1)
  await expect
    .poll(() =>
      firstTrack.evaluate((element) =>
        Number(element.getAttribute('transform').match(/translate\(([-\d.]+)/)?.[1]),
      ),
    )
    .toBeCloseTo(120, 0)

  const movedFace = { ...face, box: { ...face.box, originX: 310, originY: 110 } }
  await source.evaluate((faces) => window.__vyraLiveTest.postFaces(faces), [movedFace])
  await expect
    .poll(() =>
      firstTrack.evaluate((element) =>
        Number(element.getAttribute('transform').match(/translate\(([-\d.]+)/)?.[1]),
      ),
    )
    .toBeCloseTo(310, 0)

  const secondFace = {
    trackId: 8,
    box: { originX: 430, originY: 90, width: 90, height: 110 },
    confidence: 0.88,
  }
  await source.evaluate((faces) => window.__vyraLiveTest.postFaces(faces), [movedFace, secondFace])
  await expect(output.locator('svg g')).toHaveCount(2)
  await source.evaluate(() => window.__vyraLiveTest.postFaces([]))
  await expect(output.locator('svg g')).toHaveCount(0, { timeout: 2_000 })

  await source.evaluate((faces) => window.__vyraLiveTest.postFaces(faces), [face])
  await expect(output.locator('svg g')).toHaveCount(1)
  await expect(output.locator('svg g')).toHaveClass(/face-track--active/)

  await output.setViewportSize({ width: 800, height: 600 })
  await expect
    .poll(() =>
      stage.evaluate((element) => ({
        width: Math.round(element.getBoundingClientRect().width),
        height: Math.round(element.getBoundingClientRect().height),
      })),
    )
    .toEqual({ width: 800, height: 600 })
  const frameWidth = await output
    .locator('figure')
    .evaluate((element) => Number.parseFloat(getComputedStyle(element).width))
  expect(frameWidth).toBeLessThanOrEqual(216)

  await context.close()
})
