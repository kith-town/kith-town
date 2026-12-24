import { useEffect, useRef, useState, type ReactNode } from 'react'
import { soundCloudPlayer, soundCloudTrack, type Player } from '../soundcloud.ts'
import { youTubeVideo } from '../sound-link.ts'
import { youTubePlayer } from '../youtube.ts'

/**
 * What a game is, in one row, the same everywhere it is shown big: a line of
 * words (where it stands, its system, who runs it), then its sound, a button. A
 * home base sets them beside "Ask to join", and the slideshow and a game's
 * own page signed out beside the way in. A home base adds its calendar link at
 * the end. Words are not boxed: only what can be pressed looks like a button.
 */
export function GameMarks({
  kind = null,
  system,
  lead = null,
  soundUrl = null,
  children
}: {
  kind?: string | null
  system: string | null
  lead?: string | null
  soundUrl?: string | null
  children?: ReactNode
}) {
  // Every game here is a campaign: only another state ("On a break") is worth its words.
  const what = kind && kind !== 'Campaign' ? kind : null
  if (!what && !system && !lead && !soundUrl && !children) return null
  return (
    <div className="game-marks">
      {what || system || lead ? (
        <p className="game-line">
          {[what, system].filter(Boolean).join(', ')}
          {(what || system) && lead ? <span className="muted"> · </span> : null}
          {lead ? <span className="gm-word">{lead}</span> : null}
        </p>
      ) : null}
      <SoundButton url={soundUrl} />
      {children}
    </div>
  )
}

/**
 * A game's sound: it waits for the visitor to ask for it, then loops, and the
 * same button stops it. Until it has been pressed it glows faintly, so the
 * sound is easy to find without ever playing by itself.
 */
function SoundButton({ url }: { url: string | null }) {
  const player = useRef<Player | null>(null)
  const [playing, setPlaying] = useState(false)
  const [pressed, setPressed] = useState(false)

  useEffect(() => {
    if (!url) return
    const made = linkedPlayer(url, setPlaying) ?? audioPlayer(url, setPlaying)
    player.current = made
    return () => {
      made.destroy()
      player.current = null
      setPlaying(false)
    }
  }, [url])

  const toggle = () => {
    setPressed(true)
    if (playing) player.current?.pause()
    else player.current?.play()
  }

  if (!url) return null
  return (
    <button
      type="button"
      className="btn sound"
      aria-pressed={playing}
      data-unheard={pressed ? undefined : ''}
      onClick={toggle}
    >
      {playing ? (
        <>
          <span aria-hidden="true" className="gap-4" style={{ display: 'inline-flex' }}>
            <span style={{ width: 4, height: 12, background: 'var(--in)' }} />
            <span style={{ width: 4, height: 12, background: 'var(--in)' }} />
          </span>
          Mute
        </>
      ) : (
        <>
          <span
            aria-hidden="true"
            style={{
              width: 0,
              height: 0,
              borderLeft: '10px solid var(--text)',
              borderTop: '6px solid transparent',
              borderBottom: '6px solid transparent'
            }}
          />
          Hear the theme
        </>
      )}
    </button>
  )
}

/** A SoundCloud track or a YouTube video, played through its own hidden player. */
function linkedPlayer(url: string, onPlaying: (playing: boolean) => void): Player | null {
  const track = soundCloudTrack(url)
  if (track) return soundCloudPlayer(track, onPlaying)
  const video = youTubeVideo(url)
  if (video) return youTubePlayer(video, onPlaying)
  return null
}

/** An uploaded file (or any audio URL), looping. */
function audioPlayer(url: string, onPlaying: (playing: boolean) => void): Player {
  const element = new Audio(url)
  element.loop = true
  element.preload = 'none'
  element.addEventListener('pause', () => onPlaying(false))
  element.addEventListener('play', () => onPlaying(true))
  return {
    play() {
      if (element.paused) void element.play().catch(() => onPlaying(false))
    },
    pause() {
      element.pause()
    },
    destroy() {
      element.pause()
    }
  }
}
