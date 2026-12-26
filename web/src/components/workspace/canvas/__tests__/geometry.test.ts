import { describe, expect, it } from 'vitest'
import { minSizeOf } from '../geometry'

describe('minSizeOf', () => {
  it('不同类型有各自下限', () => {
    expect(minSizeOf('page')).toEqual({ w: 160, h: 100 })
    expect(minSizeOf('text')).toEqual({ w: 120, h: 48 })
    expect(minSizeOf('image')).toEqual({ w: 80, h: 60 })
  })
})