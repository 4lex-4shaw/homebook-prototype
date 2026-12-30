import { readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';

const db = 'homebook_invite_sql_test';
const migration = readFileSync(new URL('../supabase/migrations/20261230201000_owner_coowner_provider_invites.sql', import.meta.url), 'utf8');
const setup = readFileSync(new URL('../supabase/tests/co_owner_qr_link_setup.sql', import.meta.url), 'utf8');

function extract(name) {
  const start = migration.indexOf(`create or replace function public.${name}`);
  if (start < 0) throw new Error(`missing ${name}`);
  const end = migration.indexOf('$function$;', start);
  if (end < 0) throw new Error(`unterminated ${name}`);
  return migration.slice(start, end + '$function$;'.length);
}

function psql(sql, dbName = db) {
  const result = spawnSync('sudo', ['-u', 'postgres', 'psql', '-d', dbName, '-v', 'ON_ERROR_STOP=1', '-At'], { encoding: 'utf8', input: sql });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || sql);
  return (result.stdout || '').trim();
}

function psqlAsync(sql) {
  return new Promise((resolve) => {
    const child = spawn('sudo', ['-u', 'postgres', 'psql', '-d', db, '-v', 'ON_ERROR_STOP=1', '-At'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(sql);
  });
}

spawnSync('sudo', ['-u', 'postgres', 'psql', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', `drop database if exists ${db};`]);
const created = spawnSync('sudo', ['-u', 'postgres', 'psql', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', `create database ${db};`], { encoding: 'utf8' });
if (created.status !== 0) throw new Error(created.stderr || created.stdout);

psql(setup);
for (const name of ['invite_co_owner', 'accept_co_owner', 'revoke_co_owner_invite']) psql(extract(name));

const home = '11111111-1111-1111-1111-111111111111';
const admin = '22222222-2222-2222-2222-222222222222';
const guest = '33333333-3333-3333-3333-333333333333';
const other = '44444444-4444-4444-4444-444444444444';

psql(`
  insert into household.homes (id, name) values ('${home}', 'Chelsea');
  insert into household.memberships (home_id, user_id, role, is_owner) values ('${home}', '${admin}', 'customer', true);
`);

function asUser(userId, sql) {
  return psql(`select set_config('request.jwt.claim.sub', '${userId}', false);\n${sql}`);
}

function tokenFrom(output) {
  const line = output.split('\n').filter(Boolean).at(-1);
  return JSON.parse(line).token;
}

function expectThrow(userId, sql, message) {
  const result = spawnSync('sudo', ['-u', 'postgres', 'psql', '-d', db, '-v', 'ON_ERROR_STOP=1'], {
    encoding: 'utf8',
    input: `select set_config('request.jwt.claim.sub', '${userId}', false);\n${sql}`,
  });
  const text = `${result.stderr}\n${result.stdout}`;
  if (result.status === 0 || !text.includes(message)) throw new Error(`expected ${message}\n${text}`);
}

tokenFrom(asUser(admin, `select public.invite_co_owner('${home}', '', 'Owner', 'qr');`));
tokenFrom(asUser(admin, `select public.invite_co_owner('${home}', '', 'Owner', 'link');`));
expectThrow(guest, `select public.invite_co_owner('${home}', '', 'Owner', 'qr');`, 'not allowed');

const dirty = psql(`select count(*) from household.magic_invites where contact is not null or invitee_phone is not null or invitee_email is not null or delivery not in ('qr', 'link');`);
if (dirty !== '0') throw new Error(`placeholder, email, or phone stored: ${dirty}`);

const qrToken = tokenFrom(asUser(admin, `select public.invite_co_owner('${home}', '', 'Owner', 'qr');`));
psql(`
  create or replace function household.slow_accept() returns trigger language plpgsql as $$
  begin
    perform pg_sleep(0.4);
    return new;
  end;
  $$;
  create trigger slow_accept before update of accepted_at on household.magic_invites
  for each row when (old.accepted_at is null and new.accepted_at is not null)
  execute function household.slow_accept();
`);

const [raceA, raceB] = await Promise.all([
  psqlAsync(`select set_config('request.jwt.claim.sub', '${guest}', false);\nselect public.accept_co_owner('${qrToken}');`),
  psqlAsync(`select set_config('request.jwt.claim.sub', '${other}', false);\nselect public.accept_co_owner('${qrToken}');`),
]);
const outcomes = [raceA, raceB];
const wins = outcomes.filter((row) => row.status === 0);
const losses = outcomes.filter((row) => row.status !== 0 && `${row.stderr}\n${row.stdout}`.includes('invite ended'));
if (wins.length !== 1 || losses.length !== 1) {
  throw new Error(`concurrent accept mismatch\n${JSON.stringify(outcomes, null, 2)}`);
}
const accepted = psql(`select count(*) from household.magic_invites where token_hash = household.token_hash('${qrToken}') and accepted_at is not null;`);
if (accepted !== '1') throw new Error(`expected one accepted invite, got ${accepted}`);

psql('drop trigger slow_accept on household.magic_invites;');

const linkToken = tokenFrom(asUser(admin, `select public.invite_co_owner('${home}', '', 'Owner', 'link');`));
const inviteId = psql(`select id from household.magic_invites where token_hash = household.token_hash('${linkToken}');`);
asUser(admin, `select public.revoke_co_owner_invite('${inviteId}');`);
expectThrow(other, `select public.accept_co_owner('${linkToken}');`, 'invite ended');

const expiredToken = tokenFrom(asUser(admin, `select public.invite_co_owner('${home}', '', 'Owner', 'qr');`));
psql(`update household.magic_invites set expires_at = now() - interval '1 minute' where token_hash = household.token_hash('${expiredToken}');`);
expectThrow(other, `select public.accept_co_owner('${expiredToken}');`, 'invite ended');

console.log('co-owner QR/link SQL tests passed');
