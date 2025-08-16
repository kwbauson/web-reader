import { Kysely, Selectable, Insertable, Updateable, CamelCasePlugin, CompiledQuery } from 'kysely'
import * as kysely from 'kysely'
import * as Schema from './db-schema'
import { BunSqliteDialect } from 'kysely-bun-sqlite'
import { Database } from 'bun:sqlite'
import { Readability } from '@mozilla/readability'
import { JSDOM } from 'jsdom'
import DOMPurify from 'dompurify'
import { createJsonRoutes, Identity } from './utils'

const db = new Kysely<Schema.DB>({
  dialect: new BunSqliteDialect({
    database: new Database(process.env.SQLITE_DB),
    onCreateConnection: async connection => {
      await connection.executeQuery(CompiledQuery.raw('pragma journal_mode = wal'))
      await connection.executeQuery(CompiledQuery.raw('pragma foreign_keys = on'))
    },
  }),
  plugins: [new CamelCasePlugin()],
})

export type Settings = Selectable<Schema.Settings>

// TODO do i need chapters, but idk i don't know if i want to store stuff cause copyright
export type Book = Selectable<Schema.Books>
export type InsertableBook = Insertable<Schema.Books>
export type SimpleBook = Pick<Book, (typeof simpleBookFields)[number]>

const simpleBookFields = ['id', 'title', 'url', 'timestamp'] satisfies (keyof Book)[]

export const routes = createJsonRoutes({
  '/api/books': {
    GET: () =>
      db.selectFrom('books').orderBy('timestamp', 'desc').select(simpleBookFields).execute(),
    POST: async (_, body: { url: string } | { title: string; content: string }) => {
      let bookValues: InsertableBook
      const timestamp = new Date().getTime()
      const location = 0
      if ('url' in body) {
        bookValues = { ...(await fetchBookData(body.url)), timestamp, location }
      } else {
        bookValues = { ...body, timestamp, location }
      }
      return db
        .insertInto('books')
        .values(bookValues)
        .returning(simpleBookFields) // FIXME this might bug out cause non-alias
        .executeTakeFirstOrThrow()
    },
  },
  '/api/books/:id': {
    GET: req => db.selectFrom('books').where('id', '=', parseId(req)).getSingle(),
    PATCH: async (req, body: Updateable<Book>) => {
      const id = parseId(req)
      let bookValues: Updateable<Book>
      if ('url' in body && body.url) {
        bookValues = await fetchBookData(body.url)
      } else {
        bookValues = { ...body, timestamp: new Date().getTime() }
      }
      return await db
        .updateTable('books')
        .where('id', '=', id)
        .set(bookValues)
        .returning(simpleBookFields)
        .executeTakeFirstOrThrow()
    },
    DELETE: req =>
      db
        .deleteFrom('books')
        .where('id', '=', parseId(req))
        .returning(simpleBookFields)
        .executeTakeFirstOrThrow(),
  },
  '/api/settings': {
    GET: () => db.selectFrom('settings').getSingle(),
    PUT: (_, settings: Settings) => db.updateTable('settings').set(settings).getSingle(),
  },
})

export interface Routes extends Identity<typeof routes> {}

type QueryBuilder<DB, UT extends keyof DB, TB extends keyof DB, O> =
  | kysely.SelectQueryBuilder<DB, TB, O>
  | kysely.InsertQueryBuilder<DB, TB, O>
  | kysely.UpdateQueryBuilder<DB, UT, TB, O>
  | kysely.DeleteQueryBuilder<DB, TB, O>

function getMany<DB, UT extends keyof DB, TB extends keyof DB, O>(
  builder: QueryBuilder<DB, UT, TB, O>,
) {
  const executable = 'selectAll' in builder ? builder.selectAll() : builder.returningAll()
  return executable.execute() as Promise<Selectable<DB[TB]>[]>
}

function getSingle<DB, UT extends keyof DB, TB extends keyof DB, O>(
  builder: QueryBuilder<DB, UT, TB, O>,
) {
  const executable = 'selectAll' in builder ? builder.selectAll() : builder.returningAll()
  return executable.executeTakeFirstOrThrow() as Promise<Selectable<DB[TB]>>
}

