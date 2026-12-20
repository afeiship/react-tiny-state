import { useEffect, useRef, useState } from 'react';
import { Stage } from './stage';

type LogLine = { text: string; at: number };

// watch 回调里不能直接 setState（模块定义在组件外），用一个小的事件总线把日志送到面板
const logBus = new Set<(line: LogLine) => void>();
let seq = 0;

function emit(text: string) {
  seq += 1;
  const line = { text: `${String(seq).padStart(2, '0')} ${text}`, at: Date.now() };
  logBus.forEach((fn) => fn(line));
}

nx.$defineStore({
  name: 'demoWatch',
  state: { primary: 'green', child: { n1: { a: 123 } } },
  watch: {
    primary: (newValue: any, oldValue: any) => emit(`primary: ${oldValue} → ${newValue}`),
    'child.n1.a': (newValue: any, oldValue: any) => emit(`child.n1.a: ${oldValue} → ${newValue}`),
  },
});

function LogPanel() {
  const [lines, setLines] = useState<LogLine[]>([]);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onLine = (line: LogLine) => setLines((prev) => [...prev.slice(-19), line]);
    logBus.add(onLine);
    return () => {
      logBus.delete(onLine);
    };
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo?.({ top: listRef.current.scrollHeight });
  }, [lines]);

  return (
    <div className="demo-log" ref={listRef}>
      {lines.length ? (
        lines.map((line) => (
          <div className="demo-log__line" key={line.at}>
            {line.text}
          </div>
        ))
      ) : (
        <div className="demo-log__empty">还没有触发 watch，点点上面的按钮。</div>
      )}
    </div>
  );
}

function Controls() {
  const primary = nx.$use('demoWatch.primary');
  const a = nx.$use('demoWatch.child.n1.a');

  return (
    <>
      <div className="demo-row">
        <button
          type="button"
          className="demo-btn demo-btn--primary"
          onClick={() => nx.$set('demoWatch.primary', primary === 'green' ? 'red' : 'green')}
        >
          切换 primary（现在是 {primary}）
        </button>
        <button
          type="button"
          className="demo-btn"
          onClick={() => nx.$set('demoWatch.child.n1.a', a + 1)}
        >
          child.n1.a + 1（现在是 {a}）
        </button>
        <button
          type="button"
          className="demo-btn"
          onClick={() =>
            // 用 $get 现取当前值：拿渲染时的闭包变量会写回旧值，反而触发 watch
            nx.$set('demoWatch.child.n1', { a: nx.$get('demoWatch.child.n1.a') })
          }
        >
          写一个深相等的对象
        </button>
      </div>
      <div className="demo-hint" style={{ marginTop: 0 }}>
        最后那个按钮写回同样的值：watch 用 deepEqual 比对，值没变就不会触发。
      </div>
    </>
  );
}

export function WatchDemo() {
  return (
    <Stage label="watch">
      <Controls />
      <LogPanel />
      <div className="demo-hint">
        watch 的 key 是模块内的相对路径（<code>'child.n1.a'</code>），注册时会拼上模块名；
        scope 是全局的，组件卸载后 watch 仍然存在，只在 <code>$resetStore()</code> 时清空。
      </div>
    </Stage>
  );
}
