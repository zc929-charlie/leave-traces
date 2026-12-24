/**
 * 【新增文件 · 2026-12-23 · 一周一片配乐】
 *
 * 全部用 WebAudio 现场合成，不依赖任何音频文件，离线双击也能出声。
 * 这样导出视频时可以把配乐直接混进音轨，不会再出现「只有配乐名称、没有声音」。
 */

export type MusicTrack = {
  id: string
  name: string
  mood: string
  wave: OscillatorType
  bpm: number
  /** 和弦根音（MIDI 音高），按小节循环 */
  chords: number[][]
  /** 是否叠加铺底 pad */
  pad: boolean
}

export const MUSIC_TRACKS: MusicTrack[] = [
  { id: 'none', name: '无配乐', mood: '只保留画面', wave: 'sine', bpm: 60, chords: [], pad: false },
  { id: 'evening-piano', name: '晚风与钢琴', mood: '安静 · 收尾', wave: 'triangle', bpm: 66, chords: [[57, 60, 64], [53, 57, 60], [48, 55, 60], [55, 59, 62]], pad: true },
  { id: 'sunny-guitar', name: '晴天吉他', mood: '明亮 · 轻快', wave: 'triangle', bpm: 84, chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]], pad: false },
  { id: 'upbeat-electro', name: '轻快电子', mood: '有节奏 · 提神', wave: 'square', bpm: 104, chords: [[57, 60, 64], [60, 64, 67], [53, 57, 60], [55, 59, 62]], pad: true },
  { id: 'rain-folk', name: '雨后民谣', mood: '温柔 · 慢', wave: 'sine', bpm: 72, chords: [[55, 59, 62], [50, 54, 57], [57, 60, 64], [53, 57, 60]], pad: true },
  { id: 'midnight-lofi', name: '深夜 Lo-Fi', mood: '夜读 · 低饱和', wave: 'sawtooth', bpm: 70, chords: [[45, 48, 52], [41, 45, 48], [48, 52, 55], [43, 47, 50]], pad: true },
  { id: 'morning-wood', name: '清晨木吉他', mood: '清爽 · 开始', wave: 'triangle', bpm: 90, chords: [[60, 64, 67], [62, 65, 69], [57, 60, 64], [59, 62, 65]], pad: false },
  { id: 'playground-march', name: '操场进行曲', mood: '运动 · 有劲', wave: 'square', bpm: 112, chords: [[50, 54, 57], [52, 55, 59], [53, 57, 60], [55, 59, 62]], pad: false },
  { id: 'library-noise', name: '图书馆白噪', mood: '专注 · 极简', wave: 'sine', bpm: 60, chords: [[48, 55, 60], [48, 55, 60], [50, 57, 62], [50, 57, 62]], pad: true },
  { id: 'summer-waves', name: '夏日海浪', mood: '松弛 · 开阔', wave: 'sine', bpm: 78, chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]], pad: true },
  { id: 'winter-sun', name: '冬日暖阳', mood: '温暖 · 缓', wave: 'triangle', bpm: 64, chords: [[53, 57, 60], [55, 59, 62], [48, 55, 60], [50, 57, 62]], pad: true },
  { id: 'cafe-jazz', name: '咖啡馆爵士', mood: '轻松 · 有点摇摆', wave: 'triangle', bpm: 96, chords: [[55, 59, 62, 65], [57, 60, 64, 67], [53, 57, 60, 63], [50, 54, 57, 60]], pad: false },
  { id: 'galaxy-synth', name: '星河合成器', mood: '电影感 · 收束', wave: 'sawtooth', bpm: 76, chords: [[45, 52, 57], [43, 50, 55], [41, 48, 53], [48, 55, 60]], pad: true },
]

export function findTrack(id: string): MusicTrack {
  return MUSIC_TRACKS.find((track) => track.id === id) ?? MUSIC_TRACKS[0]
}

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12)
}

/** 把配乐接到目标节点，返回停止函数；无配乐时返回空函数 */
export function startMusic(ctx: AudioContext, destination: AudioNode, track: MusicTrack): () => void {
  if (track.id === 'none' || !track.chords.length) return () => {}
  const master = ctx.createGain()
  master.gain.value = 0.22
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 2600
  master.connect(filter).connect(destination)

  const beat = 60 / track.bpm
  const startedAt = ctx.currentTime + 0.05
  const totalBars = 64
  let stopped = false

  // 铺底：每小节一个和弦，缓慢起伏
  if (track.pad) {
    for (let bar = 0; bar < totalBars; bar += 1) {
      const chord = track.chords[bar % track.chords.length]
      const at = startedAt + bar * beat * 4
      chord.forEach((note, index) => {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = track.wave
        osc.frequency.value = midiToHz(note + 12)
        osc.detune.value = index % 2 === 0 ? -4 : 5
        gain.gain.setValueAtTime(0, at)
        gain.gain.linearRampToValueAtTime(0.055, at + beat * 0.8)
        gain.gain.linearRampToValueAtTime(0.0001, at + beat * 4)
        osc.connect(gain).connect(master)
        osc.start(at)
        osc.stop(at + beat * 4 + 0.1)
      })
    }
  }

  // 主旋律：分解和弦，按拍推进
  for (let bar = 0; bar < totalBars; bar += 1) {
    const chord = track.chords[bar % track.chords.length]
    for (let step = 0; step < 4; step += 1) {
      const note = chord[step % chord.length] + (step === 3 ? 12 : 0)
      const at = startedAt + bar * beat * 4 + step * beat
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = track.wave
      osc.frequency.value = midiToHz(note)
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(step % 2 === 0 ? 0.16 : 0.09, at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + beat * 0.9)
      osc.connect(gain).connect(master)
      osc.start(at)
      osc.stop(at + beat)
    }
  }

  return () => {
    if (stopped) return
    stopped = true
    try {
      master.gain.cancelScheduledValues(ctx.currentTime)
      master.gain.setValueAtTime(master.gain.value, ctx.currentTime)
      master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.4)
      master.disconnect()
    } catch {
      // 已断开则忽略
    }
  }
}
