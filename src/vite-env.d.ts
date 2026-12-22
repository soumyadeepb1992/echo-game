/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Set by CI, e.g. "debug-42-<sha>"; shown in the diagnostics overlay. */
  readonly VITE_BUILD_ID?: string;
  /** "local" (Phase 1) or "supabase" (milestone 9). */
  readonly VITE_AUTH_BACKEND?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
