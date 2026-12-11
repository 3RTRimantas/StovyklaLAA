// deno-lint-ignore no-import-prefix
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';

interface Invitation {
  invite_id: string;
  token: string;
  code: string;
  camp_name: string;
  already_sent: boolean;
}

type Delivery = { email: string; status: 'sent' | 'already_sent' | 'failed'; message?: string };

const webOrigin = new URL(Deno.env.get('EVENT_WEB_URL') || 'https://event.abuklik.lt').origin;
const androidUrl = Deno.env.get('ANDROID_DOWNLOAD_URL')?.trim();
const apiUrl = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const emailPattern = /^[^\s@,;<>"\\]+@[^\s@,;<>"\\]+\.[^\s@,;<>"\\]+$/;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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
  if (origin && origin !== webOrigin) return json({ message: 'Šis svetainės adresas neleidžiamas.' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return json({ message: 'Metodas neleidžiamas.' }, 405);

  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return json({ message: 'Pirmiausia prisijunkite.' }, 401);
  const client = createClient(apiUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error: authError } = await client.auth.getUser(authorization.slice(7));
  if (authError || !user) return json({ message: 'Pirmiausia prisijunkite.' }, 401);

  const input = await request.json().catch(() => null);
  const campId: unknown = input?.campId;
  const addresses: unknown = input?.emails;
  if (typeof campId !== 'string' || !uuidPattern.test(campId) || !Array.isArray(addresses)
    || !addresses.length || addresses.length > 50 || addresses.some((value) => typeof value !== 'string')) {
    return json({ message: 'Patikrinkite renginį ir gavėjų sąrašą.' }, 400);
  }
  const emails = [...new Set((addresses as string[]).map((value) => value.trim().toLowerCase()))];
  if (emails.some((email) => email.length > 254 || !emailPattern.test(email))) {
    return json({ message: 'Sąraše yra netinkamų el. pašto adresų.' }, 400);
  }

  const { data: role, error: roleError } = await client.from('camp_members').select('role')
    .eq('camp_id', campId).eq('user_id', user.id).maybeSingle();
  if (roleError || role?.role !== 'organizer') return json({ message: 'Šis renginys jums nepriskirtas.' }, 403);

  const resendKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('INVITE_FROM');
  if (!resendKey || !from) return json({ message: 'Pakvietimų el. pašto siuntimas dar nesukonfigūruotas.' }, 503);

  const admin = createClient(apiUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const deliveries: Delivery[] = [];
  let nextSend = 0;
  for (const email of emails) {
    const { data, error } = await client.rpc('prepare_camp_invite_delivery', {
      p_camp_id: campId, p_email: email, p_role: 'participant',
    }).single<Invitation>();
    if (error || !data) {
      deliveries.push({ email, status: 'failed', message: 'nepavyko paruošti pakvietimo' });
      continue;
    }
    if (data.already_sent) {
      deliveries.push({ email, status: 'already_sent' });
      continue;
    }

    const invitationUrl = new URL('/invite', webOrigin);
    invitationUrl.searchParams.set('token', data.token);
    const text = [
      `Kviečiame dalyvauti renginyje „${data.camp_name}“.`,
      `Prisijungti ir priimti pakvietimą: ${invitationUrl.href}`,
      `Pakvietimo kodas: ${data.code}`,
      `Prisijunkite gavėjo el. paštu ${email}. Kodą galima įvesti svetainėje arba programėlėje.`,
      androidUrl?.startsWith('https://') ? `Atsisiųsti „Android“ programėlę: ${androidUrl}` : null,
    ].filter(Boolean).join('\n\n');

    try {
      // Respect Resend's default two requests per second within this batch.
      const delay = nextSend - Date.now();
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      nextSend = Date.now() + 550;
      const provider = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(8_000),
        headers: {
          'Authorization': `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `event-invite/${data.invite_id}`,
        },
        body: JSON.stringify({ from, to: [email], subject: `Kvietimas į renginį „${data.camp_name.replace(/[\r\n]/g, ' ')}“`, text }),
      });
      if (!provider.ok) throw new Error('Email request was declined.');
      const { error: markError } = await admin.rpc('mark_camp_invite_delivered', { p_id: data.invite_id });
      if (markError) throw markError;
      deliveries.push({ email, status: 'sent' });
    } catch {
      deliveries.push({ email, status: 'failed', message: 'siuntimas nepatvirtintas, bandykite dar kartą' });
    }
  }
  return json({ deliveries });
});
