import { mergeConfig } from 'vite'
import applicationConfig from '../../vite.config.js'

// Screenshot artifacts are written under the checkout during capture. They
// must never trigger HMR/reloads in the browser being measured.
export default mergeConfig(applicationConfig, {
  // Worktrees may share node_modules. A second Vite server must not replace
  // this renderer’s React chunks while the PDF module is loading.
  cacheDir: 'work/visual-vite-cache',
  optimizeDeps: { include: ['react-dom/server'] },
  server: { watch: null, hmr: false },
  plugins: [{
    name: 'visual-video-outcomes', enforce: 'pre',
    resolveId(source, importer) {
      if (source === './exerciseVideo.js' && importer?.endsWith('/ExerciseVideoDialog.jsx')) return new URL('./video-preparation.fixture.js', import.meta.url).pathname
    },
  }],
})
