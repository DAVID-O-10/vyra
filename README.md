# VYRA — Make every frame move.

VYRA turns a handful of clips and two lines of text into one automated, cinematic composition. Upload, write, press **Create my masterpiece**, preview it, export a real MP4. Everything runs in the browser: no uploads, no server, no account. Music is optional: attach one track and it plays in the preview and lands in the file, and when the track has a clear pulse the cards enter on its beat; leave it out and the master stays silent.

The output is a single landscape stage with up to five portrait plates floating on black. Every card is a poster: a headline band on top, the film spanning the full card width at a true 9:16, and a subtitle band below — so no word is ever set on the picture and the footage is never cropped. The cards stay deliberately compact, so they can travel independently while the whole wall pans slowly like a camera. The wall is wider than the frame: the outer plates run past the trim during the sweep, so the composition reads as a crop of a larger set of screens — but the words always hold their column inside the frame.

## Run it

```bash
npm install
npm run dev
```

Open the printed localhost URL. For the production build:

```bash
npm run build
npm run preview
```

## Output

| Property | Value |
| --- | --- |
| Stage | 1920 × 1080 landscape (16:9) |
| Cards | Up to 5 portrait plates on stage, 55% of the stage height at five |
| Picture | A true 9:16 window spanning the full card width |
| Bleed | The outer plates run up to ~5% of the stage width past the trim |
| Duration | Set by the footage — every clip plays to its own end |
| Sound | Silent by default, or one optional music bed mixed into the file; a clear pulse sets the entrance clock |
| Frame rate | 30 fps |

Each card is cut taller than 9:16 — equal 15% bands top and bottom, with the film filling the remaining 70% edge to edge. That keeps the picture at exactly 9:16 without a crop, while the type sits on the matte: the headline tight above the film, the supporting line tight below. No word is ever set on the footage. At five cards the two outer plates sit just inside the trim, and the shared camera drift carries them past the edge; their type is measured against the worst crop, so the picture can be cut by the frame while every word stays whole and the column steps inward to keep a constant visible margin.

Cards never touch: each one follows its own path across the black field, and a planning pass checks the whole take before any clip is placed. If two paths could ever meet, only the card that causes the conflict is calmed, so one tight corner never freezes the stage. A card plays its clip from the first frame to the last; when that clip ends, the next queued clip enters the same path. With fewer than five clips, fewer cards open the stage. With up to sixteen, the remaining clips wait in line; a lane that runs out fades its card away, so the wall thins to the clip that closes the shot. The take ends on that clip's final frame.


## How it works

1. **Footage** — up to 16 clips (MP4 / MOV / WebM), 200 MB each, 0.8–120 s. Each clip is probed locally for duration, dimensions, brightness, detail and motion.
2. **Words** — one headline (48 characters) and one supporting line (64 characters), repeated in the bands of every card.
3. **Composition** — clips are scored, then dealt into planned lanes. Every clip plays in full, from its first frame to its last. Path geometry, lane order and motion are deterministic for a given brief, so the preview and the export match. Changing type or filter never changes the arrangement.
4. **Sound** (optional) — one music bed: MP3, WAV, M4A, AAC, OGG or FLAC, up to 10 minutes and 50 MB. Set a start point, level, fades and loop-to-fit. The seed, lanes and paths never change; when the track has a clear pulse, the cards enter on consecutive beats.
5. **Export** — the same renderer draws each frame at 30 fps into a canvas. Every frame seeks the clips to its exact time first, so the file cannot drift against the timeline. WebCodecs encodes H.264 and `mp4-muxer` wraps it in an MP4; a bed is mixed offline to the exact take length and encoded as AAC into the same file. Browsers without WebCodecs use MediaRecorder (MP4 where available, otherwise WebM), carrying the bed through a real-time audio graph.

Every output is a 1920 × 1080 master whose length is set by the footage: it runs until the last clip finishes. With no track it is silent and contains no audio track at all, exactly as before. The browser's normal download flow puts it in your Downloads folder (or wherever you choose). Nothing leaves the machine.

