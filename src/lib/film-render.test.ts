// @vitest-environment jsdom
// 【新增文件 · 2026-12-23】一周一片：配乐清单与渲染前置校验。
import { describe, expect, it } from 'vitest'
import { MUSIC_TRACKS, findTrack, midiToHz } from './film-music'
import { isFilmSupported, renderFilm } from './film-render'

describe('一周一片配乐', () => {
  it('提供至少 12 种配乐，且每种都有名称与情绪说明', () => {
    expect(MUSIC_TRACKS.length).toBeGreaterThanOrEqual(12)
    expect(new Set(MUSIC_TRACKS.map((track) => track.id)).size).toBe(MUSIC_TRACKS.length)
    MUSIC_TRACKS.forEach((track) => {
      expect(track.name.length).toBeGreaterThan(0)
      expect(track.mood.length).toBeGreaterThan(0)
    })
  })

  it('未知配乐回退到「无配乐」，不会抛错', () => {
    expect(findTrack('not-exist').id).toBe('none')
  })

  it('音高换算正确（A4 = 440Hz）', () => {
    expect(Math.round(midiToHz(69))).toBe(440)
  })
})

describe('成片渲染', () => {
  it('浏览器不支持录制时给出明确提示', async () => {
    expect(isFilmSupported()).toBe(false)
    await expect(renderFilm([{ src: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' }], { title: '测试' })).rejects.toThrow('当前浏览器不支持录制')
  })

  it('没有照片时提示先上传，而不是静默失败', async () => {
    await expect(renderFilm([], { title: '测试' })).rejects.toThrow()
  })
})
