import { serve } from 'bun'
import frontend from './index.html'
import { jsonRoutesToResponseRoutes } from './utils'
import { routes } from './backend'

const production = process.env.NODE_ENV === 'production'

const server = serve({
  routes: {
    '/*': frontend,
    ...jsonRoutesToResponseRoutes(routes),
  },

  development: !production && {
    // Enable browser hot reloading in development
    hmr: true,

    // Echo console logs from the browser to the server
    console: true,
  },
})

console.log(`🚀 Server running at ${server.url}`)
