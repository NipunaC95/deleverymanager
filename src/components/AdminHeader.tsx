import { Link, useLocation } from 'react-router-dom';
import { CalendarDays, LayoutGrid, LogOut, Settings } from 'lucide-react';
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
  const isCalendar = location.pathname.startsWith('/admin/calendar');
  const isGalleries = !isSettings && !isCalendar;

  return (
    <header className="sticky top-0 z-30 min-h-[64px] border-b bg-card/95 py-2 backdrop-blur sm:h-[72px] sm:py-0">
      <div className="sf-container flex h-full flex-wrap items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2.5 sm:gap-6">
          <Link to="/admin" className="flex items-center gap-2.5 sm:gap-3">
            <span className="inline-flex size-7 items-center justify-center rounded-[6px] sf-graphite-surface font-mono text-xs font-semibold shadow-sm">
              DM
            </span>
            <span className="text-base font-semibold tracking-tight sm:text-lg">
              Delivery Manager
            </span>
          </Link>

          <nav className="flex items-center gap-1" aria-label="Studio navigation">
            <Button
              asChild
              size="sm"
              variant={isGalleries ? 'secondary' : 'ghost'}
              className={cn('gap-1.5 px-2.5 sm:px-3', isGalleries && 'font-semibold')}
            >
              <Link to="/admin" aria-label="Galleries">
                <LayoutGrid className="size-3.5" />
                <span className="hidden sm:inline">Galleries</span>
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              variant={isCalendar ? 'secondary' : 'ghost'}
              className={cn('gap-1.5 px-2.5 sm:px-3', isCalendar && 'font-semibold')}
            >
              <Link to="/admin/calendar" aria-label="Calendar">
                <CalendarDays className="size-3.5" />
                <span className="hidden sm:inline">Calendar</span>
              </Link>
            </Button>
          </nav>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <ThemeToggle />
          <NotificationBell />
          <Button
            asChild
            size="sm"
            variant={isSettings ? 'secondary' : 'outline'}
            className={cn('gap-1.5 px-2.5 sm:px-3', isSettings && 'font-semibold')}
          >
            <Link to="/admin/settings" aria-label="Studio Settings">
              <Settings className="size-3.5" />
              <span className="hidden sm:inline">Settings</span>
            </Link>
          </Button>
          {adminEmail ? (
            <Badge
              variant="outline"
              className="hidden h-7 rounded-[6px] px-2.5 font-mono text-[11px] text-muted-foreground lg:inline-flex"
            >
              {adminEmail}
            </Badge>
          ) : null}
          <Button variant="ghost" size="sm" onClick={onLogout} className="px-2.5 sm:px-3">
            <LogOut className="size-4" />
            <span className="hidden md:inline">Sign Out</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
