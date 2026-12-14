type ServerResult<T> = T extends Promise<infer TResolved>
  ? Promise<ServerResult<TResolved>>
  : T extends (...args: never[]) => unknown
    ? never
    : T extends ReadonlyArray<infer TItem>
      ? ServerResult<TItem>[]
      : T extends Date | Uint8Array
        ? T
        : T extends object
          ? { [K in keyof T]: ServerResult<T[K]> }
          : T extends string | number | boolean | null | undefined
            ? T
            : never

export function asServerResult<T>(value: T): ServerResult<T> {
  return value as ServerResult<T>
}
