import { useEffect, useState } from 'react';
import { Stage, ValuePanel } from './stage';

nx.$defineStore({
  name: 'demoHook',
  state: { count: 0, step: 1 },
  getters: {
    total: (state: any) => state.count * state.step,
  },
  actions: {
    inc(state: any) {
      nx.$set('demoHook.count', state.count + 1);
    },
  },
});

/** 一个「纯 React」的读者：只订阅，不写。 */
function Reader({ label }: { label: string }) {
  const count = nx.$use('demoHook.count');
  return (
    <div className="demo-card">
      <div className="demo-card__title">{label}</div>
      <div className="demo-card__value">{count}</div>
    </div>
  );
}

/** 一个「React 外」的写入者：定时器里直接 $set，组件照样跟着更新。 */
function Ticker() {
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      const current = nx.$get('demoHook.count', 0);
      nx.$set('demoHook.count', current + 1);
    }, 500);
    return () => clearInterval(timer);
  }, [running]);

  return (
    <button type="button" className="demo-btn" onClick={() => setRunning((prev) => !prev)}>
      {running ? '停掉定时器' : '启动定时器（500ms +1）'}
    </button>
  );
}

export function HookDemo() {
  return (
    <Stage label="$use 订阅">
      <HookBody />
    </Stage>
  );
}

/** 真正读 store 的部分放在 Stage 里：服务端渲染时不会执行 hook。 */
function HookBody() {
  const step = nx.$use('demoHook.step');
  const total = nx.$use('demoHook.total');

  return (
    <>
      <div className="demo-cards">
        <Reader label="读者 A：$use('demoHook.count')" />
        <Reader label="读者 B：$use('demoHook.count')" />
        <div className="demo-card">
          <div className="demo-card__title">getter：$use('demoHook.total')</div>
          <div className="demo-card__value">{total}</div>
        </div>
      </div>

      <div className="demo-row" style={{ marginTop: 12 }}>
        <button type="button" className="demo-btn demo-btn--primary" onClick={() => nx.$call('demoHook.inc')}>
          React 里 $call +1
        </button>
        <Ticker />
        <button
          type="button"
          className="demo-btn"
          onClick={() => nx.$set('demoHook.step', step === 1 ? 2 : 1)}
        >
          step ×{step}
        </button>
        <button
          type="button"
          className="demo-btn"
          onClick={() => {
            nx.$set('demoHook.count', 0);
            nx.$set('demoHook.step', 1);
          }}
        >
          重置
        </button>
      </div>

      <ValuePanel title="nx.$get('demoHook')" value={nx.$get('demoHook')} />
      <div className="demo-hint">
        两个读者组件互不相识、也没有共同父级传参；定时器那一路完全在 React 之外写 store，
        组件的重渲染来自 <code>useSyncExternalStore</code> 的订阅，而不是事件冒泡或 context。
      </div>
    </>
  );
}
