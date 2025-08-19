import type { RouterTypes, BunRequest } from 'bun'

// generic

export type Identity<T> = T

export type Fn<A, B> = (...args: [A]) => B

export type EnumKeyValue<A extends object = any> = {
  [K in keyof A]: { key: K; value: A[K] }
}[keyof A]

export type EnumArgs<A extends object> = EnumKeyValue<A> extends infer T
  ? T extends EnumKeyValue<A>
    ? [T['key'], T['value']]
    : never
  : never

export class Enum<A extends object> {
  private keyValue: EnumKeyValue<A>

  constructor(...args: EnumArgs<A>) {
    const [key, value] = args
    this.keyValue = { key, value } as EnumKeyValue<A>
  }

  match<B>(fns: { [K in keyof A]: Fn<A[K], B> }): B {
    const { key, value } = this.keyValue
    return fns[key](value)
  }

  is<K extends keyof A>(key: K): this is Enum<Pick<A, K>> {
    return this.keyValue.key === key
  }

  get key() {
    return this.keyValue.key
  }

  get value() {
    return this.keyValue.value
  }
}

type OptionEnum<A> = {
  some: A
  none: null
}

export class Option<A> extends Enum<OptionEnum<A>> {
  static none = <A>() => new Option<A>('none', null)
  static some = <A>(a: A) => new Option<A>('some', a)

  map<B>(fn: Fn<A, B>): Option<B> {
    return this.match({
      none: () => Option.none(),
      some: x => Option.some(fn(x)),
    })
  }

  flatMap<B>(fn: Fn<A, Option<B>>): Option<B> {
    return this.map(fn).match({
      none: () => Option.none(),
      some: x => x,
    })
  }

  fromSome(ifNone: A): A {
    return this.match({
      none: () => ifNone,
      some: x => x,
    })
  }
}

// backend

export type JsonRouteHandler<P extends string, B = never, R = unknown> = (
  req: BunRequest<P>,
  body: B,
) => Promise<R>

export function createJsonRoutes<
  R extends {
    [K in keyof R]: {
      [M in keyof RouterTypes.RouteHandlerObject<K & string>]: JsonRouteHandler<K & string>
    }
  },
>(routes: R) {
  return routes
}

export function jsonRoutesToResponseRoutes<
  R extends {
    [K in keyof R]: {
      [M in keyof RouterTypes.RouteHandlerObject<K & string>]: JsonRouteHandler<K & string>
    }
  },
>(jsonRoutes: R): { [K in keyof R]: RouterTypes.RouteHandlerObject<K & string> } {
  const routeEntries = Object.entries(jsonRoutes).map(([path, methods]) => {
    const methodEntries = Object.entries(methods as any).map(([method, fn]) => {
      const handler = fn as JsonRouteHandler<string, any>
      return [
        method,
        async (req: BunRequest) => {
          const body = req.body === null ? null : await req.json()
          return Response.json((await handler(req, body)) ?? null)
        },
      ] as const
    })
    return [path, Object.fromEntries(methodEntries)]
  })
  return Object.fromEntries(routeEntries as any) as any
}

// api client

export async function fetchJson<T>(
  input: Parameters<typeof fetch>[0],
  init: Omit<RequestInit, 'body'> & { body?: unknown } = {},
): Promise<NoInfer<T>> {
  const realInit =
    typeof init.body !== 'undefined'
      ? { ...init, body: JSON.stringify(init.body) }
      : (init as RequestInit)
  const response = await fetch(input, realInit)
  const result = await response.json()
  return result
}

type Methods = keyof RouterTypes.RouteHandlerObject<string>

type FetchParamValue = string | number

type FetchParams<P extends string> = { [K in keyof BunRequest<P>['params']]: FetchParamValue }

type StripApiPrefix<T extends keyof any> = T extends `/api/${infer U}` ? U : never

export type MethodRoutes<R extends Record<string, unknown>> = {
  [M in Methods]: keyof R extends infer P
    ? P extends keyof R
      ? M extends keyof R[P]
        ? StripApiPrefix<P>
        : never
      : never
    : never
}

type GetKey<T, K> = K extends keyof T ? T[K] : never

type RouteSignature<
  R extends Record<string, unknown>,
  P extends StripApiPrefix<keyof R>,
  M extends Methods,
> = GetKey<GetKey<R, `/api/${P}`>, M> extends infer F
  ? F extends (...args: any) => any
    ? F
    : never
  : never

type RouteParameters<
  R extends Record<string, unknown>,
  P extends StripApiPrefix<keyof R>,
  M extends Methods,
> = [FetchParams<`/api/${P}`>, Parameters<RouteSignature<R, P, M>>[1]] extends [
  infer Params,
  infer Body,
]
  ? undefined extends Body // FIXME doesn't for optional body param
    ? {} extends Params
      ? []
      : [params: Params]
    : [params: Params, body: Body]
  : never

type RouteReturnType<
  R extends Record<string, unknown>,
  P extends StripApiPrefix<keyof R>,
  M extends Methods,
> = ReturnType<RouteSignature<R, P, M>>

export class ApiClient<R extends Record<string, unknown>> {
  private createMethodCaller<M extends Methods>(method: M) {
    type Caller = <P extends StripApiPrefix<keyof R>>(
      path: P,
      ...args: RouteParameters<R, P, M>
    ) => RouteReturnType<R, P, M>

    const caller = async (path: string, params?: object, body?: object) => {
      // this.onRequestStart?.() // FIXME downlevel compile
      // console.log('FINDME')
      if (this.onRequestStart) {
        this.onRequestStart()
      }
      let finalPath = path
      for (const key in params) {
        // something within this loop broke kindle, check this out if it breaks again
        const value = (params as any)[key].toString()
        const pattern = new RegExp(`:${key}\\b`)
        finalPath = finalPath.replace(pattern, value)
      }
      const result = await fetchJson(`/api/${finalPath}`, { method, body })
      if (this.onRequestFinish) {
        this.onRequestFinish()
      }
      return result
    }
    return caller as unknown as Caller
  }

  onRequestStart?: () => void
  onRequestFinish?: () => void

  get = this.createMethodCaller('GET')

  post = this.createMethodCaller('POST')

  put = this.createMethodCaller('PUT')

  delete = this.createMethodCaller('DELETE')

  patch = this.createMethodCaller('PATCH')

  head = this.createMethodCaller('HEAD')

  options = this.createMethodCaller('OPTIONS')
}
