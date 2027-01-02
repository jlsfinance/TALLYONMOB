// A deployment accepts one fixed origin. Never take the site from request headers.
export function oracleSite(env = process.env) {
  const stage = env.SYNCORA_ORACLE_STAGE ?? 'test';
  if (stage === 'test') return 'https://test.tallyonmob.com';
  if (stage === 'production') return 'https://tallyonmob.com';
  throw Error('Invalid Oracle stage');
}

export function allowStaffPhone(phone, env = process.env) {
  if (typeof phone !== 'string' || !/^91[6-9][0-9]{9}$/.test(phone)) return false;
  if (oracleSite(env) === 'https://test.tallyonmob.com') return phone === env.STAFF_TEST_PHONE;
  return env.SYNCORA_STAFF_DELIVERY === 'enabled';
}

export function validOracleBackend(url, env = process.env) {
  if (oracleSite(env) === 'https://tallyonmob.com') return url === 'http://prod-kong:8000';
  return url === 'http://kong:8000' || url === 'http://supabase-kong:8000';
}
