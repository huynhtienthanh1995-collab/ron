import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startWorker } from './render/worker'

if (location.hash === '#render') startWorker()
else createRoot(document.getElementById('root')!).render(<App />)
