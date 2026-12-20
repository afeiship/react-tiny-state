import { Stage, ValuePanel } from './stage';

// 模块唯一：文档站所有 demo 共用同一个全局 store，模块名不能撞
nx.$defineStore({
  name: 'demoCounter',
  state: { count: 0 },
  getters: {
    double: (state: any) => state.count * 2,
  },
  actions: {
    inc(state: any) {
      nx.$set('demoCounter.count', state.count + 1);
    },
    dec(state: any) {
      nx.$set('demoCounter.count', state.count - 1);
    },
    reset() {
      nx.$set('demoCounter.count', 0);
    },
  },
});

/** 只读组件：没有任何 props 传递，直接订阅 store。 */
function CounterReadout() {
  const count = nx.$use('demoCounter.count');
  return (
    <div className="demo-counter">
      <span className="demo-counter__num">{count}</span>
      <span className="demo-hint" style={{ marginTop: 0 }}>
        count
      </span>
    </div>
  );
}

/** 同一份 state 的第二个读者：它是 getter，不是快照。 */
function CounterDouble() {
  const double = nx.$use('demoCounter.double');
  return (
    <div className="demo-card">
      <div className="demo-card__title">$use('demoCounter.double')</div>
      <div className="demo-card__value">{double}</div>
    </div>
  );
}

function CounterButtons() {
  return (
    <div className="demo-row">
      <button type="button" className="demo-btn" onClick={() => nx.$call('demoCounter.dec')}>
        -1
      </button>
      <button type="button" className="demo-btn demo-btn--primary" onClick={() => nx.$call('demoCounter.inc')}>
        +1
      </button>
      <button type="button" className="demo-btn" onClick={() => nx.$call('demoCounter.reset')}>
        重置
      </button>
    </div>
  );
}

export function CounterDemo() {
  return (
    <Stage label="全局单例 + $use">
      <div className="demo-cards">
        <div className="demo-card">
          <div className="demo-card__title">$use('demoCounter.count')</div>
          <CounterReadout />
        </div>
        <CounterDouble />
      </div>
      <CounterButtons />
      <SnapshotPanel />
      <div className="demo-hint">
        上面两个组件之间没有任何 props / context 传递，改一次 state 两边同时更新；
        <code>double</code> 是 getter，按模块版本缓存，不会存进 state；state 一变缓存即失效。
      </div>
    </Stage>
  );
}

/** 快照面板：跟随 count 变化重新取整模块，方便对照 $get 的返回结构。 */
function SnapshotPanel() {
  const count = nx.$use('demoCounter.count');
  return <ValuePanel title={`nx.$get('demoCounter') · count=${count}`} value={nx.$get('demoCounter')} />;
}
