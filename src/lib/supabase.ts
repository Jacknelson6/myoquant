import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { versionedCloudFetch } from './cloud-version'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

function createSafeClient(): SupabaseClient {
  if (!supabaseUrl || !supabaseAnonKey) {
    console.warn('Supabase env vars missing — auth will not work')
    // Return a dummy client that won't crash but won't connect
    return createClient('https://placeholder.supabase.co', 'placeholder-key')
  }
  return createClient(supabaseUrl, supabaseAnonKey, { global: { fetch: versionedCloudFetch } })
}

export const supabase = createSafeClient()
export const isSupabaseConfigured = !!(supabaseUrl && supabaseAnonKey)
