import { describe, expect, it } from 'vitest'
import script from './script.json'
import { cueAt } from './prologue'

describe('пролог', () => {
  it('субтитры идут по порядку, не накладываются и держатся дольше двух секунд', () => {
    for (const cues of [script.line, script.tag, script.note]) {
      let last = 0
      for (const cue of cues) {
        expect(cue.from).toBeGreaterThanOrEqual(last)
        expect(cue.to - cue.from).toBeGreaterThan(2)
        expect(cue.kk && cue.ru).toBeTruthy()
        last = cue.to
      }
    }
  })
  it('у каждой фразы хватает времени на чтение: не быстрее 21 буквы в секунду', () => {
    for (const cue of script.line) expect(cue.kk.length / (cue.to - cue.from)).toBeLessThan(21)
  })
  it('в паузе субтитра нет', () => {
    expect(cueAt(script.line, 0)).toBeNull()
    expect(cueAt(script.line, script.line[0].from + 1)).toBe(script.line[0])
  })
})
