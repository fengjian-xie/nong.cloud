// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import mark from '../../public/brand/xiangqiao-vi-mark.svg?raw'
import favicon from '../../public/brand/favicon.svg?raw'
import lockup from '../../public/brand/xiangqiao-vi-lockup.svg?raw'
import reverseLockup from '../../public/brand/xiangqiao-vi-lockup-reverse.svg?raw'
import { BrandLockup, BrandMark } from './BrandLockup'

afterEach(() => { cleanup(); vi.unstubAllEnvs() })

describe('乡桥农业 VI 衔果版', () => {
  it('品牌组合不被产品名称替换', () => {
    render(<BrandLockup context="用户工作台" domain="work.nong.cloud"/>)
    expect(screen.getByRole('img').getAttribute('alt')).toBe('乡桥农业')
    expect(screen.getByText('用户工作台')).toBeTruthy()
    expect(screen.getByText('work.nong.cloud')).toBeTruthy()
    expect(screen.getByRole('img').getAttribute('src')).toContain('/brand/xiangqiao-vi-lockup.svg')
  })
  it('独立站和子目录部署都使用正确的资产基路径', () => {
    vi.stubEnv('BASE_URL', '/brand-site/')
    render(<BrandLockup reverse context="乡桥农事中心"/>)
    expect(screen.getByRole('img').getAttribute('src')).toBe('/brand-site/brand/xiangqiao-vi-lockup-reverse.svg')
  })
  it('衔果图形和反白组合使用对应母版', () => {
    const { container, rerender } = render(<BrandMark/>)
    expect(container.querySelector('img')?.src).toContain('xiangqiao-vi-mark.svg')
    rerender(<BrandMark reverse/>)
    expect(container.querySelector('img')?.src).toContain('swallow-white.svg')
    expect(favicon).toEqual(mark)
    for (const asset of [mark, lockup]) {
      expect(asset).toContain('#233821')
      expect(asset).toContain('#CC5826')
    }
    expect(reverseLockup).toContain('#FFFFFF')
    expect(reverseLockup).not.toContain('#CC5826')
  })
})
