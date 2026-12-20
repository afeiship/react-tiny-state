import { useEffect, useState, type ReactNode } from 'react';
// demo 直接引源码，改库立刻生效
import '@jswork/next';
import './demo.css';

interface StageProps {
  children: ReactNode;
  /** 首屏占位高度，避免 React 挂载前布局跳动 */
  minHeight?: number;
  label?: string;
}

/**
 * 文档里的在线示例容器。
 *
 * Rspress 用 SSG 渲染页面，`useStore` 依赖 useSyncExternalStore 的订阅，
 * 服务端渲染时组件不会被挂载。这里等挂载后再渲染真正的组件，服务端只输出一块等高占位。
 */
export function Stage({ children, minHeight = 180, label }: StageProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  return (
    <div className="demo-stage">
      {label ? <div className="demo-stage__label">{label}</div> : null}
      {mounted ? children : <div style={{ minHeight }} />}
    </div>
  );
}

/** 值面板：显示模块快照 / 计算结果。 */
export function ValuePanel({ title, value }: { title: string; value: unknown }) {
  return (
    <div className="demo-value">
      <div className="demo-value__title">{title}</div>
      <pre className="demo-value__json">
        {value === undefined ? '—' : typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}
