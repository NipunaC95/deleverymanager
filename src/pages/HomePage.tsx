import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Camera, Lock } from 'lucide-react';
import { Button } from '@/components/Button';
import formStyles from '@/components/FormField.module.scss';
import styles from './HomePage.module.scss';

export function HomePage() {
  const navigate = useNavigate();
  const [slugInput, setSlugInput] = useState('');

  const handleOpenGallery = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = slugInput.trim().replace(/^\/?g\//, '');
    if (!cleaned) return;
    navigate(`/g/${cleaned}`);
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <span className={styles.brand}>Delivery Manager</span>
        <Link to="/admin">
          <Button size="sm" variant="secondary">
            Studio Sign In
          </Button>
        </Link>
      </header>

      <main className={styles.hero}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <span className="eyebrow">Cloudflare Pages · D1 · R2 Zero-Egress</span>
          <h1 className="display-title">
            Editorial photo proofing, pin-level retouching review, and clean final delivery.
          </h1>
          <p className="muted" style={{ maxWidth: '62ch', fontSize: '1rem' }}>
            Built for freelance photographers. Watermarked WebP proofs are stamped client-side in your browser, stored on Cloudflare R2 with zero egress fees, and delivered through a structured client workflow.
          </p>
        </div>

        <section className={styles.grid}>
          <article className={styles.card}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Lock size={16} />
              <span className="eyebrow">Client Portal</span>
            </div>
            <h2 className="section-title">Open a Client Gallery</h2>
            <p className="muted" style={{ fontSize: '0.9rem' }}>
              Enter the gallery slug shared by your photographer to select proofs, annotate edits, or download finals.
            </p>
            <form className={formStyles.form} onSubmit={handleOpenGallery}>
              <div className={formStyles.field}>
                <label htmlFor="home-slug" className={formStyles.label}>
                  Gallery Slug
                </label>
                <input
                  id="home-slug"
                  required
                  className={formStyles.input}
                  placeholder="e.g. clara-autumn-editorial"
                  value={slugInput}
                  onChange={(e) => setSlugInput(e.target.value)}
                />
              </div>
              <Button type="submit" variant="secondary">
                Open Gallery <ArrowRight size={15} />
              </Button>
            </form>
          </article>

          <article className={styles.card}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Camera size={16} />
              <span className="eyebrow">Photographer Admin</span>
            </div>
            <h2 className="section-title">Studio Workspace</h2>
            <p className="muted" style={{ fontSize: '0.9rem' }}>
              Create galleries, upload browser-stamped proofs, export Lightroom/Capture One selection lists, and ship versioned retouches.
            </p>
            <div style={{ marginTop: 'auto' }}>
              <Link to="/admin">
                <Button fullWidth>
                  Go to Studio Dashboard <ArrowRight size={15} />
                </Button>
              </Link>
            </div>
          </article>
        </section>
      </main>
    </div>
  );
}
