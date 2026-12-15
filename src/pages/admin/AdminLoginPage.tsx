import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { apiFetch } from '@/lib/api';
import { cognitoConfig, redirectToHostedUi, handleOAuthCallback, getAccessToken, clearTokens } from '@/lib/cognito';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ThemeToggle } from '@/components/ThemeToggle';
import type { AdminRecord } from '@shared/types';

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.09H22.5l-6.57 5.67c-.77-.2-1.6-.31-2.43-.31-.83 0-1.66.11-2.43.31l-2.73-2.35v0zM12 4.74c1.38 0 2.63.48 3.62 1.42l2.71-2.71C16.68 1.95 14.46 1 12 1 8.36 1 5.2 3.07 3.65 6.06l3.14 2.43C7.55 6.44 9.57 4.74 12 4.74z" />
      <path fill="#34A853" d="M6.79 14.24c-.2-.61-.31-1.25-.31-1.91s.11-1.3.31-1.91L3.65 8.99C2.99 10.31 2.62 11.8 2.62 13.33s.37 3.02 1.03 4.34z" />
      <path fill="#FBBC05" d="M12 24c2.45 0 4.63-.81 6.18-2.2l-2.85-2.22c-.79.53-1.81.85-3.33.85-2.43 0-4.45-1.7-5.21-3.75L3.65 19.1C5.2 22.07 8.36 24 12 24z" />
      <path fill="#EA4335" d="M23.5 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.45c-.28 1.5-1.13 3.03-2.62 4.06l2.85 2.22c1.67-1.54 2.82-3.81 2.82-8.52z" />
    </svg>
  );
}

export function AdminLoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [checking, setChecking] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const cfg = cognitoConfig();

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const hadCode = new URLSearchParams(window.location.search).has('code');
        if (hadCode) await handleOAuthCallback();
        if (getAccessToken()) {
          try {
            await apiFetch<{ admin: AdminRecord }>('/api/admin/me');
            if (active) navigate('/admin', { replace: true });
            return;
          } catch {
            clearTokens();
            if (active) setErrorMessage('Your session has expired. Please sign in again.');
          }
        } else if (hadCode) {
          if (active) setErrorMessage('Sign-in could not be completed. Please try again.');
        }
        const err = searchParams.get('error');
        if (err && active) setErrorMessage(`Sign-in failed (${err}).`);
      } catch {
        // Ignore transient glitch
      } finally {
        if (active) setChecking(false);
      }
    };
    void init();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  if (checking) {
    return (
      <main className="grid min-h-screen place-items-center bg-background p-6">
        <Card className="w-full max-w-md rounded-[24px] sf-card-shadow">
          <CardHeader>
            <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Delivery Manager</span>
            <CardDescription>Verifying studio session…</CardDescription>
          </CardHeader>
        </Card>
      </main>
    );
  }

  return (
    <main className="relative grid min-h-screen place-items-center bg-background p-6">
      <div className="absolute right-6 top-6"><ThemeToggle /></div>
      <Card className="sf-fade-up w-full max-w-md rounded-[24px] sf-float-shadow">
        <CardHeader className="space-y-1.5">
          <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Delivery Manager · Studio</span>
          <CardTitle className="text-3xl font-semibold tracking-[-0.02em]">Studio Sign In</CardTitle>
          <CardDescription>
            Sign in with your authorized Google account (via Amazon Cognito) to manage client proofing galleries, retouching rounds, and final deliveries.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {errorMessage ? (
            <Alert variant="destructive"><AlertDescription>{errorMessage}</AlertDescription></Alert>
          ) : null}
          {!cfg ? (
            <div className="space-y-3 rounded-[14px] border bg-secondary/60 p-4 text-xs">
              <p className="font-semibold text-foreground">Cognito is not configured yet</p>
              <p className="leading-relaxed text-muted-foreground">
                Deploy the AWS stack first ({'npm run deploy'}), which writes{' '}
                <code className="font-mono">VITE_COGNITO_DOMAIN</code> and{' '}
                <code className="font-mono">VITE_COGNITO_CLIENT_ID</code>, then rebuild the frontend.
                Google federation also needs <code className="font-mono">GOOGLE_CLIENT_ID/SECRET</code> at deploy time.
              </p>
            </div>
          ) : null}
          <Button className="h-11 w-full rounded-full" disabled={!cfg} onClick={() => void redirectToHostedUi()}>
            <GoogleMark />
            <span>Continue with Google</span>
          </Button>
        </CardContent>
        <CardFooter className="flex-col items-start gap-2 border-t pt-4">
          <p className="text-xs text-muted-foreground">
            Secured by Amazon Cognito Hosted UI (OAuth 2.0 Authorization Code + PKCE) with Google federation.
          </p>
        </CardFooter>
      </Card>
    </main>
  );
}
