import { Link, useLocation } from 'react-router-dom';
import { LayoutGrid, LogOut, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { NotificationBell } from '@/components/NotificationBell';
import { ThemeToggle } from '@/components/ThemeToggle';
import { cn } from '@/lib/utils';

export interface AdminHeaderProps {
  adminEmail?: string | null;
  onLogout: () => void;
}

export function AdminHeader({ adminEmail, onLogout }: AdminHeaderProps) {
  const location = useLocation();
  const isSettings = location.pathname.startsWith('/admin/settings');
  const isGalleries = !isSettings;

  return (
    <header className="sticky top-0 z-30 h-[72px] border-b bg-card/95 backdrop-blur">
      <div className="sf-container flex h-full items-center justify-between gap-4">
        <div className="flex items-center gap-6">
          <Link to="/admin" className="flex items-center gap-3">
            <span className="inline-flex size-7 items-center justify-center rounded-[6px] sf-graphite-surface font-mono text-xs font-semibold shadow-sm">
              DM
            </span>
            <span className="text-lg font-semibold tracking-tight">Delivery Manager</span>
          </Link>

          <nav className="hidden items-center gap-1 sm:flex" aria-label="Studio navigation">
            <Button
              asChild
              size="sm"
              variant={isGalleries ? 'secondary' : 'ghost'}
              className={cn('gap-1.5', isGalleries && 'font-semibold')}
            >
              <Link to="/admin">
                <LayoutGrid className="size-3.5" />
                Galleries
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              variant={isSettings ? 'secondary' : 'ghost'}
              className={cn('gap-1.5', isSettings && 'font-semibold')}
            >
              <Link to="/admin/settings">
                <Settings className="size-3.5" />
                Settings
              </Link>
            </Button>
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <Button asChild size="icon-sm" variant="ghost" className="sm:hidden" title="Settings">
            <Link to="/admin/settings" aria-label="Studio Settings">
              <Settings className="size-4" />
            </Link>
          </Button>
          <ThemeToggle />
          <NotificationBell />
          {adminEmail ? (
            <Badge
              variant="outline"
              className="hidden h-7 rounded-[6px] px-2.5 font-mono text-[11px] text-muted-foreground lg:inline-flex"
            >
              {adminEmail}
            </Badge>
          ) : null}
          <Button variant="ghost" size="sm" onClick={onLogout}>
            <LogOut className="size-4" />
            <span className="hidden md:inline">Sign Out</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
