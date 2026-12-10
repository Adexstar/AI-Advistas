import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  BarChart3,
  Bell,
  Brain,
  Target,
  SlidersHorizontal,

  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Code2,
  CreditCard,
  Download,
  Home,
  ImageIcon,
  LayoutDashboard,
  LayoutGrid,
  LayoutTemplate,
  LogOut,
  Megaphone,
  Menu,
  Palette,
  PenTool,
  Plug,
  Plus,
  Search,
  Settings,
  Server,
  Shield,
  Store,
  Users,
  X,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { useAdmin } from "@/hooks/useAdmin";
import SidebarSearch from "@/components/sidebar/SidebarSearch";
import GlobalSearch from "@/components/GlobalSearch";
import MobileBottomNav from "@/components/MobileBottomNav";
import NotifyBadge from "@/components/ui/NotifyBadge";
import { CreateNewMenu } from "@/components/CreateNewMenu";
import { BrandMark } from "@/components/brand/BrandMark";
import { WORKSPACE_ROLES } from "@/lib/workspaceRoles";


type NavItem = {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  disabled?: boolean;
  notify?: number;
  soon?: boolean;
  hint?: string;
};

type NavGroup = { title: string; items: NavItem[] };

const navGroups: NavGroup[] = [
  {
    title: "Creative Workspace",
    items: [
      { name: "Create", href: "/create", icon: Home, hint: WORKSPACE_ROLES.create.description },
      { name: "Ad Studio", href: "/ad-studio", icon: Clapperboard, hint: WORKSPACE_ROLES.adStudio.description },
      { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { name: "Campaigns", href: "/campaigns", icon: Megaphone },
      { name: "Create Ad", href: "/create-ad", icon: Plus },
      { name: "Templates", href: "/templates", icon: LayoutTemplate },
      { name: "Visual Editor", href: "/visual-editor", icon: PenTool, hint: WORKSPACE_ROLES.visualEditor.description },
      { name: "Brand Kit", href: "/brand-kit", icon: Palette },
    ],
  },
  {
    title: "Operations",
    items: [
      { name: "Media Library", href: "/media-library", icon: ImageIcon },
      { name: "Analytics & Reports", href: "/analytics", icon: BarChart3 },
      { name: "Export Center", href: "/exports", icon: Download, soon: true },
      { name: "Integrations Hub", href: "/integrations", icon: Plug },
      { name: "Notifications", href: "/notifications", icon: Bell, soon: true },
      { name: "Automation Center", href: "/automation", icon: Zap, soon: true },
      { name: "Team Workspace", href: "/team", icon: Users, soon: true },
    ],
  },
  {
    title: "Account",
    items: [
      { name: "Settings", href: "/settings", icon: Settings },
      { name: "Billing", href: "/billing", icon: CreditCard },
    ],
  },
  {
    title: "Future",
    items: [
      { name: "Asset Marketplace", href: "/marketplace", icon: Store, badge: "Soon", disabled: true },
      { name: "Developer Center", href: "/developer", icon: Code2, badge: "Soon", disabled: true },
    ],
  },
];

/** Coming-soon pages stay routed but are not listed in the sidebar. */
const visibleNavGroups: NavGroup[] = navGroups
  .map((group) => ({ ...group, items: group.items.filter((item) => !item.soon && !item.disabled) }))
  .filter((group) => group.items.length > 0);

const adminNavItems: NavItem[] = [
  { name: "Overview", href: "/admin", icon: Shield },
  { name: "Users", href: "/admin/users", icon: Users },
  { name: "Template review", href: "/admin/templates", icon: LayoutTemplate },
  { name: "Imports", href: "/admin/templates/gallery", icon: LayoutGrid },
  { name: "Decisions", href: "/admin/decisions", icon: Brain },
  { name: "Analytics", href: "/admin/analytics", icon: BarChart3 },
  { name: "Playbooks", href: "/admin/playbooks", icon: Target },
  { name: "Providers", href: "/admin/providers", icon: Plug },
  { name: "Settings", href: "/admin/settings", icon: SlidersHorizontal },
  { name: "System", href: "/system", icon: Server },
];


const pageMeta: { match: (p: string) => boolean; title: string; description: string }[] = [
  { match: (p) => p.startsWith("/dashboard"), title: "Dashboard", description: "Overview of business performance." },
  { match: (p) => p.startsWith("/campaigns"), title: "Campaigns", description: "Track, pause, and edit running ads." },
  { match: (p) => p.startsWith("/template"), title: "Templates", description: "Browse and customize creative templates." },
  { match: (p) => p.startsWith("/visual-editor") || p.startsWith("/ad-editor"), title: "Visual Editor", description: WORKSPACE_ROLES.visualEditor.description },
  { match: (p) => p === "/create" || p.startsWith("/create?"), title: "Create", description: WORKSPACE_ROLES.create.description },
  { match: (p) => p.startsWith("/ad-studio"), title: "Ad Studio", description: WORKSPACE_ROLES.adStudio.description },
  { match: (p) => p.startsWith("/create-ad"), title: "Create ad", description: "Campaign setup" },
  { match: (p) => p.startsWith("/billing"), title: "Billing", description: "Manage your plan and credits." },
  { match: (p) => p.startsWith("/settings"), title: "Settings", description: "Preferences and account details." },
  { match: (p) => p.startsWith("/analytics"), title: "Analytics & Reports", description: "Track performance, analyze results, and grow your advertising impact." },
  { match: (p) => p.startsWith("/exports"), title: "Export Center", description: "Render creatives in every format and preset." },
  { match: (p) => p.startsWith("/integrations"), title: "Integrations Hub", description: "Connect your ad, creative and storage platforms." },
  { match: (p) => p.startsWith("/notifications"), title: "Notifications", description: "Every important signal, in one place." },
  { match: (p) => p.startsWith("/automation"), title: "Automation Center", description: "Operations dashboard for AdVista AI." },
  { match: (p) => p.startsWith("/team"), title: "Team Workspace", description: "Members, roles, permissions and approvals." },
  { match: (p) => p.startsWith("/marketplace"), title: "Asset Marketplace", description: "Templates, stock and brand packs." },
  { match: (p) => p.startsWith("/developer"), title: "Developer Center", description: "API keys, webhooks and SDKs." },
  { match: (p) => p.startsWith("/system"), title: "System", description: "Database, recent jobs, and which provider secrets are present." },
  { match: (p) => p.startsWith("/admin/users"), title: "Users", description: "Accounts, plans, and usage." },
  { match: (p) => p.startsWith("/admin/templates/gallery"), title: "Imports", description: "Save a source key, fetch templates, then approve them." },
  { match: (p) => p.startsWith("/admin/templates"), title: "Template review", description: "Approve a template and it appears in the library." },
  { match: (p) => p.startsWith("/admin/decisions"), title: "Decisions", description: "AI actions recorded for this workspace." },
  { match: (p) => p.startsWith("/admin/analytics"), title: "Analytics", description: "Growth and category trends from the live tables." },
  { match: (p) => p.startsWith("/admin/providers"), title: "Providers", description: "Which secrets are set, and whether a live check succeeds." },
  { match: (p) => p.startsWith("/admin/playbooks"), title: "Playbooks", description: "Category guidance the ad writer is asked to follow." },
  { match: (p) => p.startsWith("/admin/settings"), title: "Settings", description: "Workspace values. Some are stored and not enforced yet." },
  { match: (p) => p.startsWith("/admin"), title: "Overview", description: "Live counts and the review queue." },

];

const NavItemRow = ({
  item,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  onNavigate?: () => void;
}) => {
  const Icon = item.icon;

  if (item.disabled) {
    const disabled = (
      <div
        aria-disabled
        className={cn(
          "group flex cursor-not-allowed items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-sidebar-foreground/40",
          collapsed && "justify-center px-2"
        )}
      >
        <Icon className="h-[18px] w-[18px] shrink-0" />
        {!collapsed && (
          <>
            <span className="flex-1 text-truncate">{item.name}</span>
            {item.badge && (
              <Badge className="h-5 rounded-full bg-primary/20 px-2 text-[10px] font-semibold text-primary hover:bg-primary/20">
                {item.badge}
              </Badge>
            )}
          </>
        )}
      </div>
    );
    if (!collapsed) return disabled;
    return (
      <Tooltip delayDuration={100}>
        <TooltipTrigger asChild>{disabled}</TooltipTrigger>
        <TooltipContent side="right" className="font-medium">{item.name} · Coming soon</TooltipContent>
      </Tooltip>
    );
  }

  const link = (
    <NavLink
      to={item.href}
      onClick={onNavigate}
      end={item.href === "/dashboard" || item.href === "/admin" || item.href === "/create"}
      aria-disabled={item.soon || undefined}
      tabIndex={item.soon ? -1 : undefined}
      title={!collapsed && item.hint ? item.hint : undefined}
      className={({ isActive }) =>
        cn(
          "group flex items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-all",
          item.hint && !collapsed ? "min-h-10 py-2" : "h-10",
          collapsed && "h-10 justify-center px-0",
          item.soon && "pointer-events-none opacity-60",
          isActive
            ? "bg-primary text-primary-foreground shadow-sm"
            : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"
        )
      }
    >
      <Icon className={cn("h-[18px] w-[18px] shrink-0", item.hint && !collapsed && "mt-0.5 self-start")} />
      {!collapsed && (
        <>
          <span className="min-w-0 flex-1">
            <span className="block truncate">{item.name}</span>
            {item.hint && (
              <span className="mt-0.5 block text-[11px] font-normal leading-snug opacity-80">{item.hint}</span>
            )}
          </span>
          {item.soon ? (
            <span className="rounded-[10px] bg-primary/15 px-1.5 py-[2px] text-[9px] font-bold tracking-wide text-primary">
              SOON
            </span>
          ) : item.notify ? (
            <NotifyBadge count={item.notify} variant="unread" />
          ) : null}
          {item.badge && (
            <Badge variant="secondary" className="h-5 rounded-full bg-sidebar-accent px-2 text-[10px] font-semibold text-sidebar-foreground/70 hover:bg-sidebar-accent">
              {item.badge}
            </Badge>
          )}
        </>
      )}
    </NavLink>
  );
  if (!collapsed) return link;
  return (
    <Tooltip delayDuration={100}>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="right" className="max-w-[220px]">
          <p className="font-medium">{item.name}</p>
          {item.hint ? <p className="mt-1 text-xs font-normal leading-snug opacity-80">{item.hint}</p> : null}
        </TooltipContent>
    </Tooltip>
  );
};

const SidebarBody = ({
  collapsed,
  onToggleCollapse,
  onClose,
  isMobile = false,
  user,
  isAdmin,
  signOut,
  onOpenSearch,
}: {
  collapsed: boolean;
  onToggleCollapse?: () => void;
  onClose?: () => void;
  isMobile?: boolean;
  user: any;
  isAdmin: boolean;
  signOut: () => void;
  onOpenSearch: () => void;
}) => {
  const close = () => onClose?.();
  const planLabel = "Workspace";
  const displayName = user?.user_metadata?.display_name || user?.email?.split("@")[0] || "Welcome";

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col">
        {/* Sidebar Top — logo + actions */}
        <div className="sidebar-top">
          <div className={cn("flex items-center px-3", collapsed ? "h-auto flex-col gap-1 py-2" : "h-14")}>
            <NavLink to="/create" onClick={close} aria-label="AdVista" className={cn("flex min-w-0 items-center", collapsed ? "h-9 w-9 justify-center" : "gap-2.5")}>
              <BrandMark size={32} />
              {!collapsed && (
                <div className="min-w-0" aria-hidden="true">
                  <p className="text-truncate font-editor-heading text-base font-semibold tracking-tight text-sidebar-foreground">AdVista</p>
                  <p className="text-truncate text-[11px] font-medium text-sidebar-foreground/50">Advertising Studio</p>
                </div>
              )}
            </NavLink>
            {isMobile && (
              <Button variant="ghost" size="icon" className="ml-auto text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground" onClick={close}>
                <X className="h-5 w-5" />
              </Button>
            )}
            {!isMobile && onToggleCollapse && (
              <Button
                variant="ghost"
                size="icon"
                className={cn(
                  "h-8 w-8 shrink-0 text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                  collapsed ? undefined : "ml-auto"
                )}
                onClick={onToggleCollapse}
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-expanded={!collapsed}
              >
                {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
              </Button>
            )}
          </div>
          <div className={cn("px-3 pb-2", collapsed && "flex justify-center")}>
            <SidebarSearch onOpen={onOpenSearch} collapsed={collapsed} />
          </div>
          <div className={cn("px-3 pb-3", collapsed && "px-2")}>
            {collapsed ? (
              <Tooltip delayDuration={100}>
                <TooltipTrigger asChild>
                  <div>
                    <CreateNewMenu collapsed onNavigate={close} triggerClassName="flex h-10 w-full items-center justify-center rounded-lg bg-primary text-white shadow-none hover:bg-primary/90">
                      <Plus className="h-5 w-5" />
                    </CreateNewMenu>
                  </div>
                </TooltipTrigger>
                <TooltipContent side="right">Create New</TooltipContent>
              </Tooltip>
            ) : (
              <CreateNewMenu onNavigate={close} triggerClassName="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-semibold text-white shadow-none hover:bg-primary/90">
                <Plus className="h-4 w-4" />
                Create New
              </CreateNewMenu>
            )}
          </div>
        </div>

        {/* Sidebar Nav — scrolls */}
        <nav className="sidebar-nav">
          {visibleNavGroups.map((group, idx) => (
            <div key={group.title}>
              {!collapsed && group.title !== "Creative Workspace" && (
                <div className="border-t border-sidebar-border mx-3 my-2" />
              )}
              {!collapsed && (
                <p className="sidebar-section-label">{group.title}</p>
              )}
              {group.items.map((item) => (
                <NavItemRow key={item.name} item={item} collapsed={collapsed} onNavigate={close} />
              ))}
              {group.title === "Account" && isAdmin && (
                <>
                  {!collapsed && <div className="border-t border-sidebar-border mx-3 my-2" />}
                  {!collapsed && <p className="sidebar-section-label">Admin</p>}
                  {adminNavItems.map((item) => (
                    <NavItemRow key={item.name} item={item} collapsed={collapsed} onNavigate={close} />
                  ))}
                </>
              )}

            </div>
          ))}

          {/* Usage Widget */}
          {!collapsed && (
            <div className="mx-3 mt-4 rounded-2xl border border-sidebar-border bg-sidebar-accent p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="font-micro font-semibold text-sidebar-foreground">Plan</p>
                <Badge className="h-5 rounded-full bg-primary/20 px-2 text-[10px] text-primary hover:bg-primary/20">{planLabel}</Badge>
              </div>
              <p className="text-[11px] leading-relaxed text-sidebar-foreground/55">Campaign quotas are not connected to billing yet.</p>
              <Button asChild size="sm" className="mt-3 h-8 w-full rounded-lg bg-primary text-white shadow-none hover:bg-primary/90">
                <NavLink to="/billing" onClick={close}>Plans</NavLink>
              </Button>
            </div>
          )}
        </nav>

        {/* Sidebar Bottom — user card */}
        <div className="sidebar-bottom">
          {collapsed ? (
            <Tooltip delayDuration={100}>
              <TooltipTrigger asChild>
                <button
                  onClick={signOut}
                  className="grid h-10 w-full place-items-center rounded-lg text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                  aria-label="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">Sign out</TooltipContent>
            </Tooltip>
          ) : (
            <div className="flex items-center gap-3 rounded-lg bg-sidebar-accent p-2">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-[11px] font-bold text-white">
                {displayName.charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-truncate text-sm font-semibold text-sidebar-foreground">{displayName}</p>
                <p className="text-truncate text-[10px] text-sidebar-foreground/50">{planLabel}</p>
              </div>
              <Tooltip delayDuration={100}>
                <TooltipTrigger asChild>
                  <button
                    onClick={signOut}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sidebar-foreground/60 hover:bg-background/60 hover:text-sidebar-foreground"
                    aria-label="Sign out"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">Sign out</TooltipContent>
              </Tooltip>
            </div>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
};

const COLLAPSE_KEY = "advista.sidebar.collapsed";

const DashboardShell = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === "1"; } catch { return false; }
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const location = useLocation();
  const { signOut, user } = useAuth();
  const { isAdmin } = useAdmin();

  const activePage = pageMeta.find((item) => item.match(location.pathname)) || pageMeta[0];
  const library = location.pathname === "/templates";
  const admin = location.pathname === "/admin" || location.pathname.startsWith("/admin/") || location.pathname.startsWith("/system");
  const createAd = location.pathname === "/create-ad" || location.pathname.startsWith("/create-ad/");
  const createHome = location.pathname === "/create";
  const adStudio = location.pathname === "/ad-studio" || location.pathname.startsWith("/ad-studio/");

  useEffect(() => {
    document.body.classList.toggle("admin-surface", admin);
    return () => document.body.classList.remove("admin-surface");
  }, [admin]);

  const toggleCollapsed = () => {
    setCollapsed((current) => {
      const next = !current;
      try { localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0"); } catch { /* ignore */ }
      return next;
    });
  };
  const openSearch = () => setSearchOpen(true);

  // Prefetch adjacent routes in the background so navigation is instant.
  useEffect(() => {
    const idle = (cb: () => void) =>
      (window as any).requestIdleCallback ? (window as any).requestIdleCallback(cb) : setTimeout(cb, 400);
    idle(() => {
      import("@/pages/Campaigns").catch(() => {});
      import("@/pages/Templates").catch(() => {});
      import("@/pages/Dashboard").catch(() => {});
      import("@/pages/CreateAd").catch(() => {});
      import("@/pages/AdStudio").catch(() => {});
    });
  }, []);


  return (
    <div className={cn("app-shell bg-background", library && "library-surface", admin && "admin-surface", createAd && "create-ad-surface", (createHome || adStudio) && "create-home-surface")}>
      <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />

      {/* Top Bar — never scrolls, always visible */}
      <header className="top-bar z-50 border-b border-border/60 bg-background">
        {/* Mobile header (hamburger + logo + bell) */}
        <div className="flex h-[52px] items-center justify-between px-4 lg:hidden">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => setSidebarOpen(true)} className="h-8 w-8">
              <Menu className="h-5 w-5" />
            </Button>
            {library ? (
              <span className="text-base font-semibold text-foreground">Templates</span>
            ) : admin ? (
              <span className="text-base font-semibold">{activePage.title}</span>
            ) : (
            <NavLink to="/create" aria-label="AdVista" className="flex items-center gap-2">
              <BrandMark size={28} />
              <span aria-hidden="true" className="font-editor-heading text-sm font-semibold tracking-tight text-foreground">AdVista</span>
            </NavLink>
            )}
          </div>
          <div className="flex items-center gap-1">
            <Button asChild variant="ghost" size="icon" className="relative h-8 w-8">
              <NavLink to="/notifications" aria-label="Notifications">
                <Bell className="h-4 w-4" />
              </NavLink>
            </Button>
            <div className="grid h-8 w-8 place-items-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
              {user?.email?.charAt(0).toUpperCase() || "U"}
            </div>
          </div>
        </div>

        {/* Desktop header */}
        {createHome ? (
          <div className="hidden h-14 items-center gap-4 px-6 lg:flex">
            <div className="w-[9.5rem] shrink-0" aria-hidden />
            <button
              onClick={openSearch}
              className="mx-auto flex h-10 w-full max-w-xl items-center gap-2 rounded-xl border border-white/[0.06] bg-[#14141c] px-3 text-left text-sm text-white/45 transition hover:border-primary/40"
            >
              <Search className="h-4 w-4 shrink-0" />
              <span className="flex-1 truncate">Search templates or start a design</span>
              <kbd className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-white/50">⌘K</kbd>
            </button>
            <div className="flex shrink-0 items-center gap-2">
              <div className="grid h-9 w-9 place-items-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                {user?.email?.charAt(0).toUpperCase() || "U"}
              </div>
              <CreateNewMenu triggerClassName="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
                <Plus className="h-4 w-4" />
                Create design
              </CreateNewMenu>
            </div>
          </div>
        ) : (
          <div className="hidden h-14 items-center justify-between gap-4 px-6 lg:flex">
            <div className="min-w-0">
              <h2 className="font-page-title">{activePage.title}</h2>
              <p className="font-micro text-muted-foreground">{activePage.description}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                onClick={openSearch}
                className="flex h-9 w-56 items-center gap-2 rounded-lg border border-border bg-card px-3 text-left text-sm text-muted-foreground transition hover:border-primary/40"
              >
                <span className="flex-1 truncate">Search anything…</span>
                <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px]">⌘K</kbd>
              </button>
              <Button asChild variant="outline" size="icon" className="relative h-9 w-9 rounded-lg">
                <NavLink to="/notifications" aria-label="Notifications">
                  <Bell className="h-4 w-4" />
                </NavLink>
              </Button>
            </div>
          </div>
        )}
      </header>

      {/* Main Body — only .page-content scrolls */}
      <div className="main-body">
        {/* Mobile drawer */}
        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetContent
            side="left"
            className="w-[min(20rem,calc(100vw-3rem))] border-r-0 bg-sidebar p-0 text-sidebar-foreground shadow-2xl [&>button]:hidden lg:hidden"
          >
            <VisuallyHidden.Root>
              <SheetTitle>Navigation</SheetTitle>
              <SheetDescription>Main app navigation and account actions.</SheetDescription>
            </VisuallyHidden.Root>
            <SidebarBody
              collapsed={false}
              isMobile
              onClose={() => setSidebarOpen(false)}
              user={user}
              isAdmin={isAdmin}
              signOut={signOut}
              onOpenSearch={() => { setSidebarOpen(false); setSearchOpen(true); }}
            />
          </SheetContent>
        </Sheet>

        {/* Desktop sidebar — scrolls independently */}
        <aside
          className={cn(
            "sidebar border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-300",
            collapsed && "collapsed"
          )}
        >
          <SidebarBody
            collapsed={collapsed}
            onToggleCollapse={toggleCollapsed}
            user={user}
            isAdmin={isAdmin}
            signOut={signOut}
            onOpenSearch={openSearch}
          />
        </aside>

        {/* Page content — ONLY this scrolls */}
        <main className="page-content">
          <Outlet />
        </main>
      </div>

      <MobileBottomNav />
    </div>
  );
};

const DashboardLayout = () => <DashboardShell />;

export default DashboardLayout;
