import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';

export default defineConfig({
  plugins: [pluginReact()],
  source: { entry: { index: './src/main.jsx' } },
  html: {
    template: './index.html',
  },
  output: {
    copy: [{ from: './src/brand/icon.png', to: 'assets/favicon.png' }],
    distPath: { root: 'dist', js: 'assets', css: 'assets', svg: 'assets', font: 'assets', image: 'assets', media: 'assets', wasm: 'assets', assets: 'assets' },
    assetPrefix: '/',
  },
  server: { host: '127.0.0.1' },
});
