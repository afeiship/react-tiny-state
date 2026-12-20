import { useMemo, useState } from 'react';
import { Stage, ValuePanel } from './stage';

// 与 @jswork/vite-plugin-tiny-state 的 load 同构：pattern 是根路径写法
const VIRTUAL_MODULE_CODE = `import nx from '@jswork/next';
import '@jswork/react-tiny-state';

const modules = import.meta.glob("/src/stores/**/*.ts", { eager: true, import: 'default' });
export const stores = nx.$registerStores(modules);
export default stores;`;

const DEFAULT_ENTRY = `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

createRoot(document.getElementById('root')!).render(<App />);`;

const MANUAL_LINE = "import 'virtual:tiny-state';\n";

/** 插件选项 entry 的默认值：靠子串匹配入口文件。 */
const ENTRY_OPTION = 'src/main.tsx';

const ENTRY_PRESETS = ['src/main.tsx', 'src/main.ts', 'src/app/entry.tsx'];

/** 与插件 transform 同逻辑：路径命中 entry 且代码里还没有虚拟模块导入时才注入。 */
function inject(code: string, id: string, entry: string): string | null {
  if (!id.replace(/\\/g, '/').includes(entry)) return null;
  if (code.includes('virtual:tiny-state')) return null;
  return "import '@jswork/react-tiny-state';\nimport 'virtual:tiny-state';\n" + code;
}

export function PluginInjectDemo() {
  const [entryId, setEntryId] = useState(ENTRY_PRESETS[0]);
  const [code, setCode] = useState(DEFAULT_ENTRY);

  const result = useMemo(() => inject(code, entryId, ENTRY_OPTION), [code, entryId]);

  const reason = !entryId.includes(ENTRY_OPTION)
    ? `路径里没有 "${ENTRY_OPTION}"，插件跳过`
    : '代码里已有 virtual:tiny-state，不重复注入';

  const toggleManual = () => {
    setCode((prev) =>
      prev.includes('virtual:tiny-state')
        ? prev.replace(MANUAL_LINE, '')
        : MANUAL_LINE + prev,
    );
  };

  return (
    <Stage label="transform → 入口注入">
      <div className="demo-row">
        {ENTRY_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className={`demo-btn${preset === entryId ? ' demo-btn--primary' : ''}`}
            onClick={() => setEntryId(preset)}
          >
            {preset}
          </button>
        ))}
        <button type="button" className="demo-btn" onClick={toggleManual}>
          {code.includes('virtual:tiny-state') ? '删掉手动导入' : '自己写一行导入'}
        </button>
      </div>

      <div>
        <div className="demo-card__title">
          入口源码 · 当前被 transform 的文件 <code>{entryId}</code>，插件选项{' '}
          <code>entry: '{ENTRY_OPTION}'</code>
        </div>
        <textarea
          className="demo-textarea"
          spellCheck={false}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      </div>

      <ValuePanel
        title={`transform 的返回值 · ${result ? '已注入' : '未注入'}`}
        value={result ?? `// ${reason}`}
      />

      <ValuePanel title="virtual:tiny-state 被解析后 load 出来的代码" value={VIRTUAL_MODULE_CODE} />

      <div className="demo-hint">
        注入的两行写在最前面，但 ESM 的 import 本来就会被提升到模块顶部：虚拟模块先执行{' '}
        <code>nx.$registerStores()</code>，再渲染 App，所以组件里第一次 <code>nx.$use</code>{' '}
        时模块已经就位。换个入口路径、或者自己写一次导入，插件就不动你的文件。
      </div>
    </Stage>
  );
}
