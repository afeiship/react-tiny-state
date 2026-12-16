// jsdom 缺少的浏览器 API：RTL 的 render / 组件里常见的 matchMedia 都会用到。
// 用 globalThis 赋值而不是 vitest 的 vi.stubGlobal，测试文件里无需 import。
if (!globalThis.matchMedia) {
  globalThis.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof globalThis.matchMedia;
}