## Motion

The stage pans like a camera tracking along a wall of screens: one slow lateral drift carries the whole group, and each card adds its own independent path and answers to the clip it is playing.

- **Entrances** land on a 120 BPM sixteenth-note grid. Each card scales up from 90% and fades in on its own beat, so the stage assembles from the middle outward. Text rises on the same beat. With a music bed whose pulse is clear, the wall assembles on the track instead: the centre card opens on the first audible beat and each plate follows one beat later, with handovers waiting for the next beat.
- **Paths** are free: each card owns two sines on separate clocks, its own harmonics, phase, speed and a gentle rotation of around ±2°. The shared pan never changes the spacing between cards; the individual paths do, with varied speeds and phases so the wall sweeps rather than vibrates. Cards are scattered across the stage rather than parked in a row.
- **Bleed** — one slow camera pass runs right to left across the whole take, so the outer plates leave the frame at opposite ends of the shot however long the footage runs. The planner measures how far each plate will run past the trim over the whole shot and sizes that plate's type column against it: the film is cut by the frame, the words are not. While a plate is out, its column steps inward so the visible margin stays constant instead of collapsing to the edge.
- **Clip-led** — the probe measures how the footage moves across its own timeline, step by step. That curve is the card's energy: a still shot calms the card, a moving shot opens its drift, a cut punches the film in by up to 10% while the card takes a short breath of scale, and the violet rule on the card reads out the live level. Everything is read from the file, never from the clock, so the preview and the export react identically.
- **No collisions** — before any clip is placed, the planner samples the whole take with the card's rotation included. Cards are settled against the ones already placed, so a tight pair calms only those two. The clip-led layer always scales the planned path down, never up, so reacting to footage can never produce a touch.
- **Handover** — a card plays its clip from the first frame to the last. When the clip ends, the card exits and the next queued clip enters that same lane after the exit clears, so cards never stack. A lane with nothing queued fades out, and the last clip on the longest lane carries the take to its end.
- **Outro** — the last clip holds while the shot fades to brand black over its final 0.6 s, so the export ends cleanly and the preview stops on the last frame.

## Sound

Music is opt-in. Add one track in **05 — SOUND** and it plays under the preview and is muxed into the export; the default is **SILENT**. The bed never influences the seed, the lanes or the paths — the same brief with or without music produces the same wall. It can set one thing: when a clear pulse is detected, the cards enter on consecutive beats and the panel shows the tempo. A track without a usable pulse leaves the original timing exactly as it was.

| Control | Value |
| --- | --- |
| Format | MP3, WAV, M4A, AAC, OGG, FLAC |
| Length / size | Up to 10 minutes / 50 MB |
| Start at | Any point inside the track |
| Level | 0–100% |
| Fade in / out | 0–5 s — default 0.4 s / 0.6 s |
| Loop to fit | On: the trimmed remainder repeats under a longer take |

The preview plays through an `AudioContext` that follows the picture clock, and mute is preview-only: it never reaches the master. Export mixes the bed offline to exactly the take's length, so a track longer than the take is cut, and a shorter one loops or falls silent where it ends. Tempo is read locally from the decoded file: an onset envelope, autocorrelated over the plausible beat periods, with a gentle preference around 120 BPM. Accents inside the beat and voiceover are the next pass.

## Reliability

- **Local drafts** — the brief, type voice, look, clip metadata, the music bed and clip files (up to a 480 MB draft budget, with the track reserved inside it) are saved to IndexedDB and restored after a refresh. Files over the budget ask to be re-added.
- **Unsaved-work guard** — the browser warns before closing a loaded session.
- **Error boundary** — an unexpected renderer failure shows a recovery screen instead of a blank page.
- **Export ETA and cancel** — progress, an estimated time remaining, and a cancel control.
- **Capability check** — unsupported browsers get a clear message instead of a broken export.

## Type

Four headline voices are available, switchable before or after composing without changing the layout:

