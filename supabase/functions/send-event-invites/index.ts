// deno-lint-ignore-file no-import-prefix
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
// @ts-types="npm:@types/nodemailer@8.0.2"
import nodemailer from 'npm:nodemailer@10.6.6';

interface Invitation {
  invite_id: string;
  token: string;
  code: string;
  camp_name: string;
  already_sent: boolean;
}

type Delivery = { email: string; status: 'sent' | 'already_sent' | 'failed'; message?: string };
type Recipient = { email: string; firstName: string; lastName: string };

const webOrigin = new URL(Deno.env.get('EVENT_WEB_URL') || 'https://event.abuklik.lt').origin;
const androidUrl = Deno.env.get('ANDROID_DOWNLOAD_URL')?.trim();
const apiUrl = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const sender = 'renginiai@abuklik.lt';
const emailPattern = /^[^\s@,;<>"\\]+@[^\s@,;<>"\\]+\.[^\s@,;<>"\\]+$/;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function isRecipient(value: unknown): value is Recipient {
  if (!value || typeof value !== 'object') return false;
  const { email, firstName, lastName } = value as Partial<Recipient>;
  return typeof email === 'string' && typeof firstName === 'string' && typeof lastName === 'string';
}

function smtpRejected(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const command = 'command' in error ? error.command : null;
  if (typeof command === 'string' && /^(CONN|EHLO|HELO|AUTH(?: .*)?|MAIL FROM|RCPT TO)$/.test(command)) return true;
  return 'responseCode' in error && typeof error.responseCode === 'number'
    && error.responseCode >= 400 && error.responseCode < 600;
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
  const addresses: unknown = input?.recipients;
  const inviteRole: unknown = input?.role ?? 'participant';
  if (typeof campId !== 'string' || !uuidPattern.test(campId) || !Array.isArray(addresses)
    || !addresses.length || addresses.length > 50 || !addresses.every(isRecipient)
    || (inviteRole !== 'participant' && inviteRole !== 'organizer')
    || (inviteRole === 'organizer' && addresses.length !== 1)) {
    return json({ message: 'Patikrinkite renginį ir gavėjų vardus, pavardes bei el. paštus.' }, 400);
  }
  const recipients = new Map<string, Recipient>();
  for (const address of addresses) {
    const email = address.email.trim().toLowerCase();
    recipients.set(email, { email, firstName: address.firstName.trim(), lastName: address.lastName.trim() });
  }
  if ([...recipients.keys()].some((email) => email.length > 254 || !emailPattern.test(email))) {
    return json({ message: 'Sąraše yra netinkamų el. pašto adresų.' }, 400);
  }
  if ([...recipients.values()].some(({ firstName, lastName }) => [firstName, lastName]
    .some(name => !name || Array.from(name).length > 80 || /\p{Cc}/u.test(name)))) {
    return json({ message: 'Įrašykite kiekvieno gavėjo vardą ir pavardę.' }, 400);
  }

  const { data: role, error: roleError } = await client.from('camp_members').select('role')
    .eq('camp_id', campId).eq('user_id', user.id).maybeSingle();
  if (roleError || role?.role !== 'organizer') return json({ message: 'Šis renginys jums nepriskirtas.' }, 403);

  const password = Deno.env.get('HOSTINGER_SMTP_PASSWORD');
  if (!password) return json({ message: 'Pakvietimų el. pašto siuntimas dar nesukonfigūruotas.' }, 503);
  const smtpOptions = {
    host: 'smtp.hostinger.com', port: 465, secure: true,
    auth: { user: sender, pass: password },
    pool: true as const, maxConnections: 1, maxMessages: recipients.size, maxRequeues: 0,
    connectionTimeout: 8_000, greetingTimeout: 8_000, socketTimeout: 12_000,
    disableFileAccess: true, disableUrlAccess: true,
  };
  const smtp = nodemailer.createTransport(smtpOptions);
  const deadline = Date.now() + 95_000;
  try {
    await smtp.verify();
  } catch {
    smtp.close();
    return json({ message: 'Nepavyko prisijungti prie „Hostinger“ pašto. Patikrinkite SMTP nustatymus.' }, 503);
  }

  const admin = createClient(apiUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const deliveries: Delivery[] = [];
  try {
    for (const { email, firstName, lastName } of recipients.values()) {
      if (Date.now() >= deadline) {
        deliveries.push({ email, status: 'failed', message: 'siuntimas dar nepradėtas, bandykite dar kartą' });
        continue;
      }
      const { data, error } = await client.rpc('prepare_named_camp_invite', {
        p_camp_id: campId, p_email: email, p_role: inviteRole, p_first_name: firstName, p_last_name: lastName,
      }).single<Invitation>();
      if (error || !data) {
        deliveries.push({ email, status: 'failed', message: error?.code === 'P0001' ? error.message : 'nepavyko paruošti pakvietimo' });
        continue;
      }
      if (data.already_sent) {
        deliveries.push({ email, status: 'already_sent' });
        continue;
      }

      const claimId = crypto.randomUUID();
      const { data: claimed, error: claimError } = await admin.rpc('claim_camp_invite_smtp_delivery', {
        p_id: data.invite_id, p_claim: claimId,
      });
      if (claimError || !claimed) {
        deliveries.push({ email, status: 'failed', message: claimError
          ? 'nepavyko pradėti siuntimo' : 'pakvietimas išsiųstas, jau apdorojamas arba jo būseną reikia patikrinti' });
        continue;
      }

      const invitationUrl = new URL('/invite', webOrigin);
      invitationUrl.searchParams.set('token', data.token);
      const text = [
        inviteRole === 'organizer' ? `Kviečiame organizuoti renginį „${data.camp_name}“.`
          : `Kviečiame dalyvauti renginyje „${data.camp_name}“.`,
        `Prisijungti ir priimti pakvietimą: ${invitationUrl.href}`,
        `Pakvietimo kodas: ${data.code}`,
        `Prisijunkite gavėjo el. paštu ${email}. Kodą galima įvesti svetainėje arba programėlėje.`,
        androidUrl?.startsWith('https://') ? `Atsisiųsti „Android“ programėlę: ${androidUrl}` : null,
      ].filter(Boolean).join('\n\n');

      let accepted = false;
      let rejected = false;
      try {
        const result = await smtp.sendMail({
          from: { name: 'Lietaus vaikų renginiai', address: sender }, to: email,
          messageId: `<invite-${data.invite_id}@abuklik.lt>`,
          subject: `Kvietimas į renginį „${data.camp_name.replace(/[\r\n]/g, ' ')}“`, text,
        });
        accepted = result.accepted.length === 1;
        rejected = !accepted && result.rejected.length === 1;
      } catch (reason) {
        rejected = smtpRejected(reason);
      }

      if (accepted || rejected) {
        const { data: finished } = await admin.rpc('finish_camp_invite_smtp_delivery', {
          p_id: data.invite_id, p_claim: claimId, p_sent: accepted,
        });
        if (finished) {
          deliveries.push(accepted ? { email, status: 'sent' }
            : { email, status: 'failed', message: 'pašto serveris atmetė siuntimą, bandykite vėliau' });
          continue;
        }
      }
      deliveries.push({ email, status: 'failed', message: 'siuntimas nepatvirtintas, patikrinkite pašto žurnalą' });
    }
  } finally {
    smtp.close();
  }
  return json({ deliveries });
});
