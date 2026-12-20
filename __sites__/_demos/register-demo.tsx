import { useState } from 'react';
import { Stage, ValuePanel } from './stage';

// 模拟 import.meta.glob 的返回：key 是文件路径，value 是模块的 default 导出
// 注意：注册的 descriptor 现在必须写工厂函数 state（下面只示范路径命名，所以保持对象也可以，
// 兼容层会自动包一层工厂）。
const fakeGlob: Record<string, any> = {
  './modules/counter.ts': { default: { state: { count: 0 } } },
  './modules/member/profile.ts': { default: { state: { nickname: 'afei' } } },
  './modules/member/account/security.ts': { state: { twoFactor: true } },
  // 也可以直接在 descriptor 里写 name，优先级高于路径
  './modules/whatever.ts': { default: { name: 'appTheme', state: { primary: 'green' } } },
};

const PATH_ROWS = [
  ['./modules/counter.ts', 'counter'],
  ['./modules/member/profile.ts', 'memberProfile'],
  ['./modules/member/account/security.ts', 'memberAccountSecurity'],
  ['./modules/member/account/index.ts', 'memberAccount'],
  ['/src/stores/modules/theme.ts', 'theme'],
];

export function RegisterDemo() {
  const [registered, setRegistered] = useState<Record<string, any> | null>(null);

  return (
    <Stage label="$registerStores">
      <div className="demo-row">
        <button
          type="button"
          className="demo-btn demo-btn--primary"
          onClick={() => setRegistered(nx.$registerStores(fakeGlob))}
        >
          注册这 4 个模块
        </button>
        <button
          type="button"
          className="demo-btn"
          onClick={() => setRegistered(null)}
        >
          清空面板
        </button>
      </div>

      <ValuePanel title="$registerStores() 的返回值（key = 最终模块名）" value={registered ?? undefined} />

      {registered ? (
        <div className="demo-cards" style={{ marginTop: 12 }}>
          {Object.keys(registered).map((name) => (
            <div className="demo-card" key={name}>
              <div className="demo-card__title">nx.$get('{name}')</div>
              <div className="demo-card__value" style={{ fontSize: 13, fontWeight: 500 }}>
                {JSON.stringify(nx.$get(name))}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <table>
        <thead>
          <tr>
            <th>glob key（文件路径）</th>
            <th>注册后的模块名</th>
          </tr>
        </thead>
        <tbody>
          {PATH_ROWS.map(([path, name]) => (
            <tr key={path}>
              <td>
                <code>{path}</code>
              </td>
              <td>
                <code>{name}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="demo-hint">
        命名规则：剥掉后缀和末尾的 <code>/index</code> → 去掉相对路径前缀 → 去掉第一段目录名
        → 剩下的多级目录用 <code>-</code> 连接 → <code>camelize</code> 成驼峰。
        descriptor 上显式写的 <code>name</code> 优先级最高。
      </div>
    </Stage>
  );
}
