// Cognito Hosted UI (Authorization Code + PKCE) helpers.
// Tokens live in localStorage; API Gateway's Cognito JWT authorizer validates them.
const ACCESS_KEY = 'dm_access_token';
const ID_KEY = 'dm_id_token';
const VERIFIER_KEY = 'dm_pkce_verifier';

export interface CognitoConfig { domain: string; clientId: string; redirectUri: string; identityProvider?: string }
export function cognitoConfig(): CognitoConfig | null {
  const domain = (import.meta.env.VITE_COGNITO_DOMAIN as string | undefined)?.trim();
  const clientId = (import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined)?.trim();
  if (!domain || !clientId) return null;
  const redirectUri = (import.meta.env.VITE_COGNITO_REDIRECT_URI as string | undefined)?.trim() || `${window.location.origin}/admin/login`;
  const idp = (import.meta.env.VITE_COGNITO_IDENTITY_PROVIDER as string | undefined)?.trim();
  return { domain: domain.replace(/^https?:\/\//, '').replace(/\/$/, ''), clientId, redirectUri, ...(idp ? { identityProvider: idp } : {}) };
}
export function getAccessToken(): string | null {
  try { return localStorage.getItem(ACCESS_KEY); } catch { return null; }
}
export function getIdToken(): string | null {
  try { return localStorage.getItem(ID_KEY); } catch { return null; }
}
export function clearTokens() {
  try { localStorage.removeItem(ACCESS_KEY); localStorage.removeItem(ID_KEY); sessionStorage.removeItem(VERIFIER_KEY); } catch { /* ignore */ }
}
function b64url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function redirectToHostedUi() {
  const cfg = cognitoConfig();
  if (!cfg) return;
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = b64url(new Uint8Array(digest));
  const url = new URL(`https://${cfg.domain}/login`);
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('redirect_uri', cfg.redirectUri);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (cfg.identityProvider) url.searchParams.set('identity_provider', cfg.identityProvider);
  window.location.href = url.toString();
}
export async function handleOAuthCallback(): Promise<boolean> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  if (!code) return false;
  const cfg = cognitoConfig();
  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  // Clean the URL regardless of outcome.
  window.history.replaceState({}, '', window.location.pathname);
  if (!cfg || !verifier) return false;
  try {
    const res = await fetch(`https://${cfg.domain}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', client_id: cfg.clientId, code,
        redirect_uri: cfg.redirectUri, code_verifier: verifier,
      }),
    });
    if (!res.ok) return false;
    const tokens = (await res.json()) as { access_token?: string; id_token?: string };
    if (tokens.access_token) localStorage.setItem(ACCESS_KEY, tokens.access_token);
    if (tokens.id_token) localStorage.setItem(ID_KEY, tokens.id_token);
    sessionStorage.removeItem(VERIFIER_KEY);
    return Boolean(tokens.access_token);
  } catch { return false; }
}
export function decodeIdTokenClaims(): { email?: string; sub?: string } | null {
  const t = getIdToken();
  if (!t) return null;
  try {
    const part = t.split('.')[1];
    if (!part) return null;
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { email?: string; sub?: string };
  } catch { return null; }
}
