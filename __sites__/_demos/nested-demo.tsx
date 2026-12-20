import { useState } from 'react';
import { defineStore, useStore } from '@jswork/react-tiny-state';
import { Stage, ValuePanel } from './stage';

const demoNested = defineStore({
  name: 'demoNested',
  state: () => ({
    profile: { name: 'afei', addr: { city: '武汉', street: '' } },
    tags: ['react'],
  }),
});

export function NestedDemo() {
  return (
    <Stage label="setPath 的嵌套路径">
      <NestedBody />
    </Stage>
  );
}

/** 真正读 store 的部分放在 Stage 里：服务端渲染时不会执行 hook。 */
function NestedBody() {
  const city = useStore(demoNested, (s: any) => s.profile.addr.city);
  const name = useStore(demoNested, (s: any) => s.profile.name);
  const tags = useStore(demoNested, (s: any) => s.tags);
  const [draft, setDraft] = useState('');

  return (
    <>
      <div className="demo-cards">
        <div className="demo-card">
          <div className="demo-card__title">profile.name</div>
          <div className="demo-card__value" style={{ fontSize: 16 }}>
            {name}
          </div>
        </div>
        <div className="demo-card">
          <div className="demo-card__title">profile.addr.city</div>
          <div className="demo-card__value" style={{ fontSize: 16 }}>
            {city}
          </div>
        </div>
        <div className="demo-card">
          <div className="demo-card__title">tags</div>
          <div className="demo-card__value" style={{ fontSize: 16 }}>
            {tags.join(' / ')}
          </div>
        </div>
      </div>

      <div className="demo-row" style={{ marginTop: 12 }}>
        <input
          className="demo-input"
          placeholder="新的城市，比如：上海"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button
          type="button"
          className="demo-btn demo-btn--primary"
          disabled={!draft.trim()}
          onClick={() => {
            demoNested.setPath('profile.addr.city', draft.trim());
            setDraft('');
          }}
        >
          $set 城市
        </button>
        <button
          type="button"
          className="demo-btn"
          onClick={() => demoNested.set({ tags: [...tags, `t${tags.length}`] })}
        >
          追加一个 tag
        </button>
        <button
          type="button"
          className="demo-btn"
          onClick={() => {
            demoNested.setPath('profile.addr', { city: '武汉', street: '' });
            demoNested.set({ tags: ['react'] });
          }}
        >
          重置
        </button>
      </div>

      <Snapshot />
      <div className="demo-hint">
        <code>setPath</code> 用 <code>.</code> 分隔路径，中间层不存在会自动建出来，并且只克隆经过的层；
        没被触碰的子树（比如这里的 <code>tags</code>）引用保持不变。
      </div>
    </>
  );
}

function Snapshot() {
  const city = useStore(demoNested, (s: any) => s.profile.addr.city);
  return <ValuePanel title={`demoNested.getState() · city=${city}`} value={demoNested.getState()} />;
}
