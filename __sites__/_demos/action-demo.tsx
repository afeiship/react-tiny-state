import { defineStore, useStore } from '@jswork/react-tiny-state';
import { Stage, ValuePanel } from './stage';

// 模拟一次网络请求：真实项目里换成 fetch 即可
function fetchUser(username: string): Promise<{ login: string; name: string; repos: number }> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (username === 'error') {
        reject(new Error('用户不存在'));
        return;
      }
      resolve({ login: username, name: `${username} 的昵称`, repos: 12 });
    }, 800);
  });
}

const demoAsync = defineStore({
  name: 'demoAsync',
  state: () => ({
    loading: false,
    error: '',
    user: null as null | { login: string; name: string; repos: number },
  }),
  actions: {
    async fetch(ctx: any, username: string) {
      ctx.set({ loading: true, error: '' });
      try {
        const user = await fetchUser(username);
        ctx.set({ user });
      } catch (err) {
        ctx.set({ user: null, error: (err as Error).message });
      } finally {
        ctx.set({ loading: false });
      }
    },
  },
});

function ActionPanel() {
  const loading = useStore(demoAsync, (s: any) => s.loading);
  const error = useStore(demoAsync, (s: any) => s.error);
  const user = useStore(demoAsync, (s: any) => s.user);

  return (
    <>
      <div className="demo-row">
        <button
          type="button"
          className="demo-btn demo-btn--primary"
          disabled={loading}
          onClick={() => demoAsync.call('fetch', ['afei'])}
        >
          {loading ? '请求中…' : '$call → 拉取 afei'}
        </button>
        <button
          type="button"
          className="demo-btn"
          disabled={loading}
          onClick={() => demoAsync.call('fetch', ['error'])}
        >
          模拟失败
        </button>
        <button
          type="button"
          className="demo-btn"
          onClick={() => {
            demoAsync.set({ user: null, error: '' });
          }}
        >
          清空
        </button>
      </div>

      {error ? (
        <div className="demo-card" style={{ borderColor: '#ffa39e', marginBottom: 12 }}>
          <div className="demo-card__title">error</div>
          <div style={{ color: '#cf1322' }}>{error}</div>
        </div>
      ) : null}

      <ValuePanel title="demoAsync 模块（user / loading / error）" value={{
        loading,
        error,
        user,
      }} />
    </>
  );
}

export function ActionDemo() {
  return (
    <Stage label="action 与 $call">
      <ActionPanel />
      <div className="demo-hint">
        action 的第一个参数是 <code>ctx</code>：它的 <code>state</code> 是当前 state（写入后立刻能读到新值），
        <code>set</code> / <code>setPath</code> 是唯一的写入口，这样才不会绕开 watch 和订阅通知。
        同步段里的多次写入会合并成一次通知；<code>await</code> 之后的每次写入各自提交。
      </div>
    </Stage>
  );
}
