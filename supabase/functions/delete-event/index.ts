// deno-lint-ignore-file no-import-prefix
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';

const apiUrl = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const webOrigin = new URL(Deno.env.get('EVENT_WEB_URL') || 'https://event.abuklik.lt').origin;
const cleanupEndpoint = new URL('/functions/v1/delete-event', apiUrl).href;
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const authOptions = { persistSession: false, autoRefreshToken: false };
const admin = createClient(apiUrl, serviceKey, { auth: authOptions });

async function removePhotos(campId: string, key: string) {
  const params = { p_camp_id: campId, p_cleanup_key: key };
  const { data: paths, error: batchError } = await admin.rpc('camp_photo_cleanup_batch', params);
  if (batchError) throw batchError;
  if (paths === null) return null;
  if (paths.length) {
    const { error } = await admin.storage.from('activity-photos').remove(paths);
    if (error) throw error;
  }
  const { data: complete, error } = await admin.rpc('finish_camp_photo_cleanup', params);
  if (error) throw error;
  return complete === true;
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin');
  const headers = {
    'Access-Control-Allow-Origin': webOrigin,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
  };
  const json = (body: object, status = 200) => Response.json(body, { status, headers });
  if (origin && origin !== webOrigin) return json({}, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return json({}, 405);

  const input = await request.json().catch(() => null);
  const campId: unknown = input?.campId;
  if (typeof campId !== 'string' || !uuid.test(campId)) return json({}, 400);

  // Only a private queue entry can authorize the scheduled photo cleanup.
  const cleanupKey = request.headers.get('x-camp-cleanup-key');
  if (cleanupKey) {
    if (!uuid.test(cleanupKey)) return json({}, 403);
    try {
      const complete = await removePhotos(campId, cleanupKey);
      return complete === null ? json({}, 404) : json({ complete });
    } catch {
      return json({}, 503);
    }
  }

  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return json({ message: 'Pirmiausia prisijunkite.' }, 401);
  const client = createClient(apiUrl, anonKey, { auth: authOptions });
  const { data: { user }, error: authError } = await client.auth.getUser(authorization.slice(7));
  if (authError || !user) return json({ message: 'Pirmiausia prisijunkite.' }, 401);
  const name: unknown = input?.name;
  if (typeof name !== 'string') return json({ message: 'Įrašykite renginio pavadinimą.' }, 400);

  const { data: key, error } = await admin.rpc('delete_camp', {
    p_camp_id: campId,
    p_name: name,
    p_organizer_id: user.id,
    p_cleanup_endpoint: cleanupEndpoint,
  });
  if (error) {
    return error.code === 'P0001'
      ? json({ message: error.message }, 409)
      : json({ message: 'Nepavyko ištrinti renginio. Atnaujinkite renginių sąrašą ir bandykite dar kartą.' }, 500);
  }

  if (!key) return json({ deleted: true });

  // The committed queue retries even if the client disconnects or Storage is temporarily unavailable.
  const clean = await removePhotos(campId, key).catch(() => false);
  return json({ deleted: true, photosPending: clean === false });
});
