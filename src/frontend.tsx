import 'core-js/stable'
import { StrictMode } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { App } from './App'
import { store } from './state'

const elem = document.getElementById('root')!
const app = (
  <StrictMode>
    <App store={store} />
  </StrictMode>
)

const root = import.meta.hot
  ? ((import.meta.hot.data.root ??= createRoot(elem)) as Root)
  : createRoot(elem)

root.render(app)
store.loadApp()
