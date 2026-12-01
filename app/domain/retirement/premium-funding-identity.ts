import { canonicalJson } from "../case/recovery-hash";

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/** Use only for independently identified facts or references, never for a
 * cashflow execution order or a positional allocation vector. */
export function unorderedFundingFacts<T>(values: readonly T[], key: (value: T) => string = canonicalJson): T[] {
  return values.map(value => ({ value, key: key(value) }))
    .sort((a, b) => compare(a.key, b.key)).map(item => item.value);
}
