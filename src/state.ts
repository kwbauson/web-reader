import { makeAutoObservable, runInAction, action } from 'mobx'
import { ApiClient, Enum, Option } from './utils'
import type { Routes, SimpleBook, Book, Settings } from './backend'
export { SimpleBook, Book, Settings }

function setup<T extends object>(target: T) {
  makeAutoObservable(target, undefined, { autoBind: true })
}

// FIXME api calls are racing, maybe i should use a queue?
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
  busy = 0

  constructor(
    public settings: Settings,
    public page: Option<PageState>,
  ) {
    setup(this)
    api.onRequestStart = action(() => this.busy++)
    api.onRequestFinish = action(() => this.busy--)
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
    document.body.style.overflow = ''
    return new PageState('library', new LibraryState(books))
  }

  static async reader(id: number) {
    const detail = await api.get('books/:id', { id })
    document.body.style.overflow = 'hidden'
    return new PageState('reader', new ReaderState(detail))
  }
}

export class LibraryState {
  constructor(public books: SimpleBook[]) {
    setup(this)
  }

  newBook: {
    url: string
    title: string
    content: string
  } = { url: '', title: '', content: '' }

  async fetchBooks() {
    const books = await api.get('books')
    runInAction(() => (this.books = books))
  }

  async refreshAllBooks() {
    for (const book of this.books) {
      if (book.url) {
        // FIXME yikes performance maybe move to backend
        await api.post('books/:id/refresh', { id: book.id })
      }
    }
    await this.fetchBooks()
  }

  async addNewBook() {
    if (this.newBook.url !== '') {
      await api.post('books', {}, { url: this.newBook.url })
    } else {
      await api.post('books', {}, { title: this.newBook.title, content: this.newBook.content })
    }
    runInAction(() => (this.newBook = { url: '', title: '', content: '' }))
    await this.fetchBooks()
  }

  async refreshBook(book: SimpleBook) {
    const { id, url } = book
    if (url) {
      await api.post('books/:id/refresh', { id })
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

  firstScrollRan = false
  firstScrollCompleted = false
  statusElem?: HTMLElement
  statusPadding = 0
  prevPageWord?: number
  nextPageWord?: number
  bookLoading = false

  constructor(public book: Book) {
    setup(this)
  }

  async scrollToLocation(location: number, update = true, first = false) {
    // TODO buffer prev/next page locations in the background
    // TODO assign statusPadding
    let elem: HTMLElement | undefined
    for (let i = 0; i < 10; i++) {
      elem = this.getWordElem(location)
      if (elem) {
        break
      } else {
        await this.delay(10)
      }
    }
    if (!elem) {
      throw `could not find word element ${location}`
    }
    if (elem) {
      runInAction(() => (this.book.location = location))
      const elemRect = elem.getBoundingClientRect()
      window.scrollBy({
        top: elemRect.top,
        behavior: 'instant',
      })
      if (first) {
        await this.nextFrame()
      } else {
        await this.delay()
      }
      runInAction(() => {
        this.prevPageWord = this.findPrevPageWord()
        this.nextPageWord = this.findNextPageWord()
        if (this.nextPageWord) {
          const nextElem = this.getWordElem(this.nextPageWord)
          const nextRect = nextElem.getBoundingClientRect()
          const statusRect = this.statusElem!.getBoundingClientRect()
          this.statusPadding = Math.max(0, statusRect.top - nextRect.top)
        }
      })
      if (update) {
        await api.patch('books/:id', { id: this.book.id }, { location })
      }
    } else if (location !== 0) {
      await this.scrollToLocation(0)
    }
  }

  async firstScroll() {
    this.firstScrollRan = true
    await this.scrollToLocation(this.book.location, false, true)
    runInAction(() => (this.firstScrollCompleted = true))
  }

  async previousPage() {
    if (typeof this.prevPageWord !== 'undefined') {
      await this.scrollToLocation(this.prevPageWord)
    } else if (this.book.prevContent) {
      await this.prevChapter()
    }
  }

  async nextPage() {
    if (typeof this.nextPageWord !== 'undefined') {
      await this.scrollToLocation(this.nextPageWord)
    } else if (this.book.nextContent) {
      await this.nextChapter()
    }
  }

  async prevChapter() {
    if (this.book.prevContent && this.book.prevLength) {
      await this.switchChapter('prev', {
        content: this.book.prevContent,
        length: this.book.prevLength,
      })
    }
  }

  async nextChapter() {
    if (this.book.nextContent && this.book.nextLength) {
      await this.switchChapter('next', {
        content: this.book.nextContent,
        length: this.book.nextLength,
      })
    }
  }

  private async switchChapter(target: 'prev' | 'next', data: { content: string; length: number }) {
    this.book.content = data.content
    this.book.length = data.length
    this.bookLoading = true
    const location = target === 'prev' && data.length ? this.getLastPageWord(data.length) : 0
    await this.scrollToLocation(location, false)
    await this.delay()
    const book = await api.post(`books/:id/${target}_chapter`, { id: this.book.id })
    runInAction(() => {
      this.bookLoading = false
      if (book) {
        this.book = book
      }
    })
  }

  findPrevPageWord() {
    if (!this.statusElem) return
    const currentElem = this.getWordElem(this.book.location)
    const statusRect = this.statusElem.getBoundingClientRect()
    const currentRect = currentElem.getBoundingClientRect()
    const height = statusRect.top - currentRect.top
    const upperBound = currentRect.top - height
    for (let i = this.book.location; i >= 0; i--) {
      const elem = this.getWordElem(i)
      const rect = elem.getBoundingClientRect()
      if (rect.bottom < upperBound) {
        return i + 1
      }
    }
    if (this.book.location > 0) {
      return 0
    }
  }

  findNextPageWord() {
    if (!this.statusElem) return
    const statusRect = this.statusElem.getBoundingClientRect()
    const lowerBound = statusRect.top
    for (let i = this.book.location; i <= this.book.length; i++) {
      const elem = this.getWordElem(i)
      const rect = elem.getBoundingClientRect()
      if (rect.bottom > lowerBound) {
        return i
      }
    }
  }

  getLastPageWord(location?: number) {
    if (typeof location === 'undefined') {
      location = this.book.length
    }
    return location
  }

  async gotoEnd() {
    await this.scrollToLocation(this.getLastPageWord())
  }

  getWordElem(location: number) {
    return document.getElementById(`word_${location}`)!
  }

  private async delay(amount: number = 100) {
    await this.nextFrame()
    return new Promise<void>(resolve => {
      setTimeout(() => resolve(), amount)
    })
  }

  private async nextFrame() {
    return new Promise<void>(resolve => {
      requestAnimationFrame(() => resolve())
    })
  }
}

export const store = new Store()
