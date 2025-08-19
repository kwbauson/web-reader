import { action, runInAction } from 'mobx'
import { useRef, useEffect, ReactNode } from 'react'
import { observer } from 'mobx-react-lite'
import type { Store, AppState, LibraryState, ReaderState, SimpleBook } from './state'

export const App = observer(({ store }: { store: Store }) =>
  store.app
    .flatMap(app =>
      app.page.map(page =>
        page.match({
          library: library => <Library {...{ app, library }} />,
          reader: reader => <Reader {...{ app, reader }} />,
        }),
      ),
    )
    .fromSome(<div>Loading data...</div>),
)

type AppStateProps = {
  app: AppState
}

type LibraryProps = AppStateProps & {
  library: LibraryState
}

const Library = observer(({ app, library }: LibraryProps) => (
  <div>
    <NewBook library={library} />
    <Row inline>
      <em>
        {library.books.length} books{app.busy > 0 && ', busy'}
      </em>
      <button onClick={library.refreshAllBooks}>Refresh All Books</button>
    </Row>
    <div>
      {library.books.map((book, i) => (
        <div key={book.id}>
          <Line thickness={i === 0 ? 3 : 1} />
          <LibraryItem {...{ app, library, book }} />
        </div>
      ))}
    </div>
  </div>
))

const NewBook = observer(({ library }: { library: LibraryState }) => (
  <div>
    <strong>New Book:</strong>
    <br />
    <label>
      URL:
      <input
        value={library.newBook.url}
        onChange={action(ev => (library.newBook.url = ev.currentTarget.value))}
      />
    </label>
    <br />
    or
    <br />
    <label>
      Title:
      <input
        value={library.newBook.title}
        onChange={action(ev => (library.newBook.title = ev.currentTarget.value))}
      />
    </label>
    <br />
    <label>
      Content:
      <textarea
        value={library.newBook.content}
        onChange={action(ev => (library.newBook.content = ev.currentTarget.value))}
      />
    </label>
    <br />
    <button
      onClick={library.addNewBook}
      disabled={
        library.newBook.url === '' &&
        (library.newBook.title === '' || library.newBook.content === '')
      }
    >
      Add Book
    </button>
  </div>
))

type LibraryItemProps = LibraryProps & {
  book: SimpleBook
}

const LibraryItem = observer(({ app, library, book }: LibraryItemProps) => (
  <div>
    <div>{book.title}</div>
    <Row inline gap={20}>
      <em>
        Location {book.location} / {book.length}
      </em>
      <button onClick={() => app.gotoReader(book.id)}>Read</button>
      {book.url && <button onClick={() => library.refreshBook(book)}>Refresh</button>}
      <button onClick={() => library.deleteBook(book.id)}>Delete</button>
      {book.url && <a href={book.url}>Link</a>}
    </Row>
  </div>
))

type ReaderProps = AppStateProps & {
  reader: ReaderState
}

const Reader = observer(({ app, reader }: ReaderProps) => {
  const statusRef = useRef<HTMLElement | null>(null)

  const handleClick = (ev: React.MouseEvent) => {
    ev.preventDefault()
    const x = ev.clientX
    const width = ev.currentTarget.clientWidth
    if (ev.clientY < 100) {
      app.gotoLibrary()
    } else if (x < width / 5) {
      reader.previousPage()
    } else {
      reader.nextPage()
    }
  }

  useEffect(() => {
    runInAction(() => (reader.statusElem = statusRef.current!))
    reader.firstScroll()
  })

  const content = (
    <div onClick={handleClick}>
      <div style={{ height: window.innerHeight * 2 }} />
      <div dangerouslySetInnerHTML={{ __html: reader.book.content }} />
      <div style={{ height: window.innerHeight * 2 }} />
    </div>
  )
  const status = (
    <div
      onClick={reader.gotoEnd}
      style={{
        position: 'fixed',
        bottom: 0,
        right: 0,
        width: '100%',
        textAlign: 'right',
        backgroundColor: 'white',
      }}
    >
      <div style={{ height: reader.statusPadding }} />
      <em ref={statusRef}>
        {app.busy > 0 && '(busy) '}
        {!reader.bookLoading &&
          reader.firstScrollCompleted &&
          typeof reader.nextPageWord === 'undefined' &&
          !reader.book.nextContent &&
          'End, '}
        Location {reader.book.location} / {reader.book.length}
        &nbsp;
      </em>
    </div>
  )

  return (
    <div>
      {content}
      {status}
    </div>
  )
})

type RowProps = {
  inline?: boolean
  gap?: number
  children: ReactNode[]
}
const Row = ({ inline, gap = 10, children }: RowProps) => (
  <div
    style={{
      display: inline ? 'inline-grid' : 'grid',
      gridTemplateColumns: `repeat(${children.length}, auto)`,
      columnGap: gap,
    }}
  >
    {children}
  </div>
)

const Line = ({ thickness = 1 }: { thickness?: number }) => (
  <hr style={{ background: 'black', height: thickness - 1 }} />
)
