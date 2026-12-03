import { mergeConfig } from 'vite'
import applicationConfig from '../../vite.config.js'

// Screenshot artifacts are written under the checkout during capture. They
// must never trigger HMR/reloads in the browser being measured.
export default mergeConfig(applicationConfig, { server: { watch: null, hmr: false } })
