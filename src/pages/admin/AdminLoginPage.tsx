import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, ApiError } from '@/lib/api';
import { Button } from '@/components/Button';
import formStyles from '@/components/FormField.module.scss';
import styles from './AdminLoginPage.module.scss';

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
        // Ignore network glitch here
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
      <main className={styles.page}>
        <div className={styles.card}>
          <span className="eyebrow">Delivery Manager</span>
          <p className="muted">Verifying studio session…</p>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <header className={styles.brand}>
          <span className="eyebrow">Photographer Studio</span>
          <h1 className="section-title">
            {needsSetup ? 'Initialize Studio Admin' : 'Studio Sign In'}
          </h1>
          <p className={styles.subtitle}>
            {needsSetup
              ? 'Create your primary photographer account stored securely in Cloudflare D1.'
              : 'Sign in to manage client proofing galleries, retouching rounds, and final deliveries.'}
          </p>
        </header>

        <form className={formStyles.form} onSubmit={handleSubmit}>
          {error ? <div className={formStyles.errorBox}>{error}</div> : null}

          <div className={formStyles.field}>
            <label htmlFor="admin-email" className={formStyles.label}>
              Studio Email
            </label>
            <input
              id="admin-email"
              type="email"
              required
              autoComplete="email"
              className={formStyles.input}
              placeholder="studio@yourdomain.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className={formStyles.field}>
            <label htmlFor="admin-password" className={formStyles.label}>
              Password
            </label>
            <input
              id="admin-password"
              type="password"
              required
              minLength={needsSetup ? 8 : 1}
              autoComplete={needsSetup ? 'new-password' : 'current-password'}
              className={formStyles.input}
              placeholder={needsSetup ? 'Minimum 8 characters' : '••••••••'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <Button type="submit" fullWidth loading={submitting}>
            {needsSetup ? 'Create Studio Account' : 'Enter Studio'}
          </Button>
        </form>

        <p className={styles.footerNote}>
          Protected with Web Crypto PBKDF2 hashing and signed HttpOnly JWT cookies.
        </p>
      </section>
    </main>
  );
}