| Voice | Character |
| --- | --- |
| **Plate** | Space Mono 400, sentence case, wide tracking — the reference wall's typewriter plate. The default. |
| **Editorial** | Space Grotesk 500, tight tracking, sentence case as written |
| **Monument** | Space Grotesk 700, uppercase, compressed leading, cinematic scale |
| **Terminal** | Space Mono 700, uppercase, monospaced technical voice |

Each voice scales from the card width, so the same type system holds whether the stage carries one card or five. Lines arrive in sequence on a stagger — a masked rise for Plate, Editorial and Monument, a left-to-right wipe for Terminal — with the headline set tight above the film and the supporting line tight below it, the same gap at both edges. Plate sets both lines in Space Mono 400 at sentence case, with the caption close to the headline in size; the other voices keep their tracked uppercase Space Mono 700 subtitle. Film, bands and words travel and rotate as one card.

## Look

The default look is **Natural**: the clip is shown in its own colour with only a light vignette, no duotone, no grain, no halation. Two optional filters remain for a more graphic take:

- **Natural** — true colour, as shot. The default.
- **Silver** — neutral, high-contrast monochrome with a light grain.
- **Signal** — violet duotone with a halation pass: the rendered film is blurred, contrast-thresholded and screened back over the highlights.

Vignette, contrast, lift, grain and halation are per-look. Switching type or filter updates the live renderer in place, so clips are never reloaded and playback does not restart. The exported file uses the same look definitions as the preview.

## Design

Obsidian `#090B12`, Midnight Slate `#171B2A`, Electric Violet `#8057FF`, Cloud White `#F4F5FA`, Steel Grey `#9299AA`. Space Grotesk for display, Inter for body, Space Mono for technical labels. Square corners, hairline rules, violet used only as a signal.

## Good to know

- Chrome or Edge with hardware acceleration is recommended for preview and export. Safari can export MP4 through MediaRecorder where supported.
- Export renders frame by frame with exact clip seeks. Keep the tab focused until the download starts; you can cancel from the stage.
- A single card carries one clip at a time. With fewer than five clips, only that many cards open the stage. Up to sixteen clips can be queued; each lane takes the next clip as soon as its current one finishes.
- Longer libraries make longer takes: export time and memory grow with the total running time, and the stage shows an estimate while encoding.
- Cards stay fully on the stage vertically; only the outer plates run past the left and right trim, and their type is set to stay whole inside the frame at every moment.
- Audio is one optional music bed, previewed and muxed into the export. Tempo is read locally; when the pulse is clear the cards enter on consecutive beats, and when it is not the picture keeps its original timing. Accents, voiceover, accounts and server-side rendering (Express / FFmpeg / Remotion) are out of scope for this build.

## Test

```bash
npm run test:e2e          # Playwright, uses installed Chrome
npm run test:e2e:headed
```

The suite covers the landscape stage and five-card composition, compact plates at 55% of the stage height with a true 9:16 film and a shared pan, long-copy safety, the headline and subtitle tight against the film in all four type voices, free clip-led motion with a dense rotated sweep proving no two cards ever touch, the wall bleeding past both trims while every word stays inside the frame, full-length playback with a take that ends on the last clip, sixteen clips accepted and queued across five lanes, early lanes fading out, natural colour as the default look, live restyling without recomposition, draft restoration after reload including the music bed, the loop/trim/fade envelope, a silent master that carries no audio track, adding a steady bed without moving a single frame, tempo and phase detection from a rhythmic track, beat-aligned entrances that leave the seed, lanes and paths untouched, a beat grid that survives trim and loop, and a real landscape MP4 verified for frame dimensions, duration and a muxed AAC track.

## Structure

```
tests/            Playwright regression suite and a sample clip
src/
  components/     brand, studio UI, layout, shared primitives
  engine/         Three.js renderer, frame geometry, queue scoring, typography, probing, tempo detection, audio mixdown and transport, MP4 export
  lib/            formats, limits, formatting, audio model, beat grid, draft persistence
```
