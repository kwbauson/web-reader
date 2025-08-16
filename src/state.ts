import { makeAutoObservable, runInAction } from 'mobx'
import { ApiClient, Enum, Option } from './utils'
import type { Routes, SimpleBook, Book, Settings } from './backend'
export { SimpleBook, Book, Settings }

function setup<T extends object>(target: T) {
  makeAutoObservable(target, undefined, { autoBind: true })
}

const api = new ApiClient<Routes>()

export class Store {
  app = Option.none<AppState>()

  constructor() {
    setup(this)
  }

  async loadApp() {
    const settings = await api.get('settings')
    let page: PageState
    if (settings.page === 'library') {
      page = await PageState.library()
    } else if (settings.page === 'reader' && settings.bookId !== null) {
      page = await PageState.reader(settings.bookId)
    }
    runInAction(() => {
      this.app = Option.some(new AppState(settings, Option.some(page)))
    })
  }
}

export class AppState {
  constructor(
    public settings: Settings,
    public page: Option<PageState>,
  ) {
    setup(this)
  }

  async saveSettings() {
    await api.put('settings', {}, this.settings)
  }

  async gotoLibrary() {
    const page = await PageState.library()
    runInAction(() => {
      this.page = Option.some(page)
      this.settings.page = 'library'
      this.settings.bookId = null
    })
    this.saveSettings()
  }

  async gotoReader(bookId: number) {
    const page = await PageState.reader(bookId)
    runInAction(() => {
      this.page = Option.some(page)
      this.settings.page = 'reader'
      this.settings.bookId = bookId
    })
    this.saveSettings()
  }
}

export class PageState extends Enum<{
  library: LibraryState
  reader: ReaderState
}> {
  static async library() {
    const books = await api.get('books')
    return new PageState('library', new LibraryState(books, ''))
  }

  static async reader(id: number) {
    const detail = await api.get('books/:id', { id })
    return new PageState('reader', new ReaderState(detail))
  }
}

export class LibraryState {
  constructor(
    public books: SimpleBook[],
    public newBookUrl?: string,
  ) {
    setup(this)
  }

  setNewBookUrl(url: string) {
    this.newBookUrl = url === '' ? undefined : url
  }

  async fetchBooks() {
    const books = await api.get('books')
    runInAction(() => (this.books = books))
  }

  async refreshAllBooks() {
    for (const book of this.books) {
      const { id, url } = book
      if (book.url) {
        // FIXME yikes performance
        await api.patch('books/:id', { id }, { url })
      }
    }
  }

  async addNewBook() {
    const body: Parameters<typeof api.post<'books'>>[2] = this.newBookUrl
      ? { url: this.newBookUrl }
      : { title: '', content: '' } // FIXME TODO
    await api.post('books', {}, body)
    runInAction(() => (this.newBookUrl = ''))
    await this.fetchBooks()
  }

  async refreshBook(book: SimpleBook) {
    const { id, url } = book
    if (url) {
      await api.patch('books/:id', { id }, { url })
      await this.fetchBooks()
    }
  }

  async deleteBook(id: number) {
    await api.delete('books/:id', { id })
    await this.fetchBooks()
  }
}

export class ReaderState {
  scrollAmount = Math.floor(window.innerHeight * 0.95)

  title: string
  content: string
  hasScrolled = false

  constructor(public book: Book) {
    setup(this)
    this.title = book.title
    this.content = book.content
  }

  scrollTo(location: number) {
    window.scrollTo({
      top: location,
      behavior: 'instant',
    })
  }

  scrollBy(amount: number) {
    const oldScroll = window.scrollY
    // FIXME location is based on window size
    const location = window.scrollY + amount
    this.scrollTo(location)
    const didScroll = oldScroll !== window.scrollY
    if (didScroll) {
      api.patch('books/:id', { id: this.book.id }, { location })
    }
    return didScroll
  }

  firstScroll() {
    this.scrollTo(this.book.location)
    this.hasScrolled = true
  }

  previousPage() {
    const didScroll = this.scrollBy(-this.scrollAmount)
    if (!didScroll) {
      this.previousChapter()
    }
  }

  nextPage() {
    const didScroll = this.scrollBy(this.scrollAmount)
    if (!didScroll) {
      this.nextChapter()
    }
  }

  previousChapter() {
    if (this.book.prevTitle && this.book.prevContent) {
      this.switchChapter(
        {
          title: this.book.prevTitle,
          content: this.book.prevContent,
          url: this.book.prevUrl,
        },
        false,
      )
    }
  }

  nextChapter() {
    if (this.book.nextTitle && this.book.nextContent) {
      this.switchChapter(
        {
          title: this.book.nextTitle,
          content: this.book.nextContent,
          url: this.book.nextUrl,
        },
        true,
      )
    }
  }

  private async switchChapter(
    target: { content: string; title: string; url: string | null },
    start: boolean,
  ) {
    this.title = target.title
    this.content = target.content
    // FIXME async is too slow for all state swapping
    // state juggling seems gross, maybe mobx flows could help?
    setTimeout(async () => {
      // delay to allow rendering for new height
      // TODO adjust height to align with pages
      let location: number
      if (start) {
        location = 0
      } else {
        location = document.body.clientHeight
      }
      this.scrollTo(location)
      // TODO this patch doesn't go next without url
      await api.patch('books/:id', { id: this.book.id }, { url: target.url, location })
      const book = await api.get('books/:id', { id: this.book.id })
      runInAction(() => (this.book = book))
    }, 0)
  }
}

export const store = new Store()
