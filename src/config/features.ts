/**
 * Build-time feature flags, read from Vite env vars (see .env.example).
 * Nothing secret belongs here: everything in import.meta.env is shipped inside the app.
 */

export type AuthBackend = 'local' | 'supabase';

function readAuthBackend(value: string | undefined): AuthBackend {
  return value === 'supabase' ? 'supabase' : 'local';
}

export const features = {
  /** Phase 1 = 'local' (guest profile). 'supabase' is enabled in milestone 9. */
  authBackend: readAuthBackend(import.meta.env.VITE_AUTH_BACKEND as string | undefined),
} as const;
