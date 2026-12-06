import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Camera, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { ThemeToggle } from '@/components/ThemeToggle';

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
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <header className="border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <span className="font-serif text-2xl tracking-tight">Delivery Manager</span>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button asChild size="sm" variant="outline">
              <Link to="/admin">Studio Sign In</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-10 px-6 py-14">
        <div className="space-y-3">
          <Badge variant="outline" className="font-mono text-[11px] uppercase tracking-wider">
            Cloudflare Pages · D1 · S3 Presigned Zero-Worker Bandwidth
          </Badge>
          <h1 className="font-serif text-4xl tracking-tight sm:text-5xl">
            Editorial photo proofing, pin-level retouching review, and clean final delivery.
          </h1>
          <p className="max-w-2xl text-base text-muted-foreground">
            Built for freelance photographers. Watermarked WebP proofs are stamped client-side in your browser, stored directly in S3/R2 storage, and delivered through a structured client workflow.
          </p>
        </div>

        <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-muted-foreground">
                <Lock className="size-3.5" />
                Client Portal
              </div>
              <CardTitle className="font-serif text-2xl font-normal">
                Open a Client Gallery
              </CardTitle>
              <CardDescription>
                Enter the gallery slug shared by your photographer to select proofs, mark areas with the pen tool, or download finals.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form className="space-y-4" onSubmit={handleOpenGallery}>
                <div className="space-y-2">
                  <Label htmlFor="home-slug">Gallery Slug</Label>
                  <Input
                    id="home-slug"
                    required
                    placeholder="e.g. clara-autumn-editorial"
                    value={slugInput}
                    onChange={(e) => setSlugInput(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="secondary" className="w-full">
                  Open Gallery <ArrowRight className="size-4" />
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="flex flex-col">
            <CardHeader>
              <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-muted-foreground">
                <Camera className="size-3.5" />
                Photographer Admin
              </div>
              <CardTitle className="font-serif text-2xl font-normal">
                Studio Workspace
              </CardTitle>
              <CardDescription>
                Create galleries, upload browser-stamped proofs, export Lightroom/Capture One selection lists, and ship versioned retouches.
              </CardDescription>
            </CardHeader>
            <CardContent className="mt-auto">
              <Button asChild className="w-full">
                <Link to="/admin">
                  Go to Studio Dashboard <ArrowRight className="size-4" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </section>
      </main>
    </div>
  );
}
