import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Camera, Lock, PenTool, Sparkles } from 'lucide-react';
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
      <header className="sticky top-0 z-30 h-[72px] border-b bg-card/95 backdrop-blur">
        <div className="sf-container flex h-full items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex size-7 items-center justify-center rounded-[6px] sf-graphite-surface font-mono text-xs font-semibold shadow-sm">
              DM
            </span>
            <span className="text-lg font-semibold tracking-tight">Delivery Manager</span>
          </div>
          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <Button asChild size="sm" variant="outline">
              <Link to="/admin">Studio Sign In</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="sf-container flex flex-1 flex-col justify-center gap-16 py-16">
        <section className="sf-fade-up relative overflow-hidden rounded-[24px] border bg-secondary/70 px-6 py-16 text-center sm:px-12 sm:py-20">
          <div
            aria-hidden="true"
            className="sf-bento-dot-bg pointer-events-none absolute inset-0 opacity-70 [mask-image:linear-gradient(to_bottom,black_55%,transparent)]"
          />
          <div
            aria-hidden="true"
            className="sf-float-slow pointer-events-none absolute left-8 top-8 hidden h-20 w-28 rotate-[-6deg] rounded-[10px] border bg-card/85 p-2 sf-card-shadow lg:block"
          >
            <div className="h-full w-full rounded-[6px] bg-gradient-to-br from-zinc-200 to-zinc-300 dark:from-zinc-700 dark:to-zinc-800" />
          </div>
          <div
            aria-hidden="true"
            className="sf-float-slow-alt pointer-events-none absolute right-10 bottom-10 hidden h-20 w-28 rotate-[5deg] rounded-[10px] border bg-card/85 p-2 sf-card-shadow lg:block"
          >
            <div className="h-full w-full rounded-[6px] bg-gradient-to-br from-zinc-300 to-zinc-200 dark:from-zinc-800 dark:to-zinc-700" />
          </div>
          <div className="relative z-10 mx-auto max-w-[680px] space-y-6">
            <Badge
              variant="outline"
              className="mx-auto h-7 gap-1.5 rounded-full bg-card px-3 font-mono text-[12px] font-medium sf-card-shadow"
            >
              <span className="size-1.5 rounded-full bg-[#147046] dark:bg-emerald-400" />
              AWS · Lambda · API Gateway · Presigned Zero-Worker Uploads
            </Badge>

            <h1 className="text-4xl font-semibold leading-[1.15] tracking-[-0.02em] sm:text-[56px]">
              Photo proofing, pen markup, and clean final delivery.
            </h1>

            <p className="mx-auto max-w-[540px] text-base leading-relaxed text-muted-foreground sm:text-[18px]">
              Watermarked WebP proofs are stamped client-side in your browser, stored directly in private object storage, and reviewed with visual pen markups.
            </p>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Card className="sf-fade-up-delay-1 rounded-[24px] border bg-card p-2 sf-card-shadow transition-transform duration-[220ms] ease-[cubic-bezier(.34,1.3,.64,1)] hover:-translate-y-1">
            <CardHeader className="space-y-2 pb-4">
              <div className="inline-flex w-fit items-center gap-1.5 rounded-[6px] bg-secondary px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                <Lock className="size-3.5" />
                Client Portal
              </div>
              <CardTitle className="text-2xl font-semibold tracking-[-0.02em]">
                Open a Client Gallery
              </CardTitle>
              <CardDescription className="text-[15px]">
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
                    className="h-11 rounded-full bg-secondary border-0 px-4"
                    placeholder="e.g. clara-autumn-editorial"
                    value={slugInput}
                    onChange={(e) => setSlugInput(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="outline" className="w-full rounded-full h-11">
                  Open Gallery <ArrowRight className="size-4" />
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="sf-fade-up-delay-2 flex flex-col rounded-[24px] border-0 sf-graphite-surface p-2 sf-float-shadow transition-transform duration-[220ms] ease-[cubic-bezier(.34,1.3,.64,1)] hover:-translate-y-1">
            <CardHeader className="space-y-2 pb-4">
              <div className="inline-flex w-fit items-center gap-1.5 rounded-[6px] bg-white/10 px-2.5 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-zinc-200">
                <Camera className="size-3.5" />
                Photographer Admin
              </div>
              <CardTitle className="text-2xl font-semibold tracking-[-0.02em] text-white">
                Studio Workspace
              </CardTitle>
              <CardDescription className="text-[15px] text-zinc-300">
                Create galleries, upload browser-stamped proofs, export Lightroom/Capture One selection lists, and ship versioned retouches.
              </CardDescription>
            </CardHeader>
            <CardContent className="mt-auto space-y-4">
              <div className="grid grid-cols-2 gap-2.5 text-xs text-zinc-300">
                <div className="flex items-center gap-2 rounded-[10px] bg-white/5 px-3 py-2">
                  <PenTool className="size-3.5 text-amber-400" />
                  <span>Pen & Floating Notes</span>
                </div>
                <div className="flex items-center gap-2 rounded-[10px] bg-white/5 px-3 py-2">
                  <Sparkles className="size-3.5 text-emerald-400" />
                  <span>Client-Side WebP Stamp</span>
                </div>
              </div>
              <Button
                asChild
                className="h-11 w-full rounded-full bg-white text-[#111318] hover:bg-zinc-200"
              >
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