interface QueryBuilderExtensions<DB, UT extends keyof DB, TB extends keyof DB, O> {
  getMany(): ReturnType<typeof getMany<DB, UT, TB, O>>
  getSingle(): ReturnType<typeof getSingle<DB, UT, TB, O>>
}

declare module 'kysely' {
  interface SelectQueryBuilder<DB, TB extends keyof DB, O>
    extends QueryBuilderExtensions<DB, TB, TB, O> {}
  interface InsertQueryBuilder<DB, TB extends keyof DB, O>
    extends QueryBuilderExtensions<DB, TB, TB, O> {}
  interface UpdateQueryBuilder<DB, UT extends keyof DB, TB extends keyof DB, O>
    extends QueryBuilderExtensions<DB, UT, TB, O> {}
  interface DeleteQueryBuilder<DB, TB extends keyof DB, O>
    extends QueryBuilderExtensions<DB, TB, TB, O> {}
}

const queryBuilderInstances = [
  db.selectFrom('' as any),
  db.insertInto('' as any),
  db.updateTable('' as any),
  db.deleteFrom('' as any),
]

function extendBuilders<K extends keyof QueryBuilder<any, any, any, any>>(
  key: K,
  fn: (
    builder: QueryBuilder<any, any, any, any>,
    ...args: any
  ) => ReturnType<QueryBuilder<any, any, any, any>[K]>,
) {
  for (const instance of queryBuilderInstances) {
    const prototype = instance.constructor.prototype
    prototype[key] = function (...args: any) {
      return fn(this, ...args)
    }
  }
}

extendBuilders('getMany', getMany)
extendBuilders('getSingle', getSingle)

const purifyDOM = new JSDOM('')
const purify = DOMPurify(purifyDOM.window)

async function fetchDOM(url: string) {
  return new JSDOM(await (await fetch(url)).text(), { url })
}

type BookData = Omit<Insertable<Book>, 'id' | 'location' | 'timestamp'>
async function fetchBookData(url: string, isCurrent = true): Promise<BookData> {
  const dom = await fetchDOM(url)
  for (const elem of dom.window.document.body.getElementsByTagName('*')) {
    if (dom.window.getComputedStyle(elem).display === 'none') {
      elem.remove()
    }
  }
  const linkElems = [...dom.window.document.getElementsByTagName('a')]
  const prev = isCurrent
    ? await whenExists(findLinkByRegex(linkElems, prevRegexes), url => fetchBookData(url, false))
    : undefined
  const next = isCurrent
    ? await whenExists(findLinkByRegex(linkElems, nextRegexes), url => fetchBookData(url, false))
    : undefined
  const article = createArticle(dom)
  const title = article.title ?? dom.window.document.title ?? 'Untitled'
  const content = article.content
  return {
    url,
    title,
    content,
    prevUrl: prev?.url ?? null,
    prevTitle: prev?.title ?? null,
    prevContent: prev?.content ?? null,
    nextUrl: next?.url ?? null,
    nextTitle: next?.title ?? null,
    nextContent: next?.content ?? null,
  }
}

function whenExists<T, U>(value: T | undefined | null, fn: (value: T) => U): U | undefined {
  if (typeof value !== 'undefined' && value !== null) {
    return fn(value)
  }
}

function createArticle(dom: JSDOM) {
  const reader = new Readability(dom.window.document)
  const result = reader.parse()
  if (!result?.content) {
    throw 'Readability did not return content'
  }
  const content = purify.sanitize(result.content)
  return { ...result, content }
}

function parseId(req: { params: { id: string } }) {
  return parseInt(req.params.id, 10)
}

// adapted from qute://settings
const prevRegexes = [
  '\\bprev(ious)?\\b',
  '\\bback\\b',
  '\\bolder\\b',
  '\\b[<\u2190\u226a]\\b',
  '\\b(<<|\u00ab)\\b',
]

const nextRegexes = [
  '\\bnext\\b',
  '\\bmore\\b',
  '\\bnewer\\b',
  '\\b[>\u2192\u226b]\\b',
  '\\b(>>|\u00bb)\\b',
  '\\bcontinue\\b',
]

function findLinkByRegex(elems: HTMLAnchorElement[], regexes: string[]) {
  for (const elem of elems) {
    for (const regex of regexes) {
      if (elem.textContent.match(new RegExp(regex, 'i'))) {
        return elem.href
      }
    }
  }
}
