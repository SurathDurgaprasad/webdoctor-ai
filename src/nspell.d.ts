declare module 'nspell' {
  interface NSpell { correct(word: string): boolean; suggest(word: string): string[] }
  export default function nspell(dict: { aff: Buffer | string; dic: Buffer | string }): NSpell;
}
