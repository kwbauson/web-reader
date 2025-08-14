import type { Config } from 'kysely-codegen'

export default {
  camelCase: true,
  dialect: 'kysely-bun-sqlite',
  excludePattern: 'schema_migrations',
  outFile: './src/db-schema.d.ts',
  overrides: {
    columns: {
      'settings.lock': "Generated<'X'>",
      'settings.page': "'library' | 'reader'",
    },
  },
  singularize: false,
  url: 'env(SQLITE_DB)',
} satisfies Config
