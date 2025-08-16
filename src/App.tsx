import { useRef, ReactNode } from 'react'
import { action } from 'mobx'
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
    <div>
      <span>New book URL:</span>
      <input
        type="text"
        value={library.newBookUrl}
        onChange={ev => library.setNewBookUrl(ev.currentTarget.value)}
      />
      <button onClick={library.addNewBook}>Add Book</button>
    </div>
    <Row inline>
      <em>{library.books.length} books</em>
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

type LibraryItemProps = LibraryProps & {
  book: SimpleBook
}

const LibraryItem = observer(({ app, library, book }: LibraryItemProps) => (
  <div>
    <div>{book.title}</div>
    <Row inline gap={20}>
      <em>status</em>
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
  const ref = useRef<HTMLDivElement | null>(null)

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

  if (!reader.hasScrolled && ref.current) {
    reader.firstScroll()
  }

  return (
    <div onClick={handleClick}>
      <h3>{reader.title}</h3>
      <div className="content" ref={ref} dangerouslySetInnerHTML={{ __html: reader.content }} />
      <div className="padding" />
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
