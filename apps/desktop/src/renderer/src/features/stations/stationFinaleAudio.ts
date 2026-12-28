import { SFX_CUES, type SfxCueId } from '../../game/audio/cues'
import { builtinSfxUrls } from '../../game/audio/manifest'
import { getSfxOverrideUrl } from '../../game/audio/overrides'
import { readSfxPrefs } from '../../game/audio/prefs'

export function finaleAudio(industry: boolean, victory: boolean) {
  const cues: [number, SfxCueId, number, number][] = [
    [0, 'ambient-space', 12, 0.46], [1.4, 'comms-received', 3, 0.8],
    [8, 'ambient-blip-static', 4, 0.52], [10, 'ambient-docked', 51, 0.55],
    [23, industry ? 'ambient-blip-metal' : 'scan-done', 4, 0.8],
    [32, 'ambient-space', 14, 0.5], [35, victory ? 'ambient-blip-metal' : 'ambient-blip-comms', 4, 0.55],
    [41, 'ambient-blip-static', 4, 0.33], [50, 'comms-received', 3, 0.8],
  ]
  const tracks = new Map<number, HTMLAudioElement>()
  const tried = new Set<number>()
  function play(track: HTMLAudioElement) {
    try { void track.play().catch(() => {}) } catch { return }
  }
  return {
    frame(seconds: number, muted: boolean) {
      const prefs = readSfxPrefs()
      for (const [start, id, duration, strength] of cues) {
        const at = seconds - start
        if (at < 0) continue
        let audio = tracks.get(start)
        if (at >= duration) {
          if (audio) { audio.pause(); tracks.delete(start) }
          continue
        }
        if (!audio && !tried.has(start)) {
          tried.add(start)
          try {
            const url = getSfxOverrideUrl(id) ?? builtinSfxUrls(id)[0]
            if (!url) continue
            audio = new Audio(url)
            audio.loop = !!SFX_CUES[id].loop
            audio.volume = 0
            tracks.set(start, audio)
            play(audio)
          } catch { continue }
        }
        if (!audio) continue
        const cue = SFX_CUES[id]
        const fade = cue.loop ? Math.min(1, at / 2, (duration - at) / 3) : 1
        const volume = muted || prefs.muted ? 0 : Math.min(1, prefs.master * prefs.categories[cue.category] * cue.gain * strength * fade)
        if (Math.abs(volume - audio.volume) > 0.002 || volume === 0 && audio.volume) audio.volume = volume
      }
    },
    pause() { tracks.forEach(audio => audio.pause()) },
    resume() { tracks.forEach(audio => { if (audio.paused && !audio.ended) play(audio) }) },
    close() { tracks.forEach(audio => { audio.pause(); audio.removeAttribute('src') }); tracks.clear() },
  }
}
