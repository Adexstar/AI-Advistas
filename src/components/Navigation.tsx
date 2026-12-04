import { Button } from '@/components/ui/button';
import { Menu, X } from 'lucide-react';
import { useEffect, useState, type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';

const navigationLinks = [
  { label: 'Product', href: '#features' },
  { label: 'How it works', href: '#workflow' },
  { label: 'Pricing', href: '#pricing' },
] as const;

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

const Navigation = () => {
  const [isOpen, setIsOpen] = useState(false);
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  const goToWorkspace = () => {
    navigate('/create');
    setIsOpen(false);
  };

  const goToAuth = () => {
    navigate('/auth');
    setIsOpen(false);
  };

  const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const onHomeClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    setIsOpen(false);
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };

  const onSectionClick = () => {
    setIsOpen(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    const close = () => setIsOpen(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('hashchange', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('hashchange', close);
    };
  }, [isOpen]);

  const accountActions = loading ? (
    <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-b-transparent" role="status" aria-label="Checking sign-in" />
  ) : user ? (
    <Button onClick={goToWorkspace} className="rounded-full px-5">Open workspace</Button>
  ) : (
    <>
      <Button variant="ghost" className="rounded-full" onClick={goToAuth}>Sign in</Button>
      <Button onClick={goToAuth} className="rounded-full px-5">Start free</Button>
    </>
  );

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-border bg-card/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-[calc(0.75rem+env(safe-area-inset-top))] focus:z-[60] focus:rounded-full focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground"
      >
        Skip to content
      </a>
      <div className="page-container flex h-16 items-center gap-3">
        <a href="/" onClick={onHomeClick} className={`flex min-w-0 items-center gap-2.5 rounded-full ${focusRing}`}>
          <span className="landing-logo-mark" aria-hidden="true">
            <img src="/brand/logo-transparent.png" alt="" width={675} height={474} />
          </span>
          <span className="truncate text-lg font-semibold tracking-tight text-foreground">AdVista</span>
        </a>

        <nav aria-label="Primary" className="hidden min-w-0 flex-1 items-center justify-center md:flex">
          <ul className="flex items-center gap-1">
            {navigationLinks.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  className={`rounded-full px-3 py-2 text-sm font-medium text-foreground hover:bg-secondary ${focusRing}`}
                  onClick={onSectionClick}
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="ml-auto hidden items-center gap-2 md:flex">
          {accountActions}
        </div>

        <div className="ml-auto flex items-center gap-2 md:hidden">
          {!loading && !user && (
            <Button onClick={goToAuth} size="sm" className="rounded-full px-4">Start free</Button>
          )}
          {!loading && user && (
            <Button onClick={goToWorkspace} size="sm" className="rounded-full px-4">Open workspace</Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-expanded={isOpen}
            aria-controls="landing-menu"
            aria-label={isOpen ? 'Close menu' : 'Open menu'}
            className="rounded-full border border-border"
            onClick={() => setIsOpen((current) => !current)}
          >
            {isOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </Button>
        </div>
      </div>

      {isOpen && (
        <nav id="landing-menu" aria-label="Mobile" className="border-t border-border bg-card md:hidden">
          <ul className="page-container space-y-1 py-3">
            {navigationLinks.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  className={`block rounded-2xl px-3 py-3 text-base font-medium text-foreground hover:bg-secondary ${focusRing}`}
                  onClick={onSectionClick}
                >
                  {link.label}
                </a>
              </li>
            ))}
            {!loading && !user && (
              <li className="pt-2">
                <Button variant="outline" className="w-full rounded-full" onClick={goToAuth}>Sign in</Button>
              </li>
            )}
          </ul>
        </nav>
      )}
    </header>
  );
};

export default Navigation;
