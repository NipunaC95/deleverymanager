import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ThemeToggle } from '@/components/ThemeToggle';

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: 'Google sign-in was cancelled.',
  invalid_state: 'OAuth session expired or invalid. Please try signing in again.',
  sso_not_configured:
    'Google SSO is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to Cloudflare Pages secrets.',
  token_exchange_failed:
    'Google OAuth token exchange failed. Check your GOOGLE_CLIENT_SECRET and authorized redirect URI.',
  userinfo_failed: 'Could not read your Google profile.',
  unverified_email: 'Your Google account email must be verified to access Studio Admin.',
  unauthorized_email:
    'This Google account is not authorized for Studio Admin. Add your email to ADMIN_ALLOWED_EMAILS.',
};

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function AdminLoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [checking, setChecking] = useState(true);
  const [googleConfigured, setGoogleConfigured] = useState(true);
  const [redirectUri, setRedirectUri] = useState('');

  const errorCode = searchParams.get('error');
  const errorMessage = errorCode
    ? OAUTH_ERROR_MESSAGES[errorCode] ?? `Sign-in failed (${errorCode}).`
    : null;

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const meRes = await fetch('/api/admin/me', { credentials: 'include' });
        if (meRes.ok && active) {
          navigate('/admin', { replace: true });
          return;
        }
        const cfg = await apiFetch<{ googleConfigured: boolean; redirectUri: string }>(
          '/api/admin/auth/config',
        );
        if (active) {
          setGoogleConfigured(cfg.googleConfigured);
          setRedirectUri(cfg.redirectUri);
        }
      } catch {
        // Ignore transient glitch
      } finally {
        if (active) setChecking(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [navigate]);

  if (checking) {
    return (
      <main className="grid min-h-screen place-items-center bg-background p-6">
        <Card className="w-full max-w-md rounded-[24px] sf-card-shadow">
          <CardHeader>
            <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              Delivery Manager
            </span>
            <CardDescription>Verifying studio session…</CardDescription>
          </CardHeader>
        </Card>
      </main>
    );
  }

  return (
    <main className="relative grid min-h-screen place-items-center bg-background p-6">
      <div className="absolute right-6 top-6">
        <ThemeToggle />
      </div>

      <Card className="sf-fade-up w-full max-w-md rounded-[24px] sf-float-shadow">
        <CardHeader className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex size-6 items-center justify-center rounded-[6px] sf-graphite-surface font-mono text-[10px] font-semibold">
              DM
            </span>
            <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Delivery Manager · Studio
            </span>
          </div>
          <CardTitle className="text-3xl font-semibold tracking-[-0.02em]">
            Studio Sign In
          </CardTitle>
          <CardDescription>
            Sign in with your authorized Google account to manage client proofing galleries, retouching rounds, and final deliveries.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {errorMessage ? (
            <Alert variant="destructive">
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          ) : null}

          {!googleConfigured ? (
            <div className="space-y-3 rounded-[14px] border bg-secondary/60 p-4 text-xs">
              <p className="font-semibold text-foreground">
                Google SSO Setup Required
              </p>
              <p className="leading-relaxed text-muted-foreground">
                Create an OAuth 2.0 Web Client in Google Cloud Console and add these secrets to{' '}
                <code className="font-mono">.dev.vars</code> / Cloudflare Pages:
              </p>
              <pre className="overflow-x-auto rounded-[8px] border bg-card p-2.5 font-mono text-[11px]">
                {`GOOGLE_CLIENT_ID=...\nGOOGLE_CLIENT_SECRET=...\nADMIN_ALLOWED_EMAILS=you@gmail.com`}
              </pre>
              {redirectUri ? (
                <div className="space-y-1">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    Authorized Redirect URI:
                  </span>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded-[6px] border bg-card px-2 py-1 font-mono text-[11px]">
                      {redirectUri}
                    </code>
                    <Button
                      size="icon-sm"
                      variant="outline"
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(redirectUri);
                        toast.success('Copied redirect URI');
                      }}
                    >
                      <Copy className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {googleConfigured ? (
            <Button asChild className="h-11 w-full rounded-full">
              <a href="/api/admin/auth/google">
                <GoogleMark />
                <span>Continue with Google</span>
              </a>
            </Button>
          ) : (
            <Button type="button" className="h-11 w-full rounded-full" disabled>
              <GoogleMark />
              <span>Continue with Google</span>
            </Button>
          )}
        </CardContent>

        <CardFooter className="flex-col items-start gap-2 border-t pt-4">
          <p className="text-xs text-muted-foreground">
            Secured with Google OAuth 2.0 + PKCE and signed HttpOnly JWT cookies.
          </p>
          {redirectUri ? (
            <p className="font-mono text-[11px] text-muted-foreground/80 break-all">
              OAuth Callback: {redirectUri}
            </p>
          ) : null}
        </CardFooter>
      </Card>
    </main>
  );
}
