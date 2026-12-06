import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ThemeToggle } from '@/components/ThemeToggle';

export function AdminLoginPage() {
  const navigate = useNavigate();
  const [needsSetup, setNeedsSetup] = useState(false);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const meRes = await fetch('/api/admin/me', { credentials: 'include' });
        if (meRes.ok && active) {
          navigate('/admin', { replace: true });
          return;
        }
        const setup = await apiFetch<{ needsSetup: boolean }>('/api/admin/setup-status');
        if (active) {
          setNeedsSetup(setup.needsSetup);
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/admin/setup' : '/api/admin/login';
      await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to authenticate.');
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <main className="grid min-h-screen place-items-center bg-background p-6">
        <Card className="w-full max-w-md">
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
      <div className="absolute right-5 top-5">
        <ThemeToggle />
      </div>
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1.5">
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Delivery Manager · Photographer Studio
          </span>
          <CardTitle className="font-serif text-3xl font-normal">
            {needsSetup ? 'Initialize Studio Admin' : 'Studio Sign In'}
          </CardTitle>
          <CardDescription>
            {needsSetup
              ? 'Create your primary photographer account stored securely in Cloudflare D1.'
              : 'Sign in to manage client proofing galleries, retouching rounds, and final deliveries.'}
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form className="space-y-4" onSubmit={handleSubmit}>
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="admin-email">Studio Email</Label>
              <Input
                id="admin-email"
                type="email"
                required
                autoComplete="email"
                placeholder="studio@yourdomain.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="admin-password">Password</Label>
              <Input
                id="admin-password"
                type="password"
                required
                minLength={needsSetup ? 8 : 1}
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                placeholder={needsSetup ? 'Minimum 8 characters' : '••••••••'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting
                ? 'Working…'
                : needsSetup
                  ? 'Create Studio Account'
                  : 'Enter Studio'}
            </Button>
          </form>
        </CardContent>

        <CardFooter className="border-t pt-4">
          <p className="text-xs text-muted-foreground">
            Protected with Web Crypto PBKDF2 hashing and signed HttpOnly JWT cookies.
          </p>
        </CardFooter>
      </Card>
    </main>
  );
}
