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

nx.$defineStore({
  name: 'demoAsync',
  state: {
    loading: false,
    error: '',
    user: null as null | { login: string; name: string; repos: number },
  },
  actions: {
    async fetch(state: any, _getters: any, username: string) {
      nx.$set('demoAsync.loading', true);
      nx.$set('demoAsync.error', '');
      try {
        const user = await fetchUser(username);
        nx.$set('demoAsync.user', user);
      } catch (err) {
        nx.$set('demoAsync.user', null);
        nx.$set('demoAsync.error', (err as Error).message);
      } finally {
        nx.$set('demoAsync.loading', false);
      }
    },
  },
});

function ActionPanel() {
  const loading = nx.$use('demoAsync.loading');
  const error = nx.$use('demoAsync.error');
  const user = nx.$use('demoAsync.user');

  return (
    <>
      <div className="demo-row">
        <button
          type="button"
          className="demo-btn demo-btn--primary"
          disabled={loading}
          onClick={() => nx.$call('demoAsync.fetch', 'afei')}
        >
          {loading ? '请求中…' : '$call → 拉取 afei'}
        </button>
        <button
          type="button"
          className="demo-btn"
          disabled={loading}
          onClick={() => nx.$call('demoAsync.fetch', 'error')}
        >
          模拟失败
        </button>
        <button
          type="button"
          className="demo-btn"
          onClick={() => {
            nx.$set('demoAsync.user', null);
            nx.$set('demoAsync.error', '');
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
        action 的第一个参数是<b>模块自身的 state</b>，第二个是 getter 代理，<code>this</code> 也指向 state；
        你在 action 里仍然用 <code>nx.$set</code> 写值，这样才不会绕开 watch 和订阅通知。
      </div>
    </Stage>
  );
}
