import { Link } from 'react-router-dom';

const columns = [
  {
    title: 'Product',
    links: [
      { name: 'What you can do', href: '#features' },
      { name: 'How it works', href: '#workflow' },
      { name: 'Pricing', href: '#pricing' },
    ],
  },
  {
    title: 'Account',
    links: [
      { name: 'Sign in', href: '/auth' },
      { name: 'Start free', href: '/auth' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { name: 'Privacy Policy', href: '/legal/privacy' },
      { name: 'Terms of Service', href: '/legal/terms' },
      { name: 'Cookie Policy', href: '/legal/cookies' },
    ],
  },
] as const;

const linkClass = 'text-sm text-white/85 underline-offset-4 hover:text-white hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[hsl(252_100%_88%)]';

const Footer = () => {
  return (
    <footer className="landing-footer bg-[hsl(250_42%_16%)] text-white">
      <div className="page-container py-14 md:py-16">
        <div className="grid gap-10 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)] md:gap-16">
          <div className="max-w-sm">
            <div className="inline-flex rounded-2xl bg-white px-4 py-3">
              <img
                src="/brand/logo-transparent.png"
                alt="AdVista"
                width={675}
                height={474}
                className="h-[4.75rem] w-auto"
              />
            </div>
            <p className="mt-5 text-sm leading-6 text-white/85">
              AdVista is a workspace for creating an ad, editing it, and running the campaign. Sending it to a social network is coming soon.
            </p>
          </div>

          <div className="grid gap-8 sm:grid-cols-3">
            {columns.map((column) => (
              <nav key={column.title} aria-label={column.title}>
                <h2 className="text-sm font-semibold text-white">{column.title}</h2>
                <ul className="mt-4 space-y-3">
                  {column.links.map((link) => (
                    <li key={link.name}>
                      {link.href.startsWith('/') ? (
                        <Link to={link.href} className={linkClass}>{link.name}</Link>
                      ) : (
                        <a href={link.href} className={linkClass}>{link.name}</a>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>

        <p className="mt-12 border-t border-white/15 pt-6 text-sm text-white/75">
          © 2026 AdVista. All rights reserved.
        </p>
      </div>
    </footer>
  );
};

export default Footer;
