import { serve } from 'bun'
import index from './index.html'
import { jsonRoutesToResponseRoutes } from './utils'
import { routes } from './backend'

const server = serve({
  routes: {
    '/*': index,
    ...jsonRoutesToResponseRoutes(routes),
  },

  development: process.env.NODE_ENV !== 'production' && {
    // Enable browser hot reloading in development
    hmr: true,

    // Echo console logs from the browser to the server
    console: true,
  },
})

console.log(`🚀 Server running at ${server.url}`)
