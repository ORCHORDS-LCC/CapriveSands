import { defineConfig } from 'vite';

/**
 * THE SERVER BUNDLE.
 *
 * The desktop app loads the server from `electron/main.mjs`, and a packaged
 * app has no TypeScript loader: `import('../server.ts')` fails at runtime with
 * "TypeScript parameter property is not supported in strip-only mode" (node's
 * own type stripping refuses that syntax), and the `tsx` loader is a
 * devDependency that is not shipped.
 *
 * So the server is bundled to JavaScript here, and the app loads the bundle.
 *
 * The bundle is COMMONJS on purpose: a `.js` file inside the app is ESM,
 * because the app's package.json says `"type": "module"`, and Electron's
 * asar support is documented for `require` (Electron's ASAR archives
 * documentation, read 2026-12-12) rather than for ESM resolution inside the
 * archive. The `.cjs` extension makes the format explicit, and `require()`
 * resolves the dependencies from the app's own node_modules.
 *
 * The dependencies stay external (vite's SSR build does that by default), so
 * they are resolved from node_modules at runtime - the same place the
 * unpackaged app resolves them from.
 */
export default defineConfig({
  // The server serves the renderer from `dist`, so it has no use for `public/`.
  // Copying it in would ship the app icons a second time, inside the bundle.
  publicDir: false,
  build: {
    ssr: 'server.ts',
    outDir: 'dist-server',
    emptyOutDir: true,
    // The engines field names Node 20.20.2 as the oldest supported line.
    target: 'node20',
    minify: false,
    sourcemap: true,
    rollupOptions: {
      output: {
        entryFileNames: 'server.cjs',
        format: 'cjs',
      },
    },
  },
});
