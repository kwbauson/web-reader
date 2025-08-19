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

const simpleBookFields = [
  'id',
  'title',
  'url',
  'timestamp',
  'location',
  'length',
] satisfies (keyof Book)[]

export const routes = createJsonRoutes({
  '/api/books': {
    GET: () =>
      db.selectFrom('books').orderBy('timestamp', 'desc').select(simpleBookFields).execute(),
    POST: async (_, body: { url: string } | { title: string; content: string }) => {
      const bookValues =
        'url' in body
          ? await fetchBookValues(body.url)
          : {
              ...body,
              timestamp: new Date().getTime(),
              location: 0,
              length: 0,
            }
      if (!('url' in body)) {
        const html = body.content
          .split(new RegExp(/\n{2,}|(?:\r\n){2,}/))
          .map(p => `<p>${p}</p>`)
          .join('')
        const [content, length] = makeHtmlWords(body.title, html)
        bookValues.content = content
        bookValues.length = length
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
    PATCH: (req, body: Updateable<Book>) =>
      db
        .updateTable('books')
        .where('id', '=', parseId(req))
        .set({ ...body, timestamp: new Date().getTime() })
        .returning(simpleBookFields)
        .executeTakeFirstOrThrow(),
    DELETE: req =>
      db
        .deleteFrom('books')
        .where('id', '=', parseId(req))
        .returning(simpleBookFields)
        .executeTakeFirstOrThrow(),
  },
  '/api/books/:id/refresh': {
    POST: async req => {
      const book = await db.selectFrom('books').where('id', '=', parseId(req)).getSingle()
      if (!book.url) return
      const bookData = await fetchBookData(book.url)
      return db
        .updateTable('books')
        .where('id', '=', book.id)
        .set({ ...bookData, timestamp: new Date().getTime() })
        .returning(simpleBookFields)
        .executeTakeFirstOrThrow()
    },
  },
  '/api/books/:id/prev_chapter': {
    POST: req => switchBookChapter('prev', parseId(req)),
  },
  '/api/books/:id/next_chapter': {
    POST: req => switchBookChapter('next', parseId(req)),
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

async function fetchBookValues(url: string) {
  const timestamp = new Date().getTime()
  const location = 0
  return {
    ...(await fetchBookData(url)),
    timestamp,
    location,
  }
}

type BookValues = Awaited<ReturnType<typeof fetchBookValues>>

async function switchBookChapter(target: 'prev' | 'next', id: number) {
  const book = await db
    .selectFrom('books')
    .where('id', '=', id)
    .selectAll()
    .executeTakeFirstOrThrow()
  let newBookValues: undefined | BookValues = undefined
  if (target === 'prev' && book.prevUrl) {
    newBookValues = await fetchBookValues(book.prevUrl)
    newBookValues.location = newBookValues.length
  } else if (target === 'next' && book.nextUrl) {
    newBookValues = await fetchBookValues(book.nextUrl)
  }
  if (newBookValues) {
    return await db
      .updateTable('books')
      .where('id', '=', id)
      .set({ ...newBookValues, timestamp: new Date().getTime() })
      .returningAll()
      .executeTakeFirstOrThrow()
  }
}

type BookData = Omit<Insertable<Book>, 'id' | 'location' | 'timestamp'>
async function fetchBookData(url: string, isCurrent = true): Promise<BookData> {
  const dom = await fetchDOM(url)
  const elemWalker = dom.window.document.createTreeWalker(
    dom.window.document.body,
    dom.window.NodeFilter.SHOW_ELEMENT,
  )
  const hiddenElems: Element[] = []
  while (elemWalker.nextNode()) {
    const elem = elemWalker.currentNode as Element
    if (dom.window.getComputedStyle(elem).display === 'none') {
      hiddenElems.push(elem)
    }
  }
  for (const elem of hiddenElems) {
    elem.remove()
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
  const [content, length] = makeHtmlWords(title, article.content)
  return {
    url,
    title,
    content,
    length,
    prevUrl: prev?.url ?? null,
    prevTitle: prev?.title ?? null,
    prevContent: prev?.content ?? null,
    prevLength: prev?.length ?? 0,
    nextUrl: next?.url ?? null,
    nextTitle: next?.title ?? null,
    nextContent: next?.content ?? null,
    nextLength: next?.length ?? null,
  }
}

function makeHtmlWords(title: string, html: string) {
  const contentDom = new JSDOM(html)
  const titleElem = contentDom.window.document.createElement('h3')
  titleElem.textContent = title
  if (contentDom.window.document.body.firstChild) {
    contentDom.window.document.body.insertBefore(
      titleElem,
      contentDom.window.document.body.firstChild,
    )
  } else {
    contentDom.window.document.body.appendChild(titleElem)
  }
  const textWalker = contentDom.window.document.createTreeWalker(
    contentDom.window.document.body,
    contentDom.window.NodeFilter.SHOW_TEXT,
  )
  let wordIndex = 0
  let lastWordWithContent = 0
  const textNodes: Text[] = []
  while (textWalker.nextNode()) {
    textNodes.push(textWalker.currentNode as Text)
  }
  for (const text of textNodes) {
    const words = text.textContent.split(new RegExp(/\s+/))
    const wordNodes: Node[] = words.map((word, i) => {
      const elem = contentDom.window.document.createElement('span')
      elem.id = `word_${wordIndex}`
      if (word !== '') {
        lastWordWithContent = wordIndex
      }
      wordIndex++
      elem.textContent = i === 0 ? word : ' ' + word
      return elem
    })
    text.replaceWith(...wordNodes)
  }

  const content = contentDom.window.document.body.innerHTML
  return [content, lastWordWithContent] as const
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
