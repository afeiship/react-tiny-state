import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { defineConfig } from '@rslib/core';

const pkg = JSON.parse(readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));

// lib 级 banner：js 与 dts 各注入一次，替代旧 gulp 的 pkg-header 插件。
const BANNER = [
  '/*!',
  ` * name: ${pkg.name}`,
  ` * description: ${pkg.description}`,
  ` * homepage: ${pkg.homepage}`,
  ` * version: ${pkg.version}`,
  ' */',
].join('\n');

// api-extractor 打包单文件 d.ts 时会丢掉 src/index.ts 里的 `declare global` 类型增强，
// 这里直接从源码里截取该块作为 dts footer 追加回产物，避免维护第二份定义。
const SRC = readFileSync(path.join(process.cwd(), 'src/index.ts'), 'utf8');
const DTS_FOOTER = SRC.match(/declare global \{\n[\s\S]*?\n\}/)?.[0];

if (!DTS_FOOTER) {
  throw new Error('rslib: `declare global` block not found in src/index.ts');
}

export default defineConfig({
  source: {
    entry: {
      index: './src/index.ts',
    },
  },
  banner: { js: BANNER, dts: BANNER },
  footer: { dts: DTS_FOOTER },
  output: {
    // 浏览器库：react / react-dom 由 peerDependencies、@jswork/next 由 dependencies 自动 external
    target: 'web',
    sourceMap: true,
    // 库产物不压缩，方便排查
    minify: false,
  },
  lib: [
    {
      format: 'esm',
      // 声明文件用 api-extractor 压成单个 dist/index.d.ts，
      // 并用独立的 tsconfig.build.json 限定范围，避免把 __tests__、配置文件也出成声明
      dts: { bundle: { tsconfigPath: './tsconfig.build.json' } },
      output: { filename: { js: '[name].mjs' } },
    },
    {
      format: 'cjs',
      // 声明文件两种格式共用同一批 .d.ts，只在 esm 项生成，避免两个 lib 并发写同一个文件
      dts: false,
      // 包是 "type": "module"，cjs 产物必须用 .cjs 后缀，否则 require() 会静默拿到空对象
      output: { filename: { js: '[name].cjs' } },
    },
  ],
});
