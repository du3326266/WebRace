import { defineConfig } from 'vite';

export default defineConfig({
  // Treat GLB (3D models) and HDR (environment maps) as static assets
  assetsInclude: ['**/*.glb', '**/*.hdr'],

  build: {
    // Compiled output goes to the `dist` directory for static hosting
    outDir: 'dist',
    rollupOptions: {
      output: {
        // Split Three.js into a dedicated cacheable chunk
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },

  server: {
    // Local dev server port
    port: 3000,
  },
});
