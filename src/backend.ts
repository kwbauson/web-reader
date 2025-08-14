import { Kysely, Selectable, Insertable, CamelCasePlugin, CompiledQuery } from 'kysely'
import * as kysely from 'kysely'
import * as Schema from './db-schema'
import { BunSqliteDialect } from 'kysely-bun-sqlite'
import { Database } from 'bun:sqlite'
import { Readability } from '@mozilla/readability'
import { JSDOM } from 'jsdom'
import DOMPurify from 'dompurify'
import { createJsonRoutes } from './utils'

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

export type Book = Selectable<Schema.Books>
export type InsertableBook = Insertable<Schema.Books>
export type Settings = Selectable<Schema.Settings>

export type BookDetail = Book & {
  content: string
  prev?: PrevNext
  next?: PrevNext
}

type PrevNext = {
  title: string
  url: string
  content: string
}

export const routes = createJsonRoutes({
  '/api/books': {
    GET: () => db.selectFrom('books').orderBy('timestamp', 'desc').getMany(),
    POST: async (_, body: { url: string }) =>
      db
        .insertInto('books')
        .values({ ...(await fetchBookData(body.url)).book, location: 0 })
        .getSingle(),
  },
  '/api/books/:id': {
    GET: req => fetchBookDetail(parseId(req)),
    PATCH: async (req, patch: Partial<InsertableBook>) =>
      (await refreshBook(parseId(req), patch)).book,
    DELETE: req => db.deleteFrom('books').where('id', '=', parseId(req)).getSingle(),
  },
  '/api/books/:id/location': {
    PATCH: (req, body: { location: number }) =>
      db
        .updateTable('books')
        .where('id', '=', parseId(req))
        .set(body)
        .returning(['id as id', 'location as location'])
        .executeTakeFirstOrThrow(),
  },
  '/api/settings': {
    GET: () => db.selectFrom('settings').getSingle(),
    PUT: (_, settings: Settings) => db.updateTable('settings').set(settings).getSingle(),
  },
})

type RoutesType = typeof routes
export interface Routes extends RoutesType {}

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

async function fetchBookData(url: string) {
  const dom = await fetchDOM(url)
  for (const elem of dom.window.document.body.getElementsByTagName('*')) {
    if (dom.window.getComputedStyle(elem).display === 'none') {
      elem.remove()
    }
  }
  const title = dom.window.document.title === '' ? 'Untitled' : dom.window.document.title
  const book = { url, title, timestamp: Date() }
  return { book, dom }
}

async function refreshBook(id: number, patch?: Partial<InsertableBook>) {
  const oldBook = await db.selectFrom('books').where('id', '=', id).getSingle()
  const data = await fetchBookData(patch?.url ?? oldBook.url)
  const book = await db
    .updateTable('books')
    .where('id', '=', id)
    .set({ ...data.book, ...patch })
    .getSingle()
  return { book, dom: data.dom }
}

async function fetchBookDetail(id: number): Promise<BookDetail> {
  const { book, dom } = await refreshBook(id)
  const linkElems = [...dom.window.document.getElementsByTagName('a')]
  const article = createArticle(dom)
  const prevLink = findLinkByRegex(linkElems, prevRegexes)
  const nextLink = findLinkByRegex(linkElems, nextRegexes)
  const bookDetail: BookDetail = {
    ...book,
    title: article.title ?? book.title,
    content: article.content,
    prev: await tryFetchPrevNext(prevLink),
    next: await tryFetchPrevNext(nextLink),
  }
  return bookDetail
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

async function tryFetchPrevNext(url?: string): Promise<PrevNext | undefined> {
  if (url) {
    const { book, dom } = await fetchBookData(url)
    const article = createArticle(dom)
    return { url, title: article.title ?? book.title, content: article.content }
  }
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
