import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Bell, BellOff, Check } from 'lucide-react'
import './completion-notice.css'

const preference = 'forma:team-completion-sound'
type Choice = 'ask' | 'later' | 'on' | 'off'
const tasks = new EventTarget()

// Only the successful live team request emits this event. Loading a revision
// or playing its timeline never creates a notification.
export function notifyTeamCompletion() {
  tasks.dispatchEvent(new Event('complete'))
}

function readChoice(): Choice {
  try {
    const saved = localStorage.getItem(preference)
    if (saved === 'on' || saved === 'off') return saved
    if (sessionStorage.getItem(preference) === 'later') return 'later'
  } catch {
    // Storage is optional. Keep this chat silent until explicitly enabled.
  }
  return 'ask'
}

function beep(audio: AudioContext) {
  const signal = audio.createOscillator()
  const volume = audio.createGain()
  const at = audio.currentTime
  signal.frequency.value = 825
  volume.gain.setValueAtTime(0, at)
  volume.gain.linearRampToValueAtTime(0.1, at + 0.008)
  volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.19)
  signal.connect(volume).connect(audio.destination)
  signal.start(at)
  signal.stop(at + 0.2)
}

export function useCompletionNotice(warn: (text: string) => void) {
  const [choice, choose] = useState(readChoice)
  const [offered, offer] = useState(false)
  const audio = useRef<AudioContext | null>(null)
  const enabled = choice === 'on'
  const blocked = '无法播放任务提示音，请检查浏览器声音权限。'

  // Browsers require user activation. Unlock audio on the send gesture, so
  // a long-running request can finish after that activation has expired.
  function prepare() {
    offer(false)
    if (!enabled) return
    try {
      const context = (audio.current ??= new AudioContext())
      if (context.state !== 'running') void context.resume().catch(() => warn(blocked))
    } catch {
      warn(blocked)
    }
  }
  const complete = useEffectEvent(() => {
    if (choice === 'ask') offer(true)
    if (!enabled || !audio.current) return
    try {
      if (audio.current.state === 'running') beep(audio.current)
      else warn(blocked)
    } catch {
      warn(blocked)
    }
  })
  useEffect(() => {
    tasks.addEventListener('complete', complete)
    return () => tasks.removeEventListener('complete', complete)
  }, [])
  useEffect(() => {
    if (!enabled) return
    return () => {
      void audio.current?.close().catch(() => {})
      audio.current = null
    }
  }, [enabled])

  function save(next: Exclude<Choice, 'ask'>) {
    if (next === 'on' && typeof AudioContext === 'undefined') return warn(blocked)
    choose(next)
    offer(false)
    try {
      const storage = next === 'later' ? sessionStorage : localStorage
      storage.setItem(preference, next)
    } catch {
      warn('未能保存声音偏好，选择仅在本次对话中生效。')
    }
  }
  return {
    prepare,
    enabled,
    notice: offered && (
      <div className="completion-notice" aria-live="polite">
        <div>
          <Bell />
          <span>
            <b>启用声音通知</b>
            <small>任务完成时播放提示音。</small>
          </span>
        </div>
        <div>
          <button aria-label="稍后设置声音通知" onClick={() => save('later')}>
            稍后
          </button>
          <button onClick={() => save('on')}>启用声音</button>
        </div>
      </div>
    ),
    setting: (
      <button role="switch" aria-checked={enabled} onClick={() => save(enabled ? 'off' : 'on')}>
        {enabled ? <Bell /> : <BellOff />}
        <span>团队任务完成提示音</span>
        {enabled && <Check />}
      </button>
    ),
  }
}
