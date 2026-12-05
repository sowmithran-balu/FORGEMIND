declare module 'emmet' {
  export interface ExtractOptions {
    type?: 'markup' | 'stylesheet';
    lookAhead?: boolean;
  }
  export interface ExtractedAbbreviation {
    abbreviation: string;
    start: number;
    end: number;
  }
  export interface UserConfig {
    syntax?: string;
    type?: 'markup' | 'stylesheet';
    options?: Record<string, unknown>;
  }
  export function extract(
    line: string,
    pos?: number,
    options?: ExtractOptions
  ): ExtractedAbbreviation | undefined;
  export default function expandAbbreviation(abbr: string, config?: UserConfig): string;
}
