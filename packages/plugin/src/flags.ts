/** Format a long CLI option, omitting absent values and preserving zero and empty strings. */
export function flag(name: string, value: string | number | undefined): string | undefined {
  return value === undefined ? undefined : `--${name}=${value}`
}

interface BooleanFlagOptions {
  negatable?: boolean
}

/** Format an enabled flag, with an explicit --no-name form for negatable options. */
export function booleanFlag(name: string, value: boolean | undefined, { negatable = false }: BooleanFlagOptions = {}): string | undefined {
  if (value === true) {
    return `--${name}`
  }

  return value === false && negatable ? `--no-${name}` : undefined
}

/** Drop absent and disabled arguments while preserving empty string arguments. */
export function commandArgs(...args: (string | false | undefined)[]): string[] {
  return args.filter(arg => typeof arg === 'string')
}
