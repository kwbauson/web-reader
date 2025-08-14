import { makeAutoObservable, runInAction } from 'mobx'
import { ApiClient, Enum, Option } from './utils'
import type { Routes, Book, BookDetail, Settings } from './backend'
export { Book, BookDetail, Settings }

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
    public books: Book[],
    public newBookUrl: string,
  ) {
    setup(this)
  }

  async refresh() {
    const books = await api.get('books')
    runInAction(() => (this.books = books))
  }

  async addNewBook() {
    await api.post('books', {}, { url: this.newBookUrl })
    runInAction(() => (this.newBookUrl = ''))
    await this.refresh()
  }

  async refreshBook(id: number) {
    await api.patch('books/:id', { id }, {})
    await this.refresh()
  }

  async deleteBook(id: number) {
    await api.delete('books/:id', { id })
    await this.refresh()
  }
}

export class ReaderState {
  scrollAmount = Math.floor(window.innerHeight * 0.95)

  title: string
  content: string
  hasScrolled = false

  constructor(public book: BookDetail) {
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
    const location = window.scrollY + amount
    this.scrollTo(location)
    const didScroll = oldScroll !== window.scrollY
    if (didScroll) {
      // FIXME location is based on window size
      api.patch('books/:id/location', { id: this.book.id }, { location })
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
    if (this.book.prev) {
      this.switchChapter(this.book.prev, false)
    }
  }

  nextChapter() {
    if (this.book.next) {
      this.switchChapter(this.book.next, true)
    }
  }

  private async switchChapter(target: NonNullable<BookDetail['next']>, start: boolean) {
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
      await api.patch('books/:id', { id: this.book.id }, { url: target.url, location })
      const book = await api.get('books/:id', { id: this.book.id })
      runInAction(() => (this.book = book))
    }, 0)
  }
}

export const store = new Store()
