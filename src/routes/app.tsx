import { pageHead } from "../lib/page-head";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  Bot,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CircleDollarSign,
  Clock3,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  FormInput,
  Inbox,
  LayoutDashboard,
  Link2,
  LogOut,
  Mail,
  Menu,
  MessageSquareText,
  MoreHorizontal,
  PhoneCall,
  Play,
  Plus,
  Search,
  Settings,
  Sparkles,
  UserPlus,
  Users,
  WandSparkles,
  X,
  Zap,
} from "lucide-react";
import { availableSlots, useAppStore, type AppointmentStatus, type BusinessForm, type FormField, type MemberAccess, type PaymentMethod, type Staff } from "../lib/app-store";
import { businessDate, calendarWeekStart, shiftCalendarDate } from "../lib/business-date";
import { previewCustomerCsv, type CustomerImportRow } from "../lib/customer-csv";
import { csvCell } from "../lib/csv-cell";
import { useAuth } from "../lib/auth-context";
import { invokeBackend } from "../integrations/supabase/backend";
import { supabase } from "../integrations/supabase/client";
import { RescheduleSlotPicker, type ReplacementAvailability, type ReplacementSlot } from "../components/RescheduleSlotPicker";
import { BookingPageEditor, type PageDraft } from "../components/BookingPageEditor";
import { ScheduleExceptions } from "../components/ScheduleExceptions";
import { ServiceIntakeSettings } from "../components/ServiceIntakeSettings";

type Section =
  | "Overview"
  | "Calendar"
  | "Bookings"
  | "Booking Page"
  | "Customers"
  | "Services"
  | "Team"
  | "Messages"
  | "Phone & AI"
  | "Forms"
  | "Automations"
  | "Payments"
  | "Analytics"
  | "Integrations"
  | "Settings";

const sectionSlugs: Record<Section, string> = {
  Overview: "overview", Calendar: "calendar", Bookings: "bookings", "Booking Page": "booking-page",
  Customers: "customers", Services: "services", Team: "team", Messages: "messages", "Phone & AI": "phone-ai",
  Forms: "forms", Automations: "automations", Payments: "payments", Analytics: "analytics",
  Integrations: "integrations", Settings: "settings",
};
const sectionFromSlug = (value: unknown): Section =>
  (Object.entries(sectionSlugs).find(([, slug]) => slug === value)?.[0] as Section | undefined) ?? "Overview";

export const Route = createFileRoute("/app")({
  validateSearch: (search: Record<string, unknown>): { section?: string | undefined; record?: string | undefined; action?: "new-booking" | undefined } => ({
    section: typeof search["section"] === "string" ? search["section"] : undefined,
    record: typeof search["record"] === "string" ? search["record"] : undefined,
    action: search["action"] === "new-booking" ? "new-booking" as const : undefined,
  }),
  head: () => pageHead("Avello \u2014 Business workspace", "Manage your Avello appointments, customers, team, payments, and business analytics."),
  component: Dashboard,
});

const navigation: { label: Section; icon: typeof LayoutDashboard; group: "Operate" | "Setup" | "Engage" | "Business" }[] = [
  { label: "Overview", icon: LayoutDashboard, group: "Operate" },
  { label: "Calendar", icon: CalendarDays, group: "Operate" },
  { label: "Bookings", icon: Clock3, group: "Operate" },
  { label: "Customers", icon: Users, group: "Operate" },
  { label: "Booking Page", icon: ExternalLink, group: "Setup" },
  { label: "Services", icon: Sparkles, group: "Setup" },
  { label: "Team", icon: UserPlus, group: "Setup" },
  { label: "Forms", icon: FormInput, group: "Setup" },
  { label: "Messages", icon: MessageSquareText, group: "Engage" },
  { label: "Phone & AI", icon: PhoneCall, group: "Engage" },
  { label: "Automations", icon: WandSparkles, group: "Engage" },
  { label: "Integrations", icon: Link2, group: "Engage" },
  { label: "Payments", icon: CreditCard, group: "Business" },
  { label: "Analytics", icon: Activity, group: "Business" },
  { label: "Settings", icon: Settings, group: "Business" },
];
const navigationGroups = ["Operate", "Setup", "Engage", "Business"] as const;
type SectionTarget = { record?: string; action?: "new-booking" };
type OpenSection = (section: Section, target?: SectionTarget) => void;
const BookingActivityChart = lazy(() => import("../components/BookingActivityChart").catch(() => ({
  default: () => <div className="activity-placeholder" role="status">Chart unavailable. View the daily counts below.</div>,
})));
const compactSections: Section[] = ["Overview", "Calendar", "Bookings", "Customers"];

function Dashboard() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const { user, loading: authLoading, signOut } = useAuth();
  const { workspace, businessChoices, switchBusiness, isPreview, isLoading, loadError } = useAppStore();
  const [switchError, setSwitchError] = useState("");
  const accountName = typeof user?.user_metadata?.["full_name"] === "string" && user.user_metadata["full_name"].trim()
    ? user.user_metadata["full_name"].trim() : user?.email ?? "Account";
  const section = sectionFromSlug(search.section);
  const [mobileOpen, setMobileOpen] = useState(false);
  const drawerTriggerRef = useRef<HTMLButtonElement>(null);
  const closeMenuRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!mobileOpen) return;
    const compact = window.matchMedia("(max-width: 900px)");
    const close = () => setMobileOpen(false);
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const priorOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeMenuRef.current?.focus();
    compact.addEventListener("change", close);
    document.addEventListener("keydown", handleKey);
    return () => {
      compact.removeEventListener("change", close);
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = priorOverflow;
      if (compact.matches) drawerTriggerRef.current?.focus();
    };
  }, [mobileOpen]);
  const [hasMembership, setHasMembership] = useState<boolean | null>(null);
  const canView = (label: Section) => {
    if (workspace.memberRole === "owner") return true;
    const permission = workspace.memberPermissions;
    if (["Calendar", "Bookings", "Customers"].includes(label)) return permission["can_manage_customers"] === true;
    if (label === "Services") return permission["can_manage_services"] === true;
    if (label === "Team") return permission["can_manage_staff"] === true;
    if (label === "Messages") return permission["can_manage_messages"] === true;
    if (label === "Forms") return permission["can_manage_forms"] === true;
    if (label === "Automations") return permission["can_manage_automations"] === true;
    if (label === "Payments") return permission["can_manage_billing"] === true;
    if (label === "Analytics") return permission["can_view_analytics"] === true;
    return label === "Booking Page";
  };
  const visibleNavigation = navigation.filter((item) => canView(item.label));
  const compactNavigation = visibleNavigation.filter((item) => compactSections.includes(item.label));
  const openNavigation = (event: React.MouseEvent<HTMLButtonElement>) => {
    drawerTriggerRef.current = event.currentTarget;
    setMobileOpen(true);
  };
  useEffect(() => {
    if (workspace.business.id && !canView(section)) {
      void navigate({ to: "/app", search: { section: sectionSlugs[visibleNavigation[0]?.label ?? "Booking Page"] }, replace: true });
    }
  }, [section, workspace.business.id, workspace.memberRole, workspace.memberPermissions]);
  const openSection: OpenSection = (target, destination) => {
    if (!canView(target)) return;
    void navigate({ to: "/app", search: { section: sectionSlugs[target], ...destination } });
    setMobileOpen(false);
  };
  useEffect(() => {
    if (!authLoading && !user) navigate({ to: "/login", replace: true });
  }, [authLoading, navigate, user]);
  useEffect(() => {
    if (!authLoading && user && !isLoading && !workspace.business.id) {
      void supabase.from("business_members").select("role,all_locations").eq("active", true).order("created_at").limit(1)
        .then(({ data, error }) => {
          if (error) { setHasMembership(true); return; }
          if (data?.[0]?.role === "staff" || (data?.[0]?.role === "manager" && !data[0].all_locations)) void navigate({ to: "/staff", replace: true });
          else if (!data?.length) void navigate({ to: "/onboarding", replace: true });
          else setHasMembership(true);
        });
    }
  }, [authLoading, isLoading, navigate, user, workspace.business.id]);
  if (authLoading || !user || isLoading)
    return <div className="app-loading" role="status">Loading your workspace…</div>;
  if (!workspace.business.id) return <main className="dashboard-content" style={{ maxWidth: 760, margin: "auto" }}>
    {hasMembership ? <section className="panel"><h1>Workspace unavailable</h1><p>{loadError || "This account has a membership, but the full dashboard could not load."}</p></section> : <p>Checking your workspace access…</p>}
  </main>;
  return (
    <div className="app-layout">
      <a className="workspace-skip-link" href="#workspace-main" tabIndex={mobileOpen ? -1 : undefined}>Skip to workspace content</a>
      {mobileOpen && <div className="workspace-drawer-scrim" aria-hidden="true" onClick={() => setMobileOpen(false)} />}
      <aside id="workspace-navigation" aria-label="Workspace navigation" className={mobileOpen ? "app-sidebar mobile-open" : "app-sidebar"}>
        <div className="app-logo">
          <span className="avello-logo">A</span>
          <b>Avello</b>
          <button ref={closeMenuRef} aria-label="Close navigation" onClick={() => setMobileOpen(false)}>
            <X size={18} />
          </button>
        </div>
        <div className="business-switch">
          <span className="business-avatar">{initials(workspace.business.name)}</span>
          <span>
            {businessChoices.length > 1 ? <select aria-label="Current business" value={workspace.business.id} onChange={(event) => { setSwitchError(""); void switchBusiness(event.target.value).catch((caught) => setSwitchError(caught instanceof Error ? caught.message : "Business could not be loaded.")); }}>{businessChoices.map((business) => <option key={business.id} value={business.id}>{business.name} · {business.role}</option>)}</select> : <b>{workspace.business.name}</b>}
            <small>Business workspace</small>
          </span>
        </div>
        {switchError && <p className="booking-error" role="alert">{switchError}</p>}
        <nav aria-label="All workspace sections">
          {navigationGroups.map((group) => {
            const items = visibleNavigation.filter((item) => item.group === group);
            return items.length ? <div className="nav-group" key={group}><span className="nav-group-label">{group}</span>{items.map(({ label, icon: Icon }) => (
              <button key={label} aria-current={section === label ? "page" : undefined} className={section === label ? "active" : ""} onClick={() => openSection(label)}><Icon size={18} />{label}</button>
            ))}</div> : null;
          })}
        </nav>
        <div className="sidebar-bottom">
          <button onClick={() => void signOut()}>
            <LogOut size={18} />
            Sign out
          </button>
          <div className="user-chip">
            <span>{initials(accountName)}</span>
            <div>
              <b>{accountName}</b>
              <small>{user.email}</small>
            </div>
          </div>
        </div>
      </aside>
      <div className="app-main" inert={mobileOpen}>
        <header className="app-topbar">
          <button className="app-menu" aria-label="Open navigation" aria-controls="workspace-navigation" aria-expanded={mobileOpen} onClick={openNavigation}>
            <Menu size={20} />
          </button>
          <WorkspaceSearch onNavigate={openSection} visibleSections={visibleNavigation.map((item) => item.label)} />
          <div className="top-actions">
            <Link
              to="/book/$slug"
              params={{ slug: workspace.business.slug }}
              target="_blank"
              className="view-booking"
            >
              <ExternalLink size={15} /> Booking page
            </Link>
            <span className="top-avatar">{initials(accountName)}</span>
          </div>
        </header>
        {isPreview && (
          <div className="preview-banner">
            <Sparkles size={14} />
            <span>
              <b>Preview workspace</b> — changes are saved in this browser until the production
              Supabase schema is created in Lovable.
            </span>
          </div>
        )}
        <main id="workspace-main" className="dashboard-content" tabIndex={-1}>
          <SectionView section={canView(section) ? section : visibleNavigation[0]?.label ?? "Booking Page"} onNavigate={openSection} />
        </main>
        <nav className="workspace-quick-nav" aria-label="Quick workspace navigation">
          {compactNavigation.map(({ label, icon: Icon }) => (
            <button key={label} type="button" aria-current={section === label ? "page" : undefined} onClick={() => openSection(label)}>
              <Icon size={20} aria-hidden="true" /><span>{label}</span>
            </button>
          ))}
          <button type="button" aria-controls="workspace-navigation" aria-expanded={mobileOpen} onClick={openNavigation}>
            <MoreHorizontal size={20} aria-hidden="true" /><span>More</span>
          </button>
        </nav>
      </div>
    </div>
  );
}

function WorkspaceSearch({ onNavigate, visibleSections }: { onNavigate: OpenSection; visibleSections: Section[] }) {
  const { workspace } = useAppStore();
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable], [role='dialog']")) return;
      if (inputRef.current && !inputRef.current.closest("[inert]")) {
        event.preventDefault(); inputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleShortcut);
    return () => document.removeEventListener("keydown", handleShortcut);
  }, []);
  const normalized = query.trim().toLowerCase();
  const results = normalized ? [
    ...visibleSections.filter((label) => label.toLowerCase().includes(normalized)).map((label) => ({ key: `section-${label}`, label, detail: "Workspace", section: label })),
    ...(visibleSections.includes("Customers") ? workspace.customers.filter((item) => `${item.name} ${item.email} ${item.phone}`.toLowerCase().includes(normalized)).slice(0, 4).map((item) => ({ key: `customer-${item.id}`, label: item.name, detail: item.email || "Customer", section: "Customers" as Section })) : []),
    ...(visibleSections.includes("Services") ? workspace.services.filter((item) => item.name.toLowerCase().includes(normalized)).slice(0, 3).map((item) => ({ key: `service-${item.id}`, label: item.name, detail: item.active ? "Active service" : "Inactive service", section: "Services" as Section })) : []),
  ].slice(0, 8) : [];
  const expanded = focused && Boolean(normalized);
  const activeResult = expanded ? results[activeIndex] : undefined;
  const closeResults = () => { setFocused(false); setActiveIndex(-1); };
  const selectResult = (result: (typeof results)[number]) => {
    const record = result.key.startsWith("customer-") || result.key.startsWith("service-") ? result.key.slice(result.key.indexOf("-") + 1) : undefined;
    onNavigate(result.section, record ? { record } : undefined);
    setQuery("");
    closeResults();
    document.getElementById("workspace-main")?.focus({ preventScroll: true });
  };
  const handleSearchKeys = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && expanded) {
      event.preventDefault();
      closeResults();
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && results.length) {
      event.preventDefault();
      setFocused(true);
      const offset = event.key === "ArrowDown" ? 1 : -1;
      const next = activeIndex < 0 ? (offset === 1 ? 0 : results.length - 1) : (activeIndex + offset + results.length) % results.length;
      setActiveIndex(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && activeResult) {
      event.preventDefault();
      selectResult(activeResult);
    }
  };
  return <div className="workspace-search">
    <div className="global-search">
      <Search size={16} aria-hidden="true" />
      <input ref={inputRef} role="combobox" aria-label="Search workspace" aria-expanded={expanded} aria-controls={expanded ? listId : undefined}
        aria-autocomplete="list" aria-activedescendant={activeResult ? `${listId}-${activeIndex}` : undefined}
        autoComplete="off" spellCheck={false} value={query} onFocus={() => setFocused(true)} onBlur={closeResults}
        onChange={(event) => { setQuery(event.target.value); setActiveIndex(-1); setFocused(true); }} onKeyDown={handleSearchKeys} placeholder="Search workspace…" />
      <kbd aria-hidden="true">/</kbd>
    </div>
    {expanded && <div className="workspace-search-results">
      <div id={listId} role="listbox" aria-label="Workspace search results">
        {results.map((result, index) => <button type="button" role="option" tabIndex={-1} id={`${listId}-${index}`} aria-selected={index === activeIndex}
          key={result.key} onMouseDown={(event) => event.preventDefault()} onClick={() => selectResult(result)}>
          <span><b>{result.label}</b><small>{result.detail}</small></span><ArrowRight size={14} aria-hidden="true" />
        </button>)}
      </div>
      {!results.length && <p role="status">No matching pages, customers, or services.</p>}
    </div>}
  </div>;
}

function SectionView({
  section,
  onNavigate,
}: {
  section: Section;
  onNavigate: OpenSection;
}) {
  if (section === "Overview") return <Overview onNavigate={onNavigate} />;
  if (section === "Calendar") return <CalendarWorkspace />;
  if (section === "Bookings") return <Bookings title={section} />;
  if (section === "Booking Page") return <BookingTools />;
  if (section === "Customers") return <Customers />;
  if (section === "Services") return <Services />;
  if (section === "Team") return <Team />;
  if (section === "Integrations") return <Integrations />;
  if (section === "Messages") return <Messages />;
  if (section === "Phone & AI") return <PhoneAi />;
  if (section === "Forms") return <Forms />;
  if (section === "Automations") return <Automations />;
  if (section === "Payments") return <Payments />;
  if (section === "Analytics") return <Analytics />;
  if (section === "Settings") return <BusinessSettings />;
  return <ComingSoon section={section} />;
}

function PageHeader({
  eyebrow,
  title,
  copy,
  action,
}: {
  eyebrow?: string;
  title: string;
  copy: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        {eyebrow && <span>{eyebrow}</span>}
        <h1>{title}</h1>
        <p>{copy}</p>
      </div>
      {action}
    </div>
  );
}

function Overview({ onNavigate }: { onNavigate: OpenSection }) {
  const { workspace } = useAppStore();
  const [shareMessage, setShareMessage] = useState("");
  const today = businessDate(workspace.business.timezone);
  const todays = workspace.appointments.filter(
    (item) => item.date === today && item.status !== "cancelled",
  );
  const revenue = workspace.appointments
    .filter((item) => item.status !== "cancelled")
    .reduce(
      (sum, item) =>
        sum + (item.bookedTotal ?? workspace.services.find((service) => service.id === item.serviceId)?.price ?? 0),
      0,
    );
  const chart = Array.from({ length: 7 }, (_, offset) => {
    const date = shiftCalendarDate(today, offset - 6);
    const value = new Date(`${date}T12:00:00Z`);
    return {
      day: value.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }),
      bookings: workspace.appointments.filter(
        (appointment) => appointment.date === date && appointment.status !== "cancelled",
      ).length,
    };
  });
  const completedSetup = [Boolean(workspace.business.name), workspace.services.length > 0, Object.values(workspace.business.hours).some((item) => item.enabled), workspace.staff.length > 0, Boolean(workspace.business.bookingPagePublished)].filter(Boolean).length;
  const chartPeak = Math.max(1, ...chart.map((day) => day.bookings));
  const activeAppointments = workspace.appointments.filter((item) => item.status !== "cancelled");
  const revenueLabel = new Intl.NumberFormat("en-US", { style: "currency", currency: workspace.business.currency ?? "USD", maximumFractionDigits: 2 }).format(revenue);
  const bookingRate = activeAppointments.length ? `${Math.round((activeAppointments.filter((item) => item.status === "confirmed" || item.status === "completed").length / activeAppointments.length) * 100)}%` : "—";
  const setupItems = [
    { label: "Business profile", done: Boolean(workspace.business.name), section: "Settings" as Section },
    { label: "Create your first service", done: workspace.services.length > 0, section: "Services" as Section },
    { label: "Set your availability", done: Object.values(workspace.business.hours).some((item) => item.enabled), section: "Calendar" as Section },
    { label: "Add a team member", done: workspace.staff.length > 0, section: "Team" as Section },
    { label: "Publish booking page", done: Boolean(workspace.business.bookingPagePublished), section: "Booking Page" as Section },
  ];
  return (
    <>
      <PageHeader
        eyebrow={new Date().toLocaleDateString("en-US", { timeZone: workspace.business.timezone, weekday: "long", month: "long", day: "numeric" }).toUpperCase()}
        title={`Welcome to ${workspace.business.name}`}
        copy="Here’s what’s happening across your business today."
        action={
          <button className="solid-action" onClick={() => onNavigate("Bookings", { action: "new-booking" })}>
            <Plus size={16} />
            New booking
          </button>
        }
      />
      <div className="metric-grid">
        <Metric
          label="Today’s bookings"
          value={String(todays.length)}
          trend="Loaded sessions · business timezone"
          icon={CalendarDays}
        />
        <Metric
          label="Loaded customers"
          value={String(workspace.customers.length)}
          trend="Newest authorized customer records"
          icon={Users}
        />
        <Metric
          label="Booked revenue"
          value={revenueLabel}
          trend="Across loaded active appointments"
          icon={CircleDollarSign}
        />
        <Metric label="Confirmation rate" value={bookingRate} trend={activeAppointments.length ? "Across loaded active bookings" : "No booking data yet"} icon={Activity} />
      </div>
      <div className="overview-grid">
        <section className="panel chart-panel">
          <div className="panel-heading">
            <div>
              <h2>Booking activity</h2>
              <p>Active bookings over the last 7 days</p>
            </div>
            <span className="date-filter">Last 7 days</span>
          </div>
          <div className="chart-box">
            <Suspense fallback={<div className="activity-placeholder" role="status">Loading booking activity…</div>}>
              <BookingActivityChart data={chart} peak={chartPeak} />
            </Suspense>
          </div>
          <details className="activity-counts">
            <summary>View daily counts</summary>
            <dl>{chart.map(({ day, bookings }) => <div key={day}><dt>{day}</dt><dd>{bookings}</dd></div>)}</dl>
          </details>
        </section>
        <section className="panel today-panel">
          <div className="panel-heading">
            <div>
              <h2>Today’s schedule</h2>
              <p>{todays.length} {todays.length === 1 ? "appointment" : "appointments"}</p>
            </div>
            <button onClick={() => onNavigate("Calendar")}>View calendar</button>
          </div>
          {todays.map((item) => (
            <AppointmentRow key={item.id} id={item.id} />
          ))}
        </section>
      </div>
      <div className="overview-grid lower">
        <section className="panel setup-panel">
          <div className="panel-heading">
            <div>
              <h2>Finish setting up Avello</h2>
              <p>Complete these steps to start accepting bookings.</p>
            </div>
            <b>{completedSetup} of 5</b>
          </div>
          <div className="progress-track">
            <i style={{ width: `${completedSetup * 20}%` }} />
          </div>
          {setupItems.map((item, index) => (
            <button
              className={item.done ? "setup-row done" : "setup-row"}
              key={item.label}
              onClick={() => onNavigate(item.section)}
            >
              <span>{item.done ? <Check size={13} /> : index + 1}</span>
              {item.label}
              <ChevronDown size={14} />
            </button>
          ))}
        </section>
        <section className="panel quick-panel">
          <div className="panel-heading">
            <div>
              <h2>Quick actions</h2>
              <p>Common tasks, one click away.</p>
            </div>
          </div>
          <div className="quick-grid">
            <Quick icon={Plus} label="New booking" onClick={() => onNavigate("Bookings", { action: "new-booking" })} />
            <Quick icon={Users} label="Add customer" onClick={() => onNavigate("Customers")} />
            <Quick icon={Sparkles} label="Create service" onClick={() => onNavigate("Services")} />
            <Quick
              icon={Copy}
              label="Share booking link"
              onClick={() => {
                if (!workspace.business.bookingPagePublished) {
                  setShareMessage("Publish your booking page before sharing its link.");
                  onNavigate("Booking Page");
                  return;
                }
                if (!navigator.clipboard?.writeText) {
                  setShareMessage("Clipboard access is unavailable. Open Booking Page to copy the link manually.");
                  return;
                }
                void navigator.clipboard.writeText(`${location.origin}/book/${workspace.business.slug}`)
                  .then(() => setShareMessage("Booking link copied."))
                  .catch(() => setShareMessage("Could not copy the link. Open Booking Page to copy it manually."));
              }}
            />
          </div>
          {shareMessage && <p role="status">{shareMessage}</p>}
        </section>
      </div>
    </>
  );
}

function Metric({
  label,
  value,
  trend,
  icon: Icon,
}: {
  label: string;
  value: string;
  trend: string;
  icon: typeof CalendarDays;
}) {
  return (
    <div className="metric-card">
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{trend}</small>
      </div>
      <i>
        <Icon size={19} />
      </i>
    </div>
  );
}
function Quick({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Plus;
  label: string;
  onClick: () => void;
}) {
  return (
    <button className="quick-action" onClick={onClick}>
      <Icon size={19} />
      <span>{label}</span>
    </button>
  );
}
function AppointmentRow({ id }: { id: string }) {
  const { workspace } = useAppStore();
  const appointment = workspace.appointments.find((item) => item.id === id);
  if (!appointment) return null;
  const customer = workspace.customers.find((item) => item.id === appointment.customerId);
  const service = workspace.services.find((item) => item.id === appointment.serviceId);
  return (
    <div className="appointment-row">
      <time>{prettyTime(appointment.time)}</time>
      <i style={{ background: service?.color }} />
      <div>
        <b>{customer?.name}</b>
        <small>
          {service?.name} · {appointment.duration} min
        </small>
      </div>
      <span className={`status ${appointment.status}`}>{appointment.status}</span>
    </div>
  );
}

function AppointmentDetailsModal({ appointmentId, onClose }: { appointmentId: string; onClose: () => void }) {
  const { workspace } = useAppStore();
  const [copied, setCopied] = useState(false);
  const appointment = workspace.appointments.find((item) => item.id === appointmentId);
  if (!appointment) return null;
  const customer = workspace.customers.find((item) => item.id === appointment.customerId);
  const service = workspace.services.find((item) => item.id === appointment.serviceId);
  const staff = workspace.staff.find((item) => item.id === appointment.staffId);
  const intakeSubmissions = workspace.formSubmissions.filter((item) => item.appointmentId === appointment.id);
  const bookedDate = appointment.createdAt ? new Date(appointment.createdAt) : null;
  const bookedAt = bookedDate && !Number.isNaN(bookedDate.getTime()) ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: workspace.business.timezone }).format(bookedDate) : "Unknown";
  const copySummary = async () => {
    const summary = [service?.name ?? "Appointment", `${formatDate(appointment.date)} at ${prettyTime(appointment.time)}`, `${appointment.duration} minutes`, `Customer: ${customer?.name ?? "Unknown"}`, `Staff: ${staff?.name ?? "Unassigned"}`, `Status: ${appointment.status}`].join("\n");
    try { await navigator.clipboard.writeText(summary); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { setCopied(false); }
  };
  return <Modal title="Appointment details" onClose={onClose}>
    <div className="appointment-detail-hero"><span className={`status ${appointment.status}`}>{appointment.status}</span><div><b>{service?.name ?? "Appointment"}</b><p>{formatDate(appointment.date)} at {prettyTime(appointment.time)} · {appointment.duration} min</p></div></div>
    <dl className="appointment-detail-list">
      <div><dt>Customer</dt><dd>{customer?.name ?? "Unknown customer"}</dd></div>
      <div><dt>Email</dt><dd>{customer?.email ? <a href={`mailto:${customer.email}`}>{customer.email}</a> : "Not provided"}</dd></div>
      <div><dt>Phone</dt><dd>{customer?.phone ? <a href={`tel:${customer.phone}`}>{customer.phone}</a> : "Not provided"}</dd></div>
      <div><dt>Staff</dt><dd>{staff?.name ?? "Unassigned"}</dd></div>
      <div><dt>Source</dt><dd>{appointment.source === "booking-page" ? "Booking page" : "Dashboard"}</dd></div>
      <div><dt>Booked</dt><dd>{bookedAt}</dd></div>
      {Number.isFinite(appointment.bookedTotal) && <div><dt>Booking value</dt><dd>{new Intl.NumberFormat("en-US", { style: "currency", currency: workspace.business.currency ?? "USD" }).format(appointment.bookedTotal!)}</dd></div>}
      {appointment.notes && <div><dt>Booking notes</dt><dd>{appointment.notes}</dd></div>}
      {customer?.notes && <div><dt>Customer notes</dt><dd>{customer.notes}</dd></div>}
    </dl>
    {intakeSubmissions.length > 0 && <section className="appointment-intake"><h3>Intake answers</h3>{intakeSubmissions.map((submission) => <dl key={submission.id}>{submission.fields.map((field) => { const answer = submission.answers[field.id]; return <div key={field.id}><dt>{field.label}</dt><dd>{typeof answer === "boolean" ? (answer ? "Yes" : "No") : String(answer || "Not answered")}</dd></div>; })}</dl>)}</section>}
    <div className="appointment-detail-actions"><button type="button" className="secondary-action" onClick={() => void copySummary()}>{copied ? "Copied" : "Copy summary"}</button><button type="button" className="secondary-action" onClick={onClose}>Close</button></div>
  </Modal>;
}

const localMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

function CalendarWorkspace() {
  const { workspace, addBlockedTime, removeBlockedTime } = useAppStore();
  const [view, setView] = useState<"day" | "week" | "month">("week");
  const [selectedDay, setSelectedDay] = useState(() => businessDate(workspace.business.timezone));
  const [specialHoursLocationId, setSpecialHoursLocationId] = useState(workspace.business.defaultLocationId ?? "");
  const specialHoursLocation = workspace.locations.find((location) => location.id === specialHoursLocationId)
    ?? workspace.locations[0];
  const [show, setShow] = useState(false);
  const [detailId, setDetailId] = useState("");
  const [error, setError] = useState("");
  const weekStart = calendarWeekStart(selectedDay);
  const [form, setForm] = useState({
    staffId: "",
    date: businessDate(workspace.business.timezone),
    start: "12:00",
    end: "13:00",
    reason: "Unavailable",
  });
  const monthStart = `${selectedDay.slice(0, 7)}-01`;
  const monthGridStart = calendarWeekStart(monthStart);
  const days = view === "day" ? [selectedDay] : Array.from({ length: view === "month" ? 42 : 7 }, (_, index) => shiftCalendarDate(view === "month" ? monthGridStart : weekStart, index));
  const inPeriod = workspace.appointments.filter((item) => item.status !== "cancelled" && days.includes(item.date));
  const knownStaff = new Set(workspace.staff.map((member) => member.id));
  const calendarStaffFor = (staffId?: string) => staffId && knownStaff.has(staffId) ? staffId : "";
  const scheduledStaff = new Set(inPeriod.map((item) => calendarStaffFor(item.staffId)));
  const calendarStaff = workspace.staff.filter((member) => member.active || scheduledStaff.has(member.id))
    .map((member) => ({ id: member.id, name: member.name, label: member.active ? member.role : "Inactive staff" }));
  if (scheduledStaff.has("")) calendarStaff.push({ id: "", name: "Unassigned", label: "No active staff assignment" });
  const movePeriod = (offset: number) => {
    if (view === "day") setSelectedDay((current) => shiftCalendarDate(current, offset));
    else if (view === "week") setSelectedDay(shiftCalendarDate(selectedDay, offset * 7));
    else { const next = new Date(`${monthStart}T12:00:00`); next.setMonth(next.getMonth() + offset); setSelectedDay(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-01`); }
  };
  const periodLabel = view === "day" ? formatDate(selectedDay) : view === "month" ? new Date(`${monthStart}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" }) : `${new Date(`${days[0]}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}–${new Date(`${days[6]}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
  const selectedWeekday = new Date(`${selectedDay}T12:00:00`).toLocaleDateString("en-US", { weekday: "long" });
  const selectedHours = workspace.business.hours[selectedWeekday];
  const selectedItems = [
    ...workspace.appointments.filter((item) => item.date === selectedDay && item.status !== "cancelled").flatMap((item) => [Number(item.time.slice(0, 2)), Math.ceil((Number(item.time.slice(0, 2)) * 60 + Number(item.time.slice(3, 5)) + item.duration) / 60)]),
    ...workspace.blockedTimes.filter((item) => item.date === selectedDay).flatMap((item) => [Number(item.start.slice(0, 2)), Math.ceil((Number(item.end.slice(0, 2)) * 60 + Number(item.end.slice(3, 5))) / 60)]),
  ];
  const agendaStart = Math.max(0, Math.min(selectedHours?.enabled ? Number(selectedHours.open.slice(0, 2)) : 8, ...selectedItems));
  const agendaEnd = Math.min(24, Math.max(selectedHours?.enabled ? Math.ceil((Number(selectedHours.close.slice(0, 2)) * 60 + Number(selectedHours.close.slice(3, 5))) / 60) : 18, ...selectedItems));
  const agendaHours = Array.from({ length: Math.max(1, agendaEnd - agendaStart) }, (_, index) => agendaStart + index);
  const save = async () => {
    const result = await addBlockedTime(form);
    if (result.error) {
      setError(result.error);
      return;
    }
    setError("");
    setShow(false);
  };
  const removeBlock = async (id: string) => {
    setError("");
    try {
      await removeBlockedTime(id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Blocked time could not be removed.");
    }
  };
  return (
    <>
      <PageHeader
        title="Calendar"
        copy="See team schedules and protect unavailable time from every booking channel."
        action={
          <button className="solid-action" onClick={() => {
            setError("");
            setForm((current) => ({ ...current, date: selectedDay }));
            setShow(true);
          }}>
            <Plus size={16} />
            Block time
          </button>
        }
      />
      <div className="calendar-toolbar">
        <button className="secondary-action" onClick={() => setSelectedDay(businessDate(workspace.business.timezone))}>Today</button>
        <div>
          <button aria-label="Previous period" onClick={() => movePeriod(-1)}>‹</button>
          <b>{periodLabel}</b>
          <button aria-label="Next period" onClick={() => movePeriod(1)}>›</button>
        </div>
        <div className="calendar-view-switch" role="group" aria-label="Calendar view">{(["day", "week", "month"] as const).map((option) => <button key={option} aria-pressed={view === option} className={view === option ? "active" : ""} onClick={() => setView(option)}>{option === "day" ? "Day" : option === "week" ? "Week" : "Month"}</button>)}</div>
      </div>
      {error && <div className="booking-error" role="alert">{error}</div>}
      {view === "month" ? <div className="month-calendar panel">{days.map((day) => { const appointments = workspace.appointments.filter((item) => item.date === day && item.status !== "cancelled"); const blocks = workspace.blockedTimes.filter((item) => item.date === day); return <button key={day} type="button" className={day.slice(0, 7) === selectedDay.slice(0, 7) ? "month-date" : "month-date outside"} onClick={() => { setSelectedDay(day); setView("day"); }}><b>{new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", day: "numeric" })}</b><span>{appointments.length ? `${appointments.length} booking${appointments.length === 1 ? "" : "s"}` : ""}</span>{blocks.length > 0 && <small>{blocks.length} blocked</small>}</button>; })}</div> : view === "day" ? <div className="day-agenda panel">
        <div className="agenda-summary">
          <b>{selectedHours?.enabled ? `${prettyTime(selectedHours.open)}–${prettyTime(selectedHours.close)}` : "Normally closed"}</b>
          <span>{agendaHours.length} hours shown · select an empty hour to block it</span>
        </div>
        {calendarStaff.map((member) => {
          const bookings = workspace.appointments.filter((item) => calendarStaffFor(item.staffId) === member.id && item.date === selectedDay && item.status !== "cancelled")
            .sort((a, b) => a.time.localeCompare(b.time));
          const blocks = workspace.blockedTimes.filter((item) => member.id && (!item.staffId || item.staffId === member.id) && item.date === selectedDay);
          return <section key={member.id}>
            <h2>{member.name}</h2>
            {member.label === "Inactive staff" && <p>Inactive staff</p>}
            {agendaHours.map((hour) => {
              const begins = hour * 60;
              const ends = begins + 60;
              const hourBookings = bookings.filter((item) => localMinutes(item.time) >= begins && localMinutes(item.time) < ends);
              const hourBlocks = blocks.filter((item) => localMinutes(item.start) >= begins && localMinutes(item.start) < ends);
              const booked = bookings.some((item) => {
                const start = localMinutes(item.time);
                return start < ends && start + item.duration > begins;
              });
              const blocked = blocks.some((item) => localMinutes(item.start) < ends && localMinutes(item.end) > begins);
              return <div className="agenda-hour" key={hour}>
                <time>{prettyTime(`${String(hour).padStart(2, "0")}:00`)}</time>
                <div>
                  {hourBookings.map((item) => {
                    const service = workspace.services.find((entry) => entry.id === item.serviceId)?.name ?? "Appointment";
                    return <button type="button" className="calendar-event" key={item.id} onClick={() => setDetailId(item.id)} aria-label={`Open ${service} at ${prettyTime(item.time)}`}>
                      <b>{prettyTime(item.time)} · {service}</b>
                      <small>{workspace.customers.find((customer) => customer.id === item.customerId)?.name} · {item.duration} min</small>
                    </button>;
                  })}
                  {hourBlocks.map((item) => <div className="calendar-block" key={item.id}><b>{prettyTime(item.start)}–{prettyTime(item.end)} · {item.reason}</b></div>)}
                  {blocked && !hourBlocks.length && <span className="agenda-occupied">Blocked time continues</span>}
                  {booked && !hourBookings.length && <span className="agenda-occupied">Appointment continues</span>}
                  {!booked && !blocked && member.id && hour < 23 && <button type="button" className="agenda-block-action" onClick={() => {
                    setForm({ staffId: member.id, date: selectedDay, start: `${String(hour).padStart(2, "0")}:00`, end: `${String(hour + 1).padStart(2, "0")}:00`, reason: "Unavailable" });
                    setError("");
                    setShow(true);
                  }}>Block this hour</button>}
                </div>
              </div>;
            })}
          </section>;
        })}
      </div> : <div className={`team-calendar panel calendar-${view}`}>
        <div className="calendar-head">
          <span>Team member</span>
          {days.map((day) => (
            <button type="button" key={day} className="calendar-date" onClick={() => { setSelectedDay(day); setView("day"); }} aria-label={`Open ${formatDate(day)} day view`}>
              <small>
                {new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" })}
              </small>
              <b>{new Date(`${day}T12:00:00`).getDate()}</b>
            </button>
          ))}
        </div>
        {calendarStaff.map((member) => (
            <div className="calendar-staff-row" key={member.id}>
              <div className="calendar-person">
                <i>{initials(member.name)}</i>
                <span>
                  <b>{member.name}</b>
                  <small>{member.label}</small>
                </span>
              </div>
              {days.map((day) => {
                const appointments = workspace.appointments.filter(
                  (item) =>
                    calendarStaffFor(item.staffId) === member.id && item.date === day && item.status !== "cancelled",
                );
                const blocks = workspace.blockedTimes.filter(
                  (item) => member.id && (!item.staffId || item.staffId === member.id) && item.date === day,
                );
                return (
                  <div className="calendar-day" key={day}>
                    {appointments.map((item) => (
                      <button
                        type="button"
                        className="calendar-event"
                        key={item.id}
                        onClick={() => setDetailId(item.id)}
                        aria-label={`Open ${workspace.services.find((service) => service.id === item.serviceId)?.name ?? "appointment"} at ${prettyTime(item.time)}`}
                        style={{
                          borderColor: workspace.services.find(
                            (service) => service.id === item.serviceId,
                          )?.color,
                        }}
                      >
                        <b>{prettyTime(item.time)}</b>
                        <small>
                          {
                            workspace.services.find((service) => service.id === item.serviceId)
                              ?.name
                          }
                        </small>
                      </button>
                    ))}
                    {blocks.map((item) => (
                      <span className="calendar-block" key={item.id}>
                        <b>
                          {prettyTime(item.start)}–{prettyTime(item.end)}
                        </b>
                        <small>{item.reason}</small>
                        <button
                          aria-label={`Remove ${item.reason}`}
                          onClick={() => void removeBlock(item.id)}
                        >
                          <X size={10} />
                        </button>
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
          ))}
      </div>}
      {workspace.memberRole === "owner" && specialHoursLocation && (
        <ScheduleExceptions key={specialHoursLocation.id} businessId={workspace.business.id}
          locationId={specialHoursLocation.id} calendarDate={selectedDay} location={specialHoursLocation}
          locations={workspace.locations} onChangeLocation={setSpecialHoursLocationId} />
      )}
      <div className="panel block-list">
        <div className="panel-heading">
          <div>
            <h2>Blocked time</h2>
            <p>These periods are excluded from public, dashboard, and AI availability.</p>
          </div>
          <b>{workspace.blockedTimes.length} blocks</b>
        </div>
        {workspace.blockedTimes.length === 0 ? (
          <p className="block-empty">No time is currently blocked.</p>
        ) : (
          [...workspace.blockedTimes]
            .sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`))
            .map((item) => (
              <div className="block-row" key={item.id}>
                <span>
                  <Clock3 size={15} />
                </span>
                <div>
                  <b>{item.reason}</b>
                  <small>
                    {workspace.staff.find((member) => member.id === item.staffId)?.name ??
                      "All team members"}{" "}
                    · {formatDate(item.date)} · {prettyTime(item.start)}–{prettyTime(item.end)}
                  </small>
                </div>
                <button onClick={() => void removeBlock(item.id)}>Remove</button>
              </div>
            ))
        )}
      </div>
      {detailId && <AppointmentDetailsModal appointmentId={detailId} onClose={() => setDetailId("")} />}
      {show && (
        <Modal title="Block unavailable time" onClose={() => setShow(false)}>
          <label>
            Team member
            <select
              value={form.staffId}
              onChange={(event) => setForm({ ...form, staffId: event.target.value })}
            >
              <option value="">All team members</option>
              {workspace.staff
                .filter((member) => member.active)
                .map((member) => (
                  <option value={member.id} key={member.id}>
                    {member.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Reason
            <input
              value={form.reason}
              onChange={(event) => setForm({ ...form, reason: event.target.value })}
              placeholder="Vacation, lunch, personal time"
            />
          </label>
          <label>
            Date
            <input
              type="date"
              value={form.date}
              onChange={(event) => setForm({ ...form, date: event.target.value })}
            />
          </label>
          <div className="field-pair">
            <label>
              Starts
              <input
                type="time"
                value={form.start}
                onChange={(event) => setForm({ ...form, start: event.target.value })}
              />
            </label>
            <label>
              Ends
              <input
                type="time"
                value={form.end}
                onChange={(event) => setForm({ ...form, end: event.target.value })}
              />
            </label>
          </div>
          {error && <p className="form-error">{error}</p>}
          <button
            className="solid-action full"
            disabled={!form.reason || !form.date}
            onClick={save}
          >
            Block this time
          </button>
        </Modal>
      )}
    </>
  );
}

function Bookings({ title }: { title: string }) {
  const { workspace, addAppointment, updateAppointment, rescheduleAppointment } = useAppStore();
  const { action } = Route.useSearch();
  const navigate = useNavigate();
  const [showForm, setShowForm] = useState(false);
  useEffect(() => {
    if (action !== "new-booking") return;
    setShowForm(true);
    void navigate({ to: "/app", search: { section: "bookings" }, replace: true });
  }, [action, navigate]);
  const customersById = useMemo(() => new Map(workspace.customers.map((item) => [item.id, item])), [workspace.customers]);
  const servicesById = useMemo(() => new Map(workspace.services.map((item) => [item.id, item])), [workspace.services]);
  const staffById = useMemo(() => new Map(workspace.staff.map((item) => [item.id, item])), [workspace.staff]);
  const [bookingNotice, setBookingNotice] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [updatingId, setUpdatingId] = useState("");
  const [decliningId, setDecliningId] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("upcoming");
  const [sortOrder, setSortOrder] = useState<"soonest" | "latest">("soonest");
  const [reschedulingId, setReschedulingId] = useState("");
  const [detailId, setDetailId] = useState("");
  const [replacement, setReplacement] = useState<ReplacementSlot | null>(null);
  const [slotRefresh, setSlotRefresh] = useState(0);
  const [rescheduling, setRescheduling] = useState(false);
  type DashboardSlot = ReplacementSlot & { staff_id: string; session_id: string | null; remaining_capacity: number };
  const [bookingSlots, setBookingSlots] = useState<DashboardSlot[]>([]);
  const [slotIndex, setSlotIndex] = useState("");
  const [bookingSlotsLoading, setBookingSlotsLoading] = useState(false);
  const [bookingSlotsError, setBookingSlotsError] = useState("");
  const [bookingSlotRefresh, setBookingSlotRefresh] = useState(0);
  const changeStatus = async (id: string, status: AppointmentStatus, pendingRequest = false) => {
    setError("");
    setUpdatingId(id);
    try {
      await updateAppointment(id, { status }, pendingRequest);
      if (pendingRequest && status === "cancelled") setDecliningId("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Appointment status could not be saved.");
    } finally {
      setUpdatingId("");
    }
  };
  const [form, setForm] = useState({
    customerId: workspace.customers[0]?.id ?? "",
    serviceId: workspace.services.find((service) => service.active)?.id ?? "",
    staffId: "",
    date: businessDate(workspace.business.timezone),
  });
  useEffect(() => {
    let current = true;
    setBookingSlots([]);
    setSlotIndex("");
    setBookingSlotsError("");
    if (!showForm || !form.serviceId || !form.date) {
      setBookingSlotsLoading(false);
      return;
    }
    setBookingSlotsLoading(true);
    invokeBackend<DashboardSlot[]>("get_dashboard_booking_slots", {
      p_business_id: workspace.business.id, p_service_id: form.serviceId,
      p_staff_id: form.staffId || null, p_local_date: form.date,
    }).then((slots) => {
      if (!Array.isArray(slots)) throw new Error("Availability could not be loaded. Try another date or reopen the booking.");
      if (current) setBookingSlots(slots);
    })
      .catch((caught) => { if (current) setBookingSlotsError(caught instanceof Error ? caught.message : "Availability could not be loaded."); })
      .finally(() => { if (current) setBookingSlotsLoading(false); });
    return () => { current = false; };
  }, [showForm, form.serviceId, form.date, form.staffId, workspace.business.id, bookingSlotRefresh]);
  const selectedBookingSlot = slotIndex === "" ? undefined : bookingSlots[Number(slotIndex)];
  const bookingTime = (slot: DashboardSlot) => new Intl.DateTimeFormat("en-US", {
    hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: slot.timezone,
  }).format(new Date(slot.starts_at));
  const submit = async () => {
    const service = workspace.services.find((s) => s.id === form.serviceId);
    if (!service || !selectedBookingSlot || submitting) return;
    const slot = selectedBookingSlot;
    const startsAt = new Date(slot.starts_at);
    setSubmitting(true); setError("");
    try {
      const result = await addAppointment({
        ...form, staffId: slot.staff_id, date: businessDate(workspace.business.timezone, startsAt),
        time: new Intl.DateTimeFormat("en-GB", { timeZone: workspace.business.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(startsAt),
        duration: Math.round((Date.parse(slot.ends_at) - startsAt.getTime()) / 60000), status: "confirmed", source: "dashboard",
      }, slot);
      if (result.error) { setError(result.error); setBookingSlotRefresh((value) => value + 1); }
      else {
        setShowForm(false);
        setQuickView("upcoming");
        setBookingNotice("Booking created. Showing upcoming appointments.");
        setError(result.warning ?? "");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The booking could not be created.");
    } finally { setSubmitting(false); }
  };
  const selectedReschedule = workspace.appointments.find((item) => item.id === reschedulingId);
  const rescheduleVersion = selectedReschedule?.rowVersion;
  const loadReplacementSlots = useCallback((date: string) => invokeBackend<ReplacementAvailability>("get_reschedule_availability", {
    p_business_id: workspace.business.id,
    p_appointment_id: reschedulingId,
    p_expected_row_version: rescheduleVersion,
    p_local_date: date,
  }), [workspace.business.id, reschedulingId, rescheduleVersion]);
  const pendingRequests = workspace.appointments
    .filter((item) => item.status === "pending")
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const monthParts = new Intl.DateTimeFormat("en-US", { timeZone: workspace.business.timezone, year: "numeric", month: "2-digit" }).formatToParts(new Date());
  const currentMonth = `${monthParts.find((part) => part.type === "year")?.value}-${monthParts.find((part) => part.type === "month")?.value}`;
  const today = businessDate(workspace.business.timezone);
  const nextSevenDays = shiftCalendarDate(today, 6);
  const nextThirtyDays = shiftCalendarDate(today, 29);
  const scheduled = workspace.appointments.filter((item) => item.status === "confirmed" || item.status === "pending");
  const todayCount = scheduled.filter((item) => item.date === today).length;
  const weekCount = scheduled.filter((item) => item.date >= today && item.date <= nextSevenDays).length;
  const scheduleZone = new Intl.DateTimeFormat("en-US", { timeZone: workspace.business.timezone, timeZoneName: "shortGeneric" })
    .formatToParts(new Date()).find((part) => part.type === "timeZoneName")?.value ?? workspace.business.timezone;
  const bookingViews = [
    { id: "today", label: "Today" },
    { id: "upcoming", label: "Upcoming" },
    { id: "pending", label: "Awaiting approval" },
    { id: "past", label: "Past" },
    { id: "all", label: "All bookings" },
  ] as const;
  const selectedView = statusFilter === "pending" && dateFilter === "all" ? "pending" : statusFilter === "all" ? dateFilter : "";
  const changeBookingDate = (date: string) => {
    setSlotIndex("");
    setForm((current) => ({ ...current, date }));
  };
  const bookingQuery = search.trim().toLowerCase();
  const visibleAppointments = workspace.appointments.filter((item) => {
    const customer = customersById.get(item.customerId);
    const service = servicesById.get(item.serviceId);
    const staff = item.staffId ? staffById.get(item.staffId) : undefined;
    const matchesSearch = !bookingQuery || `${customer?.name ?? ""} ${customer?.email ?? ""} ${customer?.phone ?? ""} ${service?.name ?? ""} ${staff?.name ?? ""} ${item.status} ${item.source}`.toLowerCase().includes(bookingQuery);
    const matchesStatus = statusFilter === "all" || item.status === statusFilter;
    const matchesDate = dateFilter === "all"
      || (dateFilter === "today" && item.date === today)
      || (dateFilter === "upcoming" && item.date >= today)
      || (dateFilter === "next7" && item.date >= today && item.date <= nextSevenDays)
      || (dateFilter === "next30" && item.date >= today && item.date <= nextThirtyDays)
      || (dateFilter === "past" && item.date < today)
      || (dateFilter === "month" && item.date.slice(0, 7) === currentMonth);
    return matchesSearch && matchesStatus && matchesDate;
  });
  const sortedAppointments = [...visibleAppointments].sort((a, b) => {
    const comparison = `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`);
    return sortOrder === "soonest" ? comparison : -comparison;
  });
  const setQuickView = (view: "today" | "upcoming" | "pending" | "past" | "all") => {
    setSearch("");
    setStatusFilter(view === "pending" ? "pending" : "all");
    setDateFilter(view === "pending" || view === "all" ? "all" : view);
    setSortOrder(view === "past" ? "latest" : "soonest");
  };
  const exportBookings = () => {
    const rows = [
      ["Date", "Time", "Duration minutes", "Customer", "Email", "Phone", "Service", "Staff", "Status", "Source"],
      ...sortedAppointments.map((item) => {
        const customer = customersById.get(item.customerId);
        const service = servicesById.get(item.serviceId);
        const staff = item.staffId ? staffById.get(item.staffId) : undefined;
        return [item.date, item.time, item.duration, customer?.name ?? "", customer?.email ?? "", customer?.phone ?? "", service?.name ?? "", staff?.name ?? "Unassigned", item.status, item.source];
      }),
    ];
    const blob = new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `bookings-${dateFilter}-${businessDate(workspace.business.timezone)}.csv`; anchor.click(); URL.revokeObjectURL(url);
  };
  const saveReschedule = async () => {
    if (!selectedReschedule?.rowVersion || !replacement) return;
    setRescheduling(true); setError("");
    try {
      const slotDate = businessDate(replacement.timezone, new Date(replacement.starts_at));
      await rescheduleAppointment(selectedReschedule.id, replacement.starts_at, slotDate, selectedReschedule.rowVersion);
      setReschedulingId("");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Appointment could not be rescheduled.";
      setError(message);
      setReplacement(null);
      setSlotRefresh((value) => value + 1);
      if (message.startsWith("Reschedule outcome")) setReschedulingId("");
    } finally { setRescheduling(false); }
  };
  return (
    <div className="bookings-workspace">
      <header className="bookings-hero">
        <div className="bookings-hero-content">
          <span className="bookings-hero-icon"><CalendarDays size={22} aria-hidden="true" /></span>
          <h1>{title}</h1>
          <p>{formatDate(today)} <span aria-hidden="true">·</span> {scheduleZone}</p>
          <button type="button" className="bookings-create" onClick={() => { setError(""); setBookingNotice(""); setShowForm(true); }}>
            <Plus size={18} aria-hidden="true" /> New booking
          </button>
        </div>
        <dl className="bookings-hero-stats">
          <div><dt>Today</dt><dd>{todayCount}</dd></div>
          <div><dt>Next 7 days</dt><dd>{weekCount}</dd></div>
          <div><dt>Pending</dt><dd>{pendingRequests.length}</dd></div>
        </dl>
      </header>
      {bookingNotice && <div className="success-notice" role="status"><Check size={16} aria-hidden="true" /> {bookingNotice}</div>}
      {error && !showForm && !decliningId && !reschedulingId && <div className="booking-error" role="alert">{error}</div>}
      {pendingRequests.length > 0 && <section className="panel approval-queue" aria-labelledby="approval-heading">
        <div className="panel-heading"><div><h2 id="approval-heading">Awaiting approval</h2>
          <p>These requests reserve capacity until they are declined or cancelled.</p></div></div>
        {pendingRequests.map((item) => {
          const customer = customersById.get(item.customerId);
          const service = servicesById.get(item.serviceId);
          return <div className="approval-row" key={item.id}>
            <div><b>{customer?.name ?? "Customer"}</b>
              <p>{service?.name ?? "Appointment"} · {formatDate(item.date)} at {prettyTime(item.time)}</p></div>
            <div className="approval-actions">
              <button className="secondary-action" disabled={Boolean(updatingId)} onClick={() => { setError(""); setDecliningId(item.id); }}>Decline</button>
              <button className="solid-action" disabled={Boolean(updatingId)} onClick={() => void changeStatus(item.id, "confirmed", true)}>
                {updatingId === item.id ? "Saving…" : "Approve"}
              </button>
            </div>
          </div>;
        })}
      </section>}
      <section className="panel table-panel bookings-panel" aria-labelledby="booking-list-heading">
        <div className="bookings-panel-heading">
          <h2 id="booking-list-heading">Appointments</h2>
          <div className="table-results" role="status">Showing {visibleAppointments.length} of {workspace.appointments.length} bookings</div>
        </div>
        <div className="booking-quick-views" role="group" aria-label="Booking views">
          {bookingViews.map((view) => <button type="button" key={view.id} aria-pressed={selectedView === view.id} className={selectedView === view.id ? "active" : ""} onClick={() => setQuickView(view.id)}>{view.label}</button>)}
        </div>
        <div className="table-toolbar">
          <div className="table-search">
            <Search size={16} />
            <input aria-label="Search bookings" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search bookings…" />
          </div>
          <select aria-label="Filter booking status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="confirmed">Confirmed</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option><option value="no-show">No-show</option></select>
          <select aria-label="Filter booking date" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)}><option value="upcoming">Upcoming</option><option value="today">Today</option><option value="next7">Next 7 days</option><option value="next30">Next 30 days</option><option value="month">This month</option><option value="past">Past</option><option value="all">All dates</option></select>
          <select aria-label="Sort bookings" value={sortOrder} onChange={(event) => setSortOrder(event.target.value as "soonest" | "latest")}><option value="soonest">Soonest first</option><option value="latest">Latest first</option></select>
          <button type="button" disabled={!visibleAppointments.length} onClick={exportBookings}><Download size={14} /> Export CSV</button>
        </div>
        <div className="bookings-scroll" role="region" aria-label="Bookings table" tabIndex={0}>
        <div className="data-table bookings-table">
          <div className="data-row header">
            <span>Date & time</span>
            <span>Customer</span>
            <span>Service & staff</span>
            <span>Status</span>
            <span>Source</span>
            <span>Actions</span>
          </div>
          {sortedAppointments.map((item) => {
              const customer = customersById.get(item.customerId);
              const service = servicesById.get(item.serviceId);
              const staff = item.staffId ? staffById.get(item.staffId) : undefined;
              return (
                <div className="data-row" key={item.id}>
                  <span className="booking-row-date">
                    <b>{formatDate(item.date)}</b>
                    <small>
                      {prettyTime(item.time)} · {item.duration} min
                    </small>
                  </span>
                  <div className="booking-row-customer">
                    <i className="booking-customer-avatar" aria-hidden="true">{initials(customer?.name || "Guest")}</i>
                    <span><b>{customer?.name || "Guest"}</b>{customer?.email && <small>{customer.email}</small>}</span>
                  </div>
                  <span className="booking-row-service">
                    <b>{service?.name}</b>
                    <small>{staff?.name ?? "Unassigned"}</small>
                  </span>
                  <span className="booking-row-status">
                    <select
                      aria-label={`Status for ${customer?.name || "booking"}`}
                      value={item.status}
                      disabled={updatingId === item.id || item.status === "cancelled" || item.status === "pending"}
                      onChange={(e) => void changeStatus(item.id, e.target.value as AppointmentStatus)}
                      className={`status-select ${item.status}`}
                    >
                      <option value="confirmed">Confirmed</option>
                      {item.status === "pending" && <option value="pending">Pending approval</option>}
                      <option value="completed">Completed</option>
                      <option value="cancelled" disabled={item.status !== "pending" && item.status !== "confirmed" && item.status !== "cancelled"}>Cancelled</option>
                      <option value="no-show">No-show</option>
                    </select>
                  </span>
                  <span className="booking-row-source">{item.source === "booking-page" ? "Booking page" : "Dashboard"}</span>
                  <div className="booking-row-actions">
                    <button type="button" onClick={() => setDetailId(item.id)}>Details</button>
                    {(item.status === "pending" || item.status === "confirmed") && Boolean(item.rowVersion) && <button type="button" onClick={() => { setReschedulingId(item.id); setReplacement(null); setError(""); }}>Reschedule</button>}
                  </div>
                </div>
              );
            })}
        </div>
        </div>
        {!visibleAppointments.length && <div className="bookings-empty">
          <CalendarDays size={24} aria-hidden="true" />
          <p>{workspace.appointments.length ? "No bookings match these filters." : "No bookings yet."}</p>
          {workspace.appointments.length > 0 && <button className="secondary-action" onClick={() => {
            setSearch("");
            setStatusFilter("all");
            setDateFilter("all");
          }}>Clear filters</button>}
        </div>}
      </section>
      {decliningId && <Modal title="Decline booking request?" onClose={() => { if (!updatingId) { setDecliningId(""); setError(""); } }}
        footer={<div className="dialog-actions">
          <button type="button" className="secondary-action" disabled={Boolean(updatingId)} onClick={() => { setDecliningId(""); setError(""); }}>Keep request</button>
          <button type="button" className="solid-action danger-action" disabled={Boolean(updatingId)} onClick={() => void changeStatus(decliningId, "cancelled", true)}>
            {updatingId ? "Declining…" : "Decline request"}
          </button>
        </div>}>
        <p className="dialog-description">Declining releases the reserved time so another customer can book it.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
      </Modal>}
      {detailId && <AppointmentDetailsModal appointmentId={detailId} onClose={() => setDetailId("")} />}
      {showForm && (
        <Modal title="Create booking" className="booking-composer" onClose={() => { if (!submitting) setShowForm(false); }}
          footer={<div className="booking-composer-footer">
            <div className="booking-selection-summary">
              <Clock3 size={17} aria-hidden="true" />
              <span>{selectedBookingSlot ? <><b>{bookingTime(selectedBookingSlot)}</b><small>{formatDate(form.date)}</small></> : "Select a time to continue"}</span>
            </div>
            <div className="dialog-actions">
            <button type="button" className="secondary-action" disabled={submitting} onClick={() => setShowForm(false)}>Cancel</button>
            <button type="button" className="solid-action" onClick={submit} disabled={submitting || bookingSlotsLoading || !form.customerId || !selectedBookingSlot}>
              {submitting ? "Creating…" : "Create booking"}
            </button>
            </div>
          </div>}>
          <fieldset className="booking-composer-fields" disabled={submitting}>
          <legend>Appointment details</legend>
          {!workspace.customers.length && <p className="dialog-description">Add a customer in Customers before creating a booking.</p>}
          <label>
            Customer
            <select
              value={form.customerId}
              onChange={(e) => setForm({ ...form, customerId: e.target.value })}
            >
              {!workspace.customers.length && <option value="">No customers yet</option>}
              {workspace.customers.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <div className="field-pair">
            <label>
              Service
              <select
                value={form.serviceId}
                onChange={(e) => {
                  setSlotIndex("");
                  setForm({ ...form, serviceId: e.target.value, staffId: "" });
                }}
              >
                {workspace.services
                  .filter((s) => s.active)
                  .map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.name} · {s.duration} min · {new Intl.NumberFormat("en-US", { style: "currency", currency: workspace.business.currency }).format(s.price)}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Team member
              <select
                value={form.staffId}
                onChange={(e) => { setSlotIndex(""); setForm({ ...form, staffId: e.target.value }); }}
              >
                <option value="">Anyone available</option>
                {workspace.staff
                  .filter((member) => member.active && member.serviceIds.includes(form.serviceId))
                  .map((member) => (
                    <option value={member.id} key={member.id}>
                      {member.name}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          </fieldset>
          <fieldset className="booking-composer-fields booking-composer-schedule" disabled={submitting}>
            <legend>Find a time</legend>
            <div className="booking-date-toolbar">
            <label>
              Date
              <input
                type="date"
                min={today}
                value={form.date}
                onChange={(e) => changeBookingDate(e.target.value)}
              />
            </label>
            <div className="booking-date-navigation">
              <button type="button" aria-label="Previous booking date" disabled={!form.date || form.date <= today} onClick={() => changeBookingDate(shiftCalendarDate(form.date, -1))}><ChevronLeft size={18} aria-hidden="true" /></button>
              <button type="button" aria-label="Next booking date" onClick={() => changeBookingDate(shiftCalendarDate(form.date || today, 1))}><ChevronRight size={18} aria-hidden="true" /></button>
            </div>
            </div>
            {bookingSlotsLoading && <p className="booking-slot-state" role="status"><Clock3 size={17} aria-hidden="true" /> Checking available times…</p>}
            {bookingSlotsError && <div className="booking-slot-state" role="alert">
              <p>{bookingSlotsError}</p>
              <button type="button" className="secondary-action" onClick={() => setBookingSlotRefresh((value) => value + 1)}>Retry</button>
            </div>}
            {!bookingSlotsLoading && !bookingSlotsError && bookingSlots.length > 0 && <div className="booking-time-options" role="group" aria-label="Available times">
              {bookingSlots.map((slot, index) => <label className="booking-time-option" key={`${slot.starts_at}:${slot.staff_id}:${slot.session_id ?? "new"}`}>
                <input className="sr-only" type="radio" name="dashboard-booking-time" checked={slotIndex === String(index)} onChange={() => setSlotIndex(String(index))} />
                <strong>{bookingTime(slot)}</strong>
                <span>{workspace.staff.find((member) => member.id === slot.staff_id)?.name ?? "Team member"}{slot.session_id && ` · ${slot.remaining_capacity} left`}</span>
              </label>)}
            </div>}
            {!bookingSlotsLoading && !bookingSlotsError && bookingSlots.length === 0 && <div className="booking-slot-state">
              <CalendarDays size={19} aria-hidden="true" />
              {form.serviceId && form.date ? <div><b>No openings on {formatDate(form.date)}</b><p>Try another date or team member.</p></div>
                : <p>{form.serviceId ? "Choose a date to see openings." : "An active service is required to see openings."}</p>}
              {form.serviceId && form.date && <button type="button" className="secondary-action" onClick={() => changeBookingDate(shiftCalendarDate(form.date, 1))}>Try next day <ArrowRight size={14} aria-hidden="true" /></button>}
            </div>}
          </fieldset>
          {error && <p className="form-error" role="alert">{error}</p>}
        </Modal>
      )}
      {selectedReschedule && <Modal title="Reschedule appointment" onClose={() => { if (!rescheduling) setReschedulingId(""); }}>
        <p>Choose a new time for {workspace.customers.find((customer) => customer.id === selectedReschedule.customerId)?.name ?? "this customer"}. The current booking stays in place if the new time is unavailable.</p>
        <RescheduleSlotPicker key={slotRefresh} timezone={workspace.business.timezone} initialDate={selectedReschedule.date} loadSlots={loadReplacementSlots} onSelect={setReplacement} disabled={rescheduling} />
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="solid-action full" onClick={saveReschedule} disabled={rescheduling || !replacement}>{rescheduling ? "Rescheduling…" : "Save new time"}</button>
      </Modal>}
    </div>
  );
}

function Customers() {
  const { workspace, addCustomer, updateCustomer, mergeCustomer } = useAppStore();
  const [show, setShow] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importRows, setImportRows] = useState<CustomerImportRow[]>([]);
  const [importError, setImportError] = useState("");
  const [importSummary, setImportSummary] = useState("");
  const [importing, setImporting] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);
  const [exportError, setExportError] = useState("");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [form, setForm] = useState({ name: "", email: "", phone: "", notes: "", tags: ["New"] });
  const selected = workspace.customers.find((customer) => customer.id === selectedId);
  const [draft, setDraft] = useState({ name: "", email: "", phone: "", notes: "", tags: "" });
  const [profileError, setProfileError] = useState("");
  const [activityFilter, setActivityFilter] = useState<"all" | "appointments" | "invoices" | "forms">("all");
  const [savingProfile, setSavingProfile] = useState(false);
  const [mergeDestinationId, setMergeDestinationId] = useState("");
  const [mergeConfirmed, setMergeConfirmed] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mergeNotice, setMergeNotice] = useState("");
  const [createError, setCreateError] = useState("");
  const [creating, setCreating] = useState(false);
  const filtered = workspace.customers.filter((customer) =>
    `${customer.name} ${customer.email} ${customer.phone} ${customer.tags.join(" ")}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const save = async () => {
    const name = form.name.trim();
    const email = form.email.trim();
    const phone = form.phone.trim();
    if (!name || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return;
    setCreating(true);
    setCreateError("");
    try {
      await addCustomer({ ...form, name, email, phone, tags: [...new Set(form.tags.map((tag) => tag.trim()).filter(Boolean))] });
      setShow(false);
      setForm({ name: "", email: "", phone: "", notes: "", tags: ["New"] });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Customer could not be saved.";
      setCreateError(message);
      if (message.startsWith("Customer was created,")) setShow(false);
    } finally {
      setCreating(false);
    }
  };
  const openProfile = useCallback((id: string) => {
    const customer = workspace.customers.find((item) => item.id === id);
    if (!customer) return;
    setDraft({
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      notes: customer.notes,
      tags: customer.tags.join(", "),
    });
    setSelectedId(id);
    setProfileError("");
    setActivityFilter("all");
    setMergeDestinationId("");
    setMergeConfirmed(false);
  }, [workspace.customers]);
  const { record: customerTarget } = Route.useSearch();
  const navigateToCustomer = useNavigate();
  useEffect(() => {
    if (!customerTarget) return;
    openProfile(customerTarget);
    void navigateToCustomer({ to: "/app", search: { section: "customers" }, replace: true });
  }, [customerTarget, navigateToCustomer, openProfile]);
  const mergeProfile = async () => {
    if (!selected || !mergeDestinationId || !mergeConfirmed) return;
    setMerging(true);
    setProfileError("");
    try {
      await mergeCustomer(selected.id, mergeDestinationId);
      setSelectedId("");
      setMergeNotice("Customer records merged. Related history now belongs to the destination customer.");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Customer merge failed.";
      if (message.startsWith("Merge outcome")) { setSelectedId(""); setMergeNotice(message); }
      else setProfileError(message);
    } finally {
      setMerging(false);
    }
  };
  const saveProfile = async () => {
    if (!selected || !draft.name.trim()) return;
    setSavingProfile(true);
    setProfileError("");
    try {
      await updateCustomer(selected.id, {
      name: draft.name.trim(),
      email: draft.email.trim(),
      phone: draft.phone.trim(),
      notes: draft.notes.trim(),
      tags: draft.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      });
      setSelectedId("");
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : "Unable to save customer profile.");
    } finally {
      setSavingProfile(false);
    }
  };
  const exportCsv = () => {
    const rows = [
      ["Name", "Email", "Phone", "Tags", "Notes", "Created", "Appointments", "Booked value", "Collected"],
      ...filtered.map((customer) => {
        const appointments = workspace.appointments.filter(
          (item) => item.customerId === customer.id,
        );
        return [
          customer.name,
          customer.email,
          customer.phone,
          customer.tags.join(" | "),
          customer.notes,
          customer.createdAt,
          appointments.length,
          appointments.reduce(
            (sum, item) =>
              sum + (item.status === "cancelled" ? 0 : item.bookedTotal ?? 0),
            0,
          ),
          workspace.invoices
            .filter((invoice) => invoice.customerId === customer.id)
            .reduce((sum, invoice) => sum + invoice.paid, 0),
        ];
      }),
    ];
    const blob = new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `avello-customers-visible-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const exportAllContacts = async () => {
    if (exportingAll) return;
    setExportingAll(true);
    setExportError("");
    try {
      type ContactRow = { id: string; full_name: string; email: string | null; phone_e164: string | null; company_name: string | null; address_line1: string | null; address_line2: string | null; city: string | null; region: string | null; postal_code: string | null; country_code: string | null; source: string | null; status: string; created_at: string };
      const rows: ContactRow[] = [];
      let cursor: string | null = null;
      let cutoff: string | null = null;
      for (;;) {
        const page: { rows: ContactRow[]; cutoff: string; next_cursor: string | null } = await invokeBackend("export_customer_contacts_page", { p_business_id: workspace.business.id, p_cursor: cursor, p_cutoff: cutoff });
        rows.push(...page.rows);
        if (!page.next_cursor) break;
        if (page.next_cursor === cursor || rows.length > 1_000_000) throw new Error("Export stopped because pagination did not advance.");
        cursor = page.next_cursor;
        cutoff = page.cutoff;
      }
      const csvRows: Array<Array<string>> = [["Customer ID", "Name", "Email", "Phone", "Company", "Address line 1", "Address line 2", "City", "Region", "Postal code", "Country code", "Source", "Status", "Created"]];
      for (const row of rows) csvRows.push([row.id, row.full_name, row.email ?? "", row.phone_e164 ?? "", row.company_name ?? "", row.address_line1 ?? "", row.address_line2 ?? "", row.city ?? "", row.region ?? "", row.postal_code ?? "", row.country_code ?? "", row.source ?? "", row.status, row.created_at]);
      const blob = new Blob([csvRows.map((row) => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `avello-all-contacts-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setExportError(caught instanceof Error ? caught.message : "Contact export failed. No file was downloaded.");
    } finally {
      setExportingAll(false);
    }
  };
  const previewImport = async (file?: File) => {
    setImportRows([]);
    setImportError("");
    setImportSummary("");
    if (!file) return;
    if (file.size > 2_000_000) { setImportError("Choose a CSV smaller than 2 MB."); return; }
    try {
      const rows = previewCustomerCsv(await file.text(), workspace.customers.map((customer) => customer.email));
      setImportRows(rows);
    } catch (caught) {
      setImportError(caught instanceof Error ? caught.message : "The CSV could not be read.");
    }
  };
  const runImport = async () => {
    if (importing || !importRows.some((row) => row.status === "ready")) return;
    setImporting(true);
    setImportError("");
    let imported = 0;
    let warnings = 0;
    let failed = 0;
    for (const row of importRows.filter((item) => item.status === "ready")) {
      let status: CustomerImportRow["status"] = "imported";
      let detail = "Imported";
      try {
        await addCustomer({ name: row.name, email: row.email, phone: row.phone, notes: row.notes, tags: row.tags }, "import");
        imported += 1;
      } catch (caught) {
        detail = caught instanceof Error ? caught.message : "Import failed.";
        if (detail.startsWith("Customer was created,")) { status = "warning"; warnings += 1; }
        else { status = "failed"; failed += 1; }
      }
      setImportRows((current) => current.map((item) => item.line === row.line ? { ...item, status, detail } : item));
    }
    setImportSummary(`${imported} imported, ${warnings} imported with warnings, ${failed} failed. Skipped and invalid rows were not sent.`);
    setImporting(false);
  };
  const profileAppointments = selected
    ? workspace.appointments.filter((item) => item.customerId === selected.id)
    : [];
  const profileInvoices = selected
    ? workspace.invoices.filter((item) => item.customerId === selected.id)
    : [];
  const profileForms = selected
    ? workspace.formSubmissions.filter((item) => item.customerId === selected.id)
    : [];
  const timeline = [
    ...profileAppointments.map((item) => ({
      kind: "appointments" as const,
      date: item.createdAt,
      label: `${item.status} appointment`,
      meta: `${workspace.services.find((service) => service.id === item.serviceId)?.name ?? "Service"} · ${formatDate(item.date)} at ${prettyTime(item.time)}`,
    })),
    ...profileInvoices.map((item) => ({
      kind: "invoices" as const,
      date: item.createdAt,
      label: `Invoice ${item.status}`,
      meta: `${item.number} · $${item.amount.toLocaleString()}`,
    })),
    ...profileForms.map((item) => ({
      kind: "forms" as const,
      date: item.submittedAt,
      label: "Form submitted",
      meta: workspace.forms.find((form) => form.id === item.formId)?.name ?? "Form",
    })),
  ].sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
  const visibleTimeline = activityFilter === "all" ? timeline : timeline.filter((item) => item.kind === activityFilter);
  const normalizedDraft = { name: draft.name.trim(), email: draft.email.trim(), phone: draft.phone.trim(), notes: draft.notes.trim(), tags: [...new Set(draft.tags.split(",").map((tag) => tag.trim()).filter(Boolean))] };
  const selectedProfile = selected ? { name: selected.name.trim(), email: selected.email.trim(), phone: selected.phone.trim(), notes: selected.notes.trim(), tags: selected.tags } : null;
  const profileDirty = Boolean(selectedProfile) && JSON.stringify(normalizedDraft) !== JSON.stringify(selectedProfile);
  const createEmailInvalid = Boolean(form.email.trim()) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());
  const profileEmailInvalid = Boolean(normalizedDraft.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedDraft.email);
  return (
    <>
      <PageHeader
        title="Customers"
        copy="Search, edit, and understand every customer relationship."
        action={
          <button className="solid-action" onClick={() => { setCreateError(""); setShow(true); }}>
            <Plus size={16} />
            Add customer
          </button>
        }
      />
      {createError && !show && <p className="form-error" role="alert">{createError}</p>}
      {exportError && <p className="form-error" role="alert">{exportError}</p>}
      {mergeNotice && <p role="status">{mergeNotice}</p>}
      <div className="panel customer-panel">
        <div className="table-toolbar">
          <div className="table-search">
            <Search size={16} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by name, email, phone, or tag…"
            />
          </div>
          <span className="record-count">
            {filtered.length} of {workspace.customers.length}
          </span>
          <button onClick={exportCsv} disabled={!filtered.length}>
            <FileText size={15} />
            Export loaded CSV
          </button>
          <button onClick={() => void exportAllContacts()} disabled={exportingAll}>
            <FileText size={15} />
            {exportingAll ? "Exporting contacts…" : "Export all contacts"}
          </button>
          <button onClick={() => { setImportRows([]); setImportError(""); setImportSummary(""); setShowImport(true); }}>
            <FileText size={15} />
            Import CSV
          </button>
        </div>
        <div className="customer-grid">
          {filtered.map((customer) => {
            const appointments = workspace.appointments.filter(
              (item) => item.customerId === customer.id,
            );
            const invoices = workspace.invoices.filter(
              (item) => item.customerId === customer.id,
            );
            return (
              <article className="customer-card" key={customer.id}>
                <div className="customer-head">
                  <span>{initials(customer.name)}</span>
                  <div>
                    <h3>{customer.name}</h3>
                    <p>{customer.email || "No email"}</p>
                  </div>
                  <button
                    aria-label={`Open ${customer.name}`}
                    onClick={() => openProfile(customer.id)}
                  >
                    <MoreHorizontal size={17} />
                  </button>
                </div>
                <div className="tag-row">
                  {customer.tags.map((tag) => (
                    <i key={tag}>{tag}</i>
                  ))}
                </div>
                <dl>
                  <div>
                    <dt>Phone</dt>
                    <dd>{customer.phone || "—"}</dd>
                  </div>
                  <div>
                    <dt>Appointments</dt>
                    <dd>{appointments.length}</dd>
                  </div>
                  <div>
                    <dt>Collected</dt>
                    <dd>
                      ${invoices.reduce((sum, item) => sum + item.paid, 0).toLocaleString()}
                    </dd>
                  </div>
                </dl>
                <button className="profile-action" onClick={() => openProfile(customer.id)}>
                  View customer profile
                </button>
              </article>
            );
          })}
        </div>
        {filtered.length === 0 && (
          <div className="customer-empty">
            <Users size={25} />
            <b>{workspace.customers.length ? "No matching customers" : "No customers yet"}</b>
            <span>{workspace.customers.length ? "Try a different name, email, phone number, or tag." : "Add your first customer or import a CSV to begin building your customer list."}</span>
            {workspace.customers.length > 0 && <button type="button" className="secondary-action" onClick={() => setQuery("")}>Clear search</button>}
          </div>
        )}
      </div>
      {show && (
        <Modal title="Add customer" onClose={() => setShow(false)}>
          <label>
            Full name <small>Required</small>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Jordan Smith"
            />
          </label>
          <label>
            Email <small>Optional</small>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="jordan@example.com"
            />
          </label>
          <label>
            Phone <small>Optional</small>
            <input
              type="tel"
              autoComplete="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="(555) 000-0000"
            />
          </label>
          <label>
            Tags <small>Separate tags with commas</small>
            <input value={form.tags.join(", ")} onChange={(event) => setForm({ ...form, tags: event.target.value.split(",") })} placeholder="New, VIP, Referral" />
          </label>
          <label>
            Internal notes
            <textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </label>
          {createError && <p className="form-error" role="alert">{createError}</p>}
          {createEmailInvalid && <p className="form-error" role="alert">Enter a valid email address or leave email blank.</p>}
          <button className="solid-action full" onClick={save} disabled={creating || !form.name.trim() || createEmailInvalid}>
            {creating ? "Saving…" : "Save customer"}
          </button>
        </Modal>
      )}
      {showImport && (
        <Modal title="Import customers" wide onClose={() => { if (!importing) setShowImport(false); }}>
              <p>Choose a CSV with Name and Email columns. Phone, Tags, and Notes are optional. Separate tags with |. Preview the rows before importing; emails already loaded here and repeated emails in the file are skipped. The server checks all other duplicates when you import.</p>
          <label>Customer CSV<input type="file" accept=".csv,text/csv" disabled={importing} onChange={(event) => void previewImport(event.target.files?.[0])} /></label>
          {importError && <p className="form-error" role="alert">{importError}</p>}
          {importRows.length > 0 && <>
            <p role="status">{importRows.filter((row) => row.status === "ready").length} ready, {importRows.filter((row) => row.status === "skip").length} duplicates, {importRows.filter((row) => row.status === "invalid").length} invalid.</p>
            <div className="customer-import-preview">
              <table><thead><tr><th>Row</th><th>Name</th><th>Email</th><th>Result</th></tr></thead><tbody>
                {importRows.map((row) => <tr key={row.line}><td>{row.line}</td><td>{row.name || "—"}</td><td>{row.email || "—"}</td><td>{row.detail}</td></tr>)}
              </tbody></table>
            </div>
            <button className="solid-action full" onClick={() => void runImport()} disabled={importing || !importRows.some((row) => row.status === "ready")}>{importing ? "Importing…" : `Import ${importRows.filter((row) => row.status === "ready").length} customers`}</button>
          </>}
          {importSummary && <p role="status">{importSummary}</p>}
        </Modal>
      )}
      {selected && (
        <Modal title="Customer profile" onClose={() => setSelectedId("")}>
          <div className="profile-identity">
            <span>{initials(selected.name)}</span>
            <div>
              <h3>{selected.name}</h3>
              <p>Customer since {new Date(selected.createdAt).toLocaleDateString()}</p>
            </div>
            <b>
              $
              {profileInvoices
                .reduce((sum, item) => sum + item.paid, 0)
                .toLocaleString()}{" "}
              collected
            </b>
          </div>
          <div className="field-pair">
            <label>
              Full name
              <input
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </label>
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                value={draft.email}
                onChange={(event) => setDraft({ ...draft, email: event.target.value })}
              />
            </label>
          </div>
          <label>
            Phone
            <input
              type="tel"
              autoComplete="tel"
              value={draft.phone}
              onChange={(event) => setDraft({ ...draft, phone: event.target.value })}
            />
          </label>
          <label>
            Tags
            <input
              value={draft.tags}
              onChange={(event) => setDraft({ ...draft, tags: event.target.value })}
              placeholder="VIP, Repeat"
            />
          </label>
          <label>
            Internal notes
            <textarea
              value={draft.notes}
              onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
            />
          </label>
          <div className="customer-history">
            <h3>Activity timeline</h3>
            <label>Show activity
              <select value={activityFilter} onChange={(event) => setActivityFilter(event.target.value as typeof activityFilter)}>
                <option value="all">All activity ({timeline.length})</option>
                <option value="appointments">Appointments ({profileAppointments.length})</option>
                <option value="invoices">Invoices ({profileInvoices.length})</option>
                <option value="forms">Forms ({profileForms.length})</option>
              </select>
            </label>
            {visibleTimeline.length ? (
              visibleTimeline.map((item, index) => (
                <div key={`${item.date}-${index}`}>
                  <i />
                  <span>
                    <b>{item.label}</b>
                    <small>{item.meta}</small>
                  </span>
                  <time>{item.date && !Number.isNaN(new Date(item.date).getTime()) ? new Date(item.date).toLocaleDateString() : "Date unavailable"}</time>
                </div>
              ))
            ) : (
              <p>{timeline.length ? "No activity in this category." : "No activity recorded yet."}</p>
            )}
          </div>
          {profileError && <p role="alert" className="form-error">{profileError}</p>}
          {profileEmailInvalid && <p role="alert" className="form-error">Enter a valid email address or leave email blank.</p>}
          <div className="customer-profile-actions">{profileDirty && <button type="button" className="secondary-action" onClick={() => openProfile(selected.id)}>Discard changes</button>}<button className="solid-action" onClick={saveProfile} disabled={savingProfile || !profileDirty || !normalizedDraft.name || profileEmailInvalid}>{savingProfile ? "Saving…" : "Save customer profile"}</button></div>
          {workspace.customers.length > 1 && <section className="customer-history">
            <h3>Merge duplicate customer</h3>
            <p>Move this customer's appointments, invoices, forms, notes, and other history into another customer record.</p>
            <label>Keep this customer
              <select value={mergeDestinationId} onChange={(event) => { setMergeDestinationId(event.target.value); setMergeConfirmed(false); }}>
                <option value="">Select destination</option>
                {workspace.customers.filter((customer) => customer.id !== selected.id).map((customer) => <option key={customer.id} value={customer.id}>{customer.name} · {customer.email || customer.phone}</option>)}
              </select>
            </label>
            <label><input type="checkbox" checked={mergeConfirmed} onChange={(event) => setMergeConfirmed(event.target.checked)} /> I understand this customer will be marked merged and its history moved.</label>
            <button className="secondary-action" onClick={mergeProfile} disabled={!mergeDestinationId || !mergeConfirmed || merging}>{merging ? "Merging…" : "Merge into selected customer"}</button>
          </section>}
        </Modal>
      )}
    </>
  );
}

function Services() {
  const { workspace, addService, updateService } = useAppStore();
  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState<"all" | "bookable" | "hidden">("all");
  const [show, setShow] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState("");
  const changeVisibility = async (id: string, active: boolean) => {
    setError("");
    setUpdatingId(id);
    try {
      await updateService(id, { active });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Service visibility could not be saved.");
    } finally {
      setUpdatingId("");
    }
  };
  const [form, setForm] = useState({
    name: "",
    description: "",
    duration: 60,
    price: 100,
    bufferBefore: 0,
    bufferAfter: 0,
    appointmentType: "individual" as "individual" | "group",
    capacity: 1,
    color: "#6d5dfc",
    active: true,
  });
  const visibleServices = workspace.services.filter((service) => {
    const matchesSearch = `${service.name} ${service.description} ${service.appointmentType ?? "individual"}`.toLowerCase().includes(search.trim().toLowerCase());
    const matchesVisibility = visibility === "all" || (visibility === "bookable" ? service.active : !service.active);
    return matchesSearch && matchesVisibility;
  });
  const openCreate = () => {
    setEditingId("");
    setError("");
    setForm({ name: "", description: "", duration: 60, price: 100, bufferBefore: 0, bufferAfter: 0, appointmentType: "individual", capacity: 1, color: "#6d5dfc", active: true });
    setShow(true);
  };
  const openEdit = useCallback((service: (typeof workspace.services)[number]) => {
    setEditingId(service.id);
    setError("");
    setForm({ name: service.name, description: service.description, duration: service.duration, price: service.price, bufferBefore: service.bufferBefore ?? 0, bufferAfter: service.bufferAfter ?? 0, appointmentType: service.appointmentType ?? "individual", capacity: service.capacity ?? 1, color: service.color, active: service.active });
    setShow(true);
  }, []);
  const { record: serviceTarget } = Route.useSearch();
  const navigateToService = useNavigate();
  useEffect(() => {
    if (!serviceTarget) return;
    const service = workspace.services.find((item) => item.id === serviceTarget);
    if (service) openEdit(service);
    void navigateToService({ to: "/app", search: { section: "services" }, replace: true });
  }, [serviceTarget, navigateToService, openEdit, workspace.services]);
  const serviceValidation = !form.name.trim() ? "Enter a service name."
    : !Number.isInteger(form.duration) || form.duration < 1 ? "Duration must be a whole number of minutes."
    : !Number.isFinite(form.price) || form.price < 0 ? "Enter a price of zero or more."
    : [form.bufferBefore, form.bufferAfter].some((buffer) => !Number.isInteger(buffer) || buffer < 0 || buffer > 1440)
      ? "Each buffer must be a whole number between 0 and 1,440 minutes."
      : form.appointmentType === "group" && (!Number.isInteger(form.capacity) || form.capacity < 2 || form.capacity > 100)
        ? "Group capacity must be a whole number between 2 and 100."
        : "";
  const save = async () => {
    if (saving || serviceValidation) return;
    setSaving(true);
    setError("");
    try {
      const service = { ...form, name: form.name.trim(), description: form.description.trim() };
      if (editingId) await updateService(editingId, service);
      else await addService(service);
      setShow(false);
      setEditingId("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Service could not be saved.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <PageHeader
        title="Services"
        copy="Control what customers can book, how long it takes, and what it costs."
        action={
          <button className="solid-action" onClick={openCreate}>
            <Plus size={16} />
            Create service
          </button>
        }
      />
      {error && !show && <div className="booking-error" role="alert">{error}</div>}
      <div className="service-toolbar panel">
        <div className="table-search"><Search size={16} /><input aria-label="Search services" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search services…" /></div>
        <select aria-label="Filter service visibility" value={visibility} onChange={(event) => setVisibility(event.target.value as typeof visibility)}><option value="all">All services</option><option value="bookable">Bookable</option><option value="hidden">Hidden</option></select>
        <span>{visibleServices.length} of {workspace.services.length}</span>
      </div>
      <div className="service-grid">
        {visibleServices.map((service) => (
          <article className="service-card" key={service.id}>
            <div className="service-color" style={{ background: service.color }} />
            <div className="service-top">
              <span style={{ background: `${service.color}18`, color: service.color }}>
                <Sparkles size={18} />
              </span>
            </div>
            <h3>{service.name}</h3>
            <p>{service.description}</p>
            <div className="service-meta">
              <span>
                <Clock3 size={15} />
                {service.duration} min
              </span>
              <span>
                <CircleDollarSign size={15} />${service.price}
              </span>
              {service.appointmentType === "group" && <span>Group · {service.capacity ?? 1} seats</span>}
            </div>
            <div className="service-footer">
              <label className="switch">
                <input
                  type="checkbox"
                  aria-label={`Bookable: ${service.name}`}
                  checked={service.active}
                  disabled={updatingId === service.id}
                  onChange={(e) => void changeVisibility(service.id, e.target.checked)}
                />
                <i />
              </label>
              <span>{service.active ? "Bookable" : "Hidden"}</span>
              <button type="button" className="text-action" onClick={() => openEdit(service)}>Edit service</button>
            </div>
          </article>
        ))}
      </div>
      {!visibleServices.length && <div className="panel service-empty"><Sparkles size={24} /><b>{workspace.services.length ? "No services match these filters" : "No services yet"}</b><p>{workspace.services.length ? "Try another search or visibility filter." : "Create your first service to start accepting bookings."}</p>{workspace.services.length > 0 && <button type="button" className="secondary-action" onClick={() => { setSearch(""); setVisibility("all"); }}>Clear filters</button>}</div>}
      {show && (
        <Modal title={editingId ? "Edit service" : "Create service"} onClose={() => { if (!saving) setShow(false); }}
          footer={<>
            {(error || (form.name.trim() && serviceValidation)) && <p className="form-error" role="alert">{error || serviceValidation}</p>}
            <div className="dialog-actions">
              <button type="button" className="secondary-action" disabled={saving} onClick={() => setShow(false)}>Cancel</button>
              <button type="button" className="solid-action" disabled={saving || Boolean(serviceValidation)} onClick={save}>
                {saving ? "Saving…" : editingId ? "Save service" : "Create service"}
              </button>
            </div>
          </>}>
          <label>
            Service name
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Initial consultation"
            />
          </label>
          <label>
            Description
            <textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </label>
          <div className="field-pair">
            <label>
              Duration (minutes)
              <input
                type="number"
                min="1"
                step="1"
                value={form.duration}
                onChange={(e) => setForm({ ...form, duration: Number(e.target.value) })}
              />
            </label>
            <label>
              Price
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: Number(e.target.value) })}
              />
            </label>
          </div>
          <div className="field-pair">
            <label>Buffer before (minutes)<input type="number" min="0" max="1440" step="1" value={form.bufferBefore} onChange={(event) => setForm({ ...form, bufferBefore: Number(event.target.value) })} /></label>
            <label>Buffer after (minutes)<input type="number" min="0" max="1440" step="1" value={form.bufferAfter} onChange={(event) => setForm({ ...form, bufferAfter: Number(event.target.value) })} /></label>
          </div>
          <div className="field-pair"><label>Booking type<select value={form.appointmentType} disabled={Boolean(editingId)} onChange={(event) => setForm({ ...form, appointmentType: event.target.value as "individual" | "group", capacity: event.target.value === "group" ? 2 : 1 })}><option value="individual">Individual</option><option value="group">Group</option></select></label>{form.appointmentType === "group" && <label>Group capacity<input type="number" min="2" max="100" step="1" value={form.capacity} onChange={(event) => setForm({ ...form, capacity: Number(event.target.value) })} /></label>}</div>
          {editingId && <p>Booking type stays fixed after creation so existing appointments keep their original session rules.</p>}
          <p>Buffers reserve extra staff time around each booking without changing its customer-facing duration.</p>
        </Modal>
      )}
    </>
  );
}

function Integrations() {
  const { workspace } = useAppStore();
  return (
    <>
      <PageHeader
        title="Integrations"
        copy="See which tools are connected and what each remaining setup requires."
      />
      <div className="integration-grid">
        {workspace.integrations.map((item) => (
          <article className="integration-app" key={item.id}>
            <div className={`integration-brand ${item.id}`}>{item.name.charAt(0)}</div>
            <div>
              <span>{item.category}</span>
              <h3>{item.name}</h3>
              <p>{item.description}</p>
            </div>
            <div className={`connection-state ${item.status}`}>
              {item.status === "connected"
                ? "Connected"
                : item.status === "pending-approval"
                  ? "Partner approval required"
                  : "Not configured"}
            </div>
          </article>
        ))}
      </div>
      <div className="panel provider-note">
        <Bot size={22} />
        <div>
          <h3>Provider setup requirements</h3>
          <p>
            OAuth, payments, SMS, and AI calling require provider accounts, secrets, callback URLs,
            and callback URLs. Google Book Online also requires partner approval.
          </p>
        </div>
      </div>
    </>
  );
}

function Messages() {
  return (
    <>
      <PageHeader
        title="Messages"
        copy="Customer conversations will appear here after a messaging provider is connected."
      />
      <section className="panel message-empty">
        <Inbox size={30} aria-hidden="true" />
        <h2>SMS setup required</h2>
        <p>Connect a messaging provider to send and receive customer texts in this workspace.</p>
      </section>
    </>
  );
}

function PhoneAi() {
  const { workspace, updateAiReceptionist, addCallLog } =
    useAppStore();
  const [settings, setSettings] = useState(workspace.aiReceptionist);
  const [show, setShow] = useState(false);
  const [result, setResult] = useState("");
  const [simulationError, setSimulationError] = useState("");
  const [simulating, setSimulating] = useState(false);
  const [call, setCall] = useState({
    caller: "(555) 010-2020",
    name: "Taylor Reed",
    serviceId: workspace.services.find((service) => service.active)?.id ?? "",
    date: businessDate(workspace.business.timezone),
    time: "",
  });
  const eligible = workspace.staff.filter(
    (member) => member.active && member.serviceIds.includes(call.serviceId),
  );
  const slots =
    call.serviceId && call.date
      ? [
          ...new Set(
            eligible.flatMap((member) =>
              availableSlots(workspace, call.serviceId, call.date, undefined, member.id),
            ),
          ),
        ].sort()
      : [];
  const run = async () => {
    const service = workspace.services.find((item) => item.id === call.serviceId);
    const staff = eligible.find((member) =>
      availableSlots(workspace, call.serviceId, call.date, undefined, member.id).includes(
        call.time,
      ),
    );
    if (!service || !staff || !call.time || simulating) return;
    setSimulationError("");
    setSimulating(true);
    try {
      await addCallLog({
        caller: call.caller.trim(),
        durationSeconds: 96,
        outcome: "booked",
        summary: `${settings.name} disclosed that it was an AI assistant and simulated booking ${service.name} with ${staff.name} for ${call.name.trim()} on ${formatDate(call.date)} at ${prettyTime(call.time)}. No appointment was reserved.`,
      });
      setResult("Sandbox call saved to the test log.");
      setShow(false);
    } catch (caught) {
      setSimulationError(caught instanceof Error ? caught.message : "The test call could not be saved. Try again.");
    } finally {
      setSimulating(false);
    }
  };
  return (
    <>
      <PageHeader
        title="Phone & AI"
        copy="Configure your receptionist and test booking conversations safely before connecting telephony."
        action={
          <button className="solid-action" onClick={() => { setSimulationError(""); setResult(""); setShow(true); }}>
            <Play size={15} />
            Simulate a call
          </button>
        }
      />
      <div className="sandbox-banner">
        <Bot size={20} />
        <div>
          <b>Sandbox mode</b>
          <span>
            No phone number or voice provider is connected. Simulations are saved as test calls and
            never presented as real traffic.
          </span>
        </div>
      </div>
      {result && (
        <div className="success-notice">
          <Check size={16} />
          {result}
        </div>
      )}
      <div className="phone-ai-grid">
        <section className="panel ai-config">
          <div className="panel-heading">
            <div>
              <h2>AI receptionist</h2>
              <p>Customer-facing identity and escalation behavior.</p>
            </div>
            <span className="sandbox-pill">SANDBOX</span>
          </div>
          <div className="field-pair">
            <label>
              Assistant name
              <input
                value={settings.name}
                onChange={(e) => setSettings({ ...settings, name: e.target.value })}
              />
            </label>
            <label>
              Voice
              <select
                value={settings.voice}
                onChange={(e) => setSettings({ ...settings, voice: e.target.value })}
              >
                <option>Warm and professional</option>
                <option>Calm and concise</option>
                <option>Bright and friendly</option>
              </select>
            </label>
          </div>
          <label>
            Greeting
            <textarea
              value={settings.greeting}
              onChange={(e) => setSettings({ ...settings, greeting: e.target.value })}
            />
          </label>
          <div className="field-pair">
            <label>
              Transfer number
              <input
                value={settings.transferPhone}
                onChange={(e) => setSettings({ ...settings, transferPhone: e.target.value })}
                placeholder="Not configured"
              />
            </label>
            <label>
              After-hours behavior
              <select
                value={settings.afterHours}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    afterHours: e.target.value as typeof settings.afterHours,
                  })
                }
              >
                <option value="take-message">Take a message</option>
                <option value="offer-callback">Offer a callback</option>
              </select>
            </label>
          </div>
          <div className="ai-controls">
            <label>
              <input
                type="checkbox"
                checked={settings.disclosureEnabled}
                onChange={(e) => setSettings({ ...settings, disclosureEnabled: e.target.checked })}
              />
              Disclose that the assistant is AI
            </label>
            <label>
              <input
                type="checkbox"
                checked={settings.recordingEnabled}
                onChange={(e) => setSettings({ ...settings, recordingEnabled: e.target.checked })}
              />
              Enable recording after consent
            </label>
          </div>
          <button
            className="solid-action"
            onClick={async () => {
              try {
                await updateAiReceptionist(settings);
                setResult("Receptionist settings saved to your workspace.");
              } catch (error) {
                setResult(error instanceof Error ? error.message : "Unable to save receptionist settings.");
              }
            }}
          >
            Save settings
          </button>
        </section>
        <section className="panel call-log">
          <div className="panel-heading">
            <div>
              <h2>Call log</h2>
              <p>Real calls remain empty until a provider is connected.</p>
            </div>
            <b>{workspace.callLogs.length} sandbox</b>
          </div>
          {workspace.callLogs.length === 0 ? (
            <div className="call-empty">
              <PhoneCall size={28} />
              <h3>No simulated calls yet</h3>
              <p>Run a test call to verify the assistant uses live workspace availability.</p>
            </div>
          ) : (
            workspace.callLogs.map((log) => (
              <article key={log.id}>
                <span className="call-outcome">
                  <Check size={14} />
                </span>
                <div>
                  <b>{log.caller}</b>
                  <p>{log.summary}</p>
                  <small>
                    {new Date(log.startedAt).toLocaleString()} ·{" "}
                    {Math.floor(log.durationSeconds / 60)}m {log.durationSeconds % 60}s · Sandbox
                  </small>
                </div>
                <i>{log.outcome}</i>
              </article>
            ))
          )}
        </section>
      </div>
      {show && (
        <Modal title="Simulate an AI booking call" onClose={() => { if (!simulating) setShow(false); }}>
          <div className="simulation-note">
            <Bot size={18} />
            This saves a test log using the current workspace schedule. Your customers and bookings stay unchanged.
          </div>
          <div className="field-pair">
            <label>
              Caller name
              <input
                value={call.name}
                onChange={(e) => setCall({ ...call, name: e.target.value })}
              />
            </label>
            <label>
              Caller number
              <input
                type="tel"
                value={call.caller}
                onChange={(e) => setCall({ ...call, caller: e.target.value })}
              />
            </label>
          </div>
          <label>
            Requested service
            <select
              value={call.serviceId}
              onChange={(e) => setCall({ ...call, serviceId: e.target.value, time: "" })}
            >
              {workspace.services
                .filter((item) => item.active)
                .map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.name}
                  </option>
                ))}
            </select>
          </label>
          <div className="field-pair">
            <label>
              Date
              <input
                type="date"
                value={call.date}
                onChange={(e) => setCall({ ...call, date: e.target.value, time: "" })}
              />
            </label>
            <label>
              Available time
              <select
                value={call.time}
                onChange={(e) => setCall({ ...call, time: e.target.value })}
              >
                <option value="">{slots.length ? "Choose an available time" : "No times available"}</option>
                {slots.map((slot) => (
                  <option value={slot} key={slot}>
                    {prettyTime(slot)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!slots.length && <p className="dialog-description">Try a different service or date with a scheduled team member.</p>}
          {simulationError && <p className="form-error" role="alert">{simulationError}</p>}
          <button
            className="solid-action full"
            disabled={simulating || !call.name.trim() || !call.caller.trim() || !slots.includes(call.time)}
            onClick={run}
          >
            {simulating ? "Saving test call…" : "Run sandbox conversation"}
          </button>
        </Modal>
      )}
    </>
  );
}

function BookingTools() {
  const { workspace } = useAppStore();
  const [publication, setPublication] = useState<PageDraft | null>(null);
  const published = publication?.published ?? workspace.business.bookingPagePublished;
  const liveServices = publication?.live_service_ids;
  const bookingSlug = publication?.slug ?? workspace.business.slug;
  const [copied, setCopied] = useState("");
  const [copyError, setCopyError] = useState("");
  const origin = typeof window !== "undefined" ? window.location.origin : "https://your-domain.com";
  const bookingUrl = `${origin}/book/${bookingSlug}`;
  const copy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyError("");
      setCopied(label);
      window.setTimeout(() => setCopied(""), 1800);
    } catch {
      setCopied("");
      setCopyError("Clipboard access failed. Select the link or code below to copy it manually.");
    }
  };
  const buttonCode = `<a href="${bookingUrl}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 20px;border-radius:8px;background:${workspace.business.accent};color:#fff;text-decoration:none;font-family:sans-serif;font-weight:600">Book online</a>`;
  const iframeCode = `<iframe src="${bookingUrl}" title="Book with ${workspace.business.name}" width="100%" height="760" style="border:0;border-radius:12px" loading="lazy"></iframe>`;
  return (
    <>
      <PageHeader
        title="Booking page"
        copy={published ? "Share your published booking page anywhere customers find your business." : "Publish your booking page to accept online bookings."}
        action={
          published && <Link
            to="/book/$slug"
            params={{ slug: bookingSlug }}
            target="_blank"
            className="solid-action"
          >
            <ExternalLink size={15} />
            Open live page
          </Link>
        }
      />
      {copyError && <p className="form-error" role="alert">{copyError}</p>}
      {workspace.memberRole === "owner" && <BookingPageEditor key={workspace.business.id} businessId={workspace.business.id} services={workspace.services} onPublishedState={setPublication} />}
      <div className="booking-tools-grid">
        <section className="panel share-panel">
          <div className="tool-icon">
            <Link2 size={20} />
          </div>
          <h2>Shareable booking link</h2>
          <p>{published ? "Use this link in email, social profiles, text messages, and your Google Business Profile website field." : "This link will accept bookings after you publish the page."}</p>
          <div className="copy-field">
            <code>{bookingUrl}</code>
            <button aria-label="Copy booking link" onClick={() => void copy("link", bookingUrl)}>
              {copied === "link" ? <Check size={15} /> : <Copy size={15} />}
            </button>
          </div>
          <div className="service-links">
            <b>Direct service links</b>
            {workspace.services
              .filter((service) => service.active && (!liveServices || liveServices.includes(service.id)))
              .map((service) => (
                <div key={service.id}>
                  <span>{service.name}</span>
                  <button aria-label={`Copy link for ${service.name}`} onClick={() => void copy(service.id, `${bookingUrl}?service=${service.id}`)}>
                    {copied === service.id ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
              ))}
          </div>
        </section>
        <section className="panel booking-preview-card">
          <span className="booking-preview-status">{published ? "Published" : "Unpublished"}</span>
          <div className="preview-business">
            <i style={{ background: workspace.business.accent }}>
              {initials(workspace.business.name)}
            </i>
            <div>
              <b>{workspace.business.name}</b>
              <small>{workspace.business.industry}</small>
            </div>
          </div>
          <h2>Online booking</h2>
          <p>{published ? "See what customers see when they open your booking link." : "Publish your booking page to share it with customers."}</p>
          {published && <Link className="booking-preview-action" to="/book/$slug" params={{ slug: bookingSlug }} target="_blank" rel="noopener noreferrer">
            <span>View booking page</span><ExternalLink size={16} aria-hidden="true" />
          </Link>}
        </section>
      </div>
      <div className="embed-grid">
        <section className="panel embed-card">
          <div className="panel-heading">
            <div>
              <h2>Website button</h2>
              <p>A styled link that works on any website.</p>
            </div>
            <span className="ready-pill">{published ? "Ready" : "Publish first"}</span>
          </div>
          <pre>{buttonCode}</pre>
          <button className="secondary-action" onClick={() => void copy("button", buttonCode)}>
            {copied === "button" ? <Check size={15} /> : <Copy size={15} />}Copy button code
          </button>
        </section>
        <section className="panel embed-card">
          <div className="panel-heading">
            <div>
              <h2>Inline booking widget</h2>
              <p>Embed the full booking experience on a page.</p>
            </div>
            <span className="ready-pill">{published ? "Ready" : "Publish first"}</span>
          </div>
          <pre>{iframeCode}</pre>
          <button className="secondary-action" onClick={() => void copy("iframe", iframeCode)}>
            {copied === "iframe" ? <Check size={15} /> : <Copy size={15} />}Copy iframe code
          </button>
        </section>
      </div>
      <div className="panel google-booking-note">
        <div className="integration-brand google-booking">G</div>
        <div>
          <span>GOOGLE BUSINESS PROFILE</span>
          <h3>Book Online integration requires partner approval</h3>
          <p>
            The public link can be shared now. The official Google Book Online button is not claimed
            as active until Avello completes Google’s approved scheduling-provider process.
          </p>
        </div>
        <button className="secondary-action" disabled>
          Pending approval
        </button>
      </div>
    </>
  );
}

function Team() {
  const { workspace, addStaff, updateStaff, switchBusiness } = useAppStore();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [roleFilter, setRoleFilter] = useState<"all" | Staff["role"]>("all");
  const [show, setShow] = useState(false);
  const [members, setMembers] = useState<MemberAccess[]>(workspace.members);
  const [editingMember, setEditingMember] = useState<MemberAccess | null>(null);
  const [memberDraft, setMemberDraft] = useState<MemberAccess | null>(null);
  const [memberError, setMemberError] = useState("");
  const [memberNotice, setMemberNotice] = useState("");
  const [savingMember, setSavingMember] = useState(false);
  useEffect(() => { setMembers(workspace.members); setEditingMember(null); setMemberDraft(null); }, [workspace.members]);
  const [editingId, setEditingId] = useState("");
  const [error, setError] = useState("");
  const [savingStaff, setSavingStaff] = useState(false);
  const [scheduleMember, setScheduleMember] = useState<Staff | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"staff" | "manager">("staff");
  const [invitePermissions, setInvitePermissions] = useState<Record<string, boolean>>({});
  const [inviteLink, setInviteLink] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviting, setInviting] = useState(false);
  const managerFlags = [
    ["can_manage_customers", "Manage customers"],
    ["can_manage_services", "Manage services"],
    ["can_manage_staff", "Invite staff"],
    ["can_manage_forms", "Manage forms"],
    ["can_manage_messages", "Manage messages"],
    ["can_manage_automations", "Manage automations"],
    ["can_view_analytics", "View analytics"],
    ["can_manage_billing", "Manage billing"],
  ] as const;
  const editMember = (member: MemberAccess) => {
    setEditingMember(member);
    setMemberDraft({ ...member, permissions: { ...member.permissions } });
    setMemberError("");
    setMemberNotice("");
  };
  const saveMemberAccess = async () => {
    if (!editingMember || !memberDraft || savingMember) return;
    setSavingMember(true);
    setMemberError("");
    try {
      const permissions = memberDraft.role === "manager" ? memberDraft.permissions : {};
      const updated = await invokeBackend<Record<string, unknown>>("update_member_access", {
        p_business_id: workspace.business.id,
        p_member_id: editingMember.id,
        p_expected_row_version: editingMember.rowVersion,
        p_role: memberDraft.role,
        p_active: memberDraft.active,
        p_all_locations: memberDraft.role === "manager" && memberDraft.allLocations,
        ...Object.fromEntries(managerFlags.map(([key]) => [`p_${key}`, permissions[key] === true])),
      });
      setMembers((current) => current.map((member) => member.id === editingMember.id ? { ...memberDraft, rowVersion: Number(updated["row_version"]), permissions } : member));
      setEditingMember(null);
      setMemberDraft(null);
      setMemberNotice("Member access saved and audited.");
    } catch (caught) {
      setMemberError(caught instanceof Error ? caught.message : "Member access could not be saved. Reload before retrying.");
    } finally {
      setSavingMember(false);
    }
  };
  const [form, setForm] = useState({
    name: "",
    email: "",
    role: "staff" as const,
    active: true,
    serviceIds: [] as string[],
    weeklyHours: 40,
    bufferBefore: 0,
    bufferAfter: 0,
  });
  const visibleStaff = workspace.staff.filter((member) => {
    const serviceNames = member.serviceIds.map((id) => workspace.services.find((service) => service.id === id)?.name ?? "").join(" ");
    const matchesSearch = `${member.name} ${member.email} ${member.role} ${serviceNames}`.toLowerCase().includes(search.trim().toLowerCase());
    const matchesStatus = statusFilter === "all" || (statusFilter === "active" ? member.active : !member.active);
    return matchesSearch && matchesStatus && (roleFilter === "all" || member.role === roleFilter);
  });
  const save = async () => {
    if (savingStaff) return;
    const profile = { ...form, name: form.name.trim(), email: form.email.trim() };
    if (!profile.name) {
      setError("Enter a full name.");
      return;
    }
    setError("");
    setSavingStaff(true);
    try {
      if (editingId) await updateStaff(editingId, profile);
      else await addStaff(profile);
      setShow(false);
      setEditingId("");
      setForm({ name: "", email: "", role: "staff", active: true, serviceIds: [], weeklyHours: 40, bufferBefore: 0, bufferAfter: 0 });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Team profile could not be saved.");
    } finally {
      setSavingStaff(false);
    }
  };
  const openCreate = () => {
    setEditingId("");
    setError("");
    setForm({ name: "", email: "", role: "staff", active: true, serviceIds: [], weeklyHours: 40, bufferBefore: 0, bufferAfter: 0 });
    setShow(true);
  };
  const openEdit = (member: (typeof workspace.staff)[number]) => {
    setEditingId(member.id);
    setError("");
    setForm({ name: member.name, email: member.email, role: "staff", active: member.active, serviceIds: member.serviceIds, weeklyHours: member.weeklyHours, bufferBefore: member.bufferBefore ?? 0, bufferAfter: member.bufferAfter ?? 0 });
    setShow(true);
  };
  const createInvitation = async () => {
    if (!inviteEmail.trim()) return;
    setInviting(true);
    setInviteError("");
    setInviteLink("");
    setInviteCopied(false);
    try {
      const result = await invokeBackend<{ token: string }>("create_member_invitation", {
        p_business_id: workspace.business.id,
        p_email: inviteEmail.trim(),
        p_role: inviteRole,
        p_location_ids: inviteRole === "manager" ? [] : workspace.business.defaultLocationId ? [workspace.business.defaultLocationId] : [],
        p_permissions: inviteRole === "manager" ? invitePermissions : {},
      });
      setInviteLink(`${location.origin}/invite/${encodeURIComponent(result.token)}`);
    } catch (caught) {
      setInviteError(caught instanceof Error ? caught.message : "Invitation could not be created.");
    } finally {
      setInviting(false);
    }
  };
  return (
    <>
      <PageHeader
        title="Team"
        copy="Create bookable staff profiles and invite team members to access the workspace."
        action={
          <button className="solid-action" onClick={openCreate}>
            <UserPlus size={16} />
            Add team member
          </button>
        }
      />
      <section className="panel settings-form">
        <h2>Invite a team member</h2>
        <p>Create a private invitation link. It expires after seven days and can be used once.</p>
        <label>Email address<input type="email" value={inviteEmail} onChange={(event) => { setInviteEmail(event.target.value); setInviteLink(""); }} placeholder="morgan@business.com" /></label>
        {workspace.memberRole === "owner" && <label>Account role<select value={inviteRole} onChange={(event) => { setInviteRole(event.target.value as "staff" | "manager"); setInvitePermissions({}); setInviteLink(""); }}><option value="staff">Staff</option><option value="manager">Manager</option></select></label>}
        {inviteRole === "manager" && <fieldset className="service-checks"><legend>Manager permissions</legend><p>This invitation grants access to all business locations. Select only the permissions this manager needs.</p>{managerFlags.map(([key, label]) => <label key={key}><input type="checkbox" checked={invitePermissions[key] === true} onChange={(event) => { setInvitePermissions((current) => ({ ...current, [key]: event.target.checked })); setInviteLink(""); }} />{label}</label>)}</fieldset>}
        <button className="solid-action" onClick={createInvitation} disabled={inviting || !inviteEmail.trim()}>{inviting ? "Creating…" : "Create invitation link"}</button>
        {inviteError && <p className="form-error" role="alert">{inviteError}</p>}
        {inviteLink && <div role="status"><p>Share this link securely with {inviteEmail}. It is shown once.</p><input readOnly value={inviteLink} aria-label="Invitation link" /><button onClick={() => { void (async () => { try { await navigator.clipboard.writeText(inviteLink); setInviteCopied(true); setInviteError(""); } catch { setInviteError("Could not copy the invitation link. Select the link above to copy it manually."); } })(); }}>{inviteCopied ? "Copied" : "Copy link"}</button></div>}
      </section>
      {workspace.memberRole === "owner" && <section className="panel settings-form">
        <h2>Account access</h2>
        <p>Login permissions are separate from scheduling profiles. Changes take effect on the server.</p>
        {memberNotice && <p role="status">{memberNotice}</p>}
        {members.map((member) => <div className="member-access-row" key={member.id}>
          <div><b>{member.name}</b><small>{member.role} · {member.active ? "Active" : "Inactive"}</small></div>
          {member.role === "owner" ? <span>Owner access</span> : <button type="button" className="secondary-action" onClick={() => editMember(member)}>Edit access</button>}
        </div>)}
        {!members.length && <p>No account memberships loaded.</p>}
      </section>}
      <div className="team-toolbar panel">
        <div className="table-search"><Search size={16} /><input aria-label="Search team" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email, role, or service…" /></div>
        <select aria-label="Filter team status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
        <select aria-label="Filter team role" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as typeof roleFilter)}><option value="all">All roles</option><option value="owner">Owner</option><option value="manager">Manager</option><option value="staff">Staff</option></select>
        <span>{visibleStaff.length} of {workspace.staff.length}</span>
      </div>
      <div className="team-grid">
        {visibleStaff.map((member) => (
          <article className="team-card" key={member.id}>
            <div className="team-avatar">{initials(member.name)}</div>
            <div className="team-title">
              <h3>{member.name}</h3>
              <p>{member.email}</p>
            </div>
            <span className={`role-pill ${member.role}`}>{member.role}</span>
            <dl>
              <div>
                <dt>Weekly capacity</dt>
                <dd>{member.weeklyHours} hours</dd>
              </div>
              <div>
                <dt>Assigned services</dt>
                <dd>{member.serviceIds.length}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd className={member.active ? "active-text" : ""}>
                  {member.active ? "Active" : "Inactive"}
                </dd>
              </div>
            </dl>
            <div className="assigned-services">
              {member.serviceIds.map((id) => (
                <span key={id}>
                  {workspace.services.find((service) => service.id === id)?.name}
                </span>
              ))}
            </div>
            <button type="button" className="secondary-action" onClick={() => openEdit(member)}>Edit profile</button>
            <button type="button" className="secondary-action" onClick={() => setScheduleMember(member)}>Weekly availability</button>
          </article>
        ))}
      </div>
      {!visibleStaff.length && <div className="panel team-empty"><Users size={24} /><b>{workspace.staff.length ? "No team profiles match these filters" : "No scheduling profiles yet"}</b><p>{workspace.staff.length ? "Try another name, role, service, or status." : "Add a team member to create a bookable scheduling profile."}</p>{workspace.staff.length > 0 && <button type="button" className="secondary-action" onClick={() => { setSearch(""); setStatusFilter("all"); setRoleFilter("all"); }}>Clear filters</button>}</div>}
      {editingMember && memberDraft && <Modal title={`Edit access · ${editingMember.name}`} onClose={() => { if (!savingMember) setEditingMember(null); }}>
        <p>Changing or deactivating access affects this member's next authorized request. Existing booking records stay intact.</p>
        <label>Account role<select value={memberDraft.role} onChange={(event) => setMemberDraft((current) => current ? { ...current, role: event.target.value as "manager" | "staff", allLocations: event.target.value === "manager" ? current.role === "manager" ? current.allLocations : true : false } : current)}><option value="staff">Staff</option><option value="manager">Manager</option></select></label>
        <label><input type="checkbox" checked={memberDraft.active} onChange={(event) => setMemberDraft((current) => current ? { ...current, active: event.target.checked } : current)} /> Active account access</label>
        {memberDraft.role === "manager" && <><label><input type="checkbox" checked={memberDraft.allLocations} onChange={(event) => setMemberDraft((current) => current ? { ...current, allLocations: event.target.checked } : current)} /> Access all locations</label><p>Scoped managers require an existing assigned location.</p><fieldset className="service-checks"><legend>Manager permissions</legend>{managerFlags.map(([key, label]) => <label key={key}><input type="checkbox" checked={memberDraft.permissions[key] === true} onChange={(event) => setMemberDraft((current) => current ? { ...current, permissions: { ...current.permissions, [key]: event.target.checked } } : current)} />{label}</label>)}</fieldset></>}
        {memberError && <p className="form-error" role="alert">{memberError}</p>}
        <button type="button" className="solid-action full" disabled={savingMember} onClick={() => void saveMemberAccess()}>{savingMember ? "Saving…" : "Save account access"}</button>
        {memberError && <button type="button" className="secondary-action" onClick={() => void switchBusiness(workspace.business.id)}>Reload workspace</button>}
      </Modal>}
      {show && (
        <Modal
          title={editingId ? "Edit team profile" : "Add team member"}
          onClose={() => { if (!savingStaff) setShow(false); }}
          footer={<>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="team-profile-actions">
              <button type="button" className="secondary-action" disabled={savingStaff} onClick={() => setShow(false)}>Cancel</button>
              <button type="submit" form="team-profile-form" className="solid-action" disabled={savingStaff}>
                {savingStaff ? "Saving…" : editingId ? "Save profile" : "Create profile"}
              </button>
            </div>
          </>}
        >
          <form id="team-profile-form" className="team-profile-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <p className="team-profile-note">Scheduling profiles are used for bookings. Send an invitation separately to give someone workspace access.</p>
            <div className="field-pair">
              <label>
                Full name
                <input
                  required
                  autoComplete="name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Morgan Chen"
                />
              </label>
              <label>
                <span>Email {editingId && <small>Optional</small>}</span>
                <input
                  type="email"
                  required={!editingId}
                  autoComplete="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="morgan@business.com"
                />
              </label>
            </div>
            <fieldset className="team-scheduling-fields">
              <legend>Scheduling</legend>
              <label>
                Weekly capacity (hours)
                <input
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={form.weeklyHours}
                  onChange={(e) => setForm({ ...form, weeklyHours: Number(e.target.value) })}
                />
              </label>
              <div className="field-pair">
                <label>Buffer before (minutes)<input type="number" min="0" max="1440" step="1" value={form.bufferBefore} onChange={(event) => setForm({ ...form, bufferBefore: Number(event.target.value) })} /></label>
                <label>Buffer after (minutes)<input type="number" min="0" max="1440" step="1" value={form.bufferAfter} onChange={(event) => setForm({ ...form, bufferAfter: Number(event.target.value) })} /></label>
              </div>
            </fieldset>
            {editingId && <label className="team-active-toggle"><input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} /> Active scheduling profile</label>}
            <fieldset className="service-checks">
              <legend>Assigned services</legend>
              {!workspace.services.length && <p className="team-profile-note">Create a service to assign it to this team member later.</p>}
              {workspace.services.map((service) => (
                <label key={service.id}>
                  <input
                    type="checkbox"
                    checked={form.serviceIds.includes(service.id)}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        serviceIds: e.target.checked
                          ? [...form.serviceIds, service.id]
                          : form.serviceIds.filter((id) => id !== service.id),
                      })
                    }
                  />
                  {service.name}
                </label>
              ))}
            </fieldset>
          </form>
        </Modal>
      )}
      {scheduleMember && <WeeklyHoursDialog member={scheduleMember} businessId={workspace.business.id} locationId={workspace.business.defaultLocationId} onClose={() => setScheduleMember(null)} />}
    </>
  );
}

type WeeklyRule = { id: string; iso_weekday: number; opens_at: string; closes_at: string; active: boolean; row_version: number };
type LocationHour = { iso_weekday: number; opens_at: string; closes_at: string; active: boolean };
type DayDraft = { open: string; close: string; active: boolean };
const weekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function WeeklyHoursDialog({ member, businessId, locationId, onClose }: { member: Staff; businessId: string; locationId: string | undefined; onClose: () => void }) {
  const [rules, setRules] = useState<WeeklyRule[]>([]);
  const [locationHours, setLocationHours] = useState<LocationHour[]>([]);
  const [drafts, setDrafts] = useState<Record<number, DayDraft>>({});
  const [loading, setLoading] = useState(true);
  const [savingDay, setSavingDay] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!locationId) { setError("Set a default location before editing availability."); setLoading(false); return; }
    let mounted = true;
    invokeBackend<{ rules: WeeklyRule[]; business_hours: LocationHour[] }>("get_staff_weekly_hours", { p_business_id: businessId, p_staff_id: member.id, p_location_id: locationId })
      .then((result) => {
        if (!mounted) return;
        setRules(result.rules);
        setLocationHours(result.business_hours);
        setDrafts(Object.fromEntries(weekdayNames.map((_, index) => {
          const weekday = index + 1;
          const rule = result.rules.find((item) => item.iso_weekday === weekday);
          const hour = result.business_hours.find((item) => item.iso_weekday === weekday);
          return [weekday, { open: (rule?.opens_at ?? hour?.opens_at ?? "09:00").slice(0, 5), close: (rule?.closes_at ?? hour?.closes_at ?? "17:00").slice(0, 5), active: rule?.active ?? false }];
        })));
      })
      .catch((caught) => { if (mounted) setError(caught instanceof Error ? caught.message : "Availability could not be loaded."); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [businessId, locationId, member.id]);
  const saveDay = async (weekday: number) => {
    if (!locationId) return;
    const draft = drafts[weekday];
    if (!draft) return;
    const rule = rules.find((item) => item.iso_weekday === weekday);
    setSavingDay(weekday); setError(""); setNotice("");
    try {
      const saved = await invokeBackend<WeeklyRule>("set_staff_weekly_hours_day", { p_business_id: businessId, p_staff_id: member.id, p_location_id: locationId, p_iso_weekday: weekday, p_opens_at: draft.open, p_closes_at: draft.close, p_active: draft.active, p_expected_row_version: rule?.row_version ?? null });
      setRules((current) => [...current.filter((item) => item.iso_weekday !== weekday), saved]);
      setNotice(`${weekdayNames[weekday - 1]} availability saved.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Availability could not be saved."); }
    finally { setSavingDay(0); }
  };
  return <Modal title={`Weekly availability · ${member.name}`} onClose={onClose} wide>
    <p>These hours control new booking slots at the default location. Existing appointments stay booked.</p>
    {loading && <p role="status">Loading weekly hours…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!loading && locationId && <div className="weekly-hours-list">{weekdayNames.map((name, index) => {
      const weekday = index + 1;
      const draft = drafts[weekday];
      const hour = locationHours.find((item) => item.iso_weekday === weekday);
      const dayRules = rules.filter((item) => item.iso_weekday === weekday);
      if (!draft) return null;
      const available = Boolean(hour?.active);
      const valid = draft.open < draft.close && (!draft.active || (available && draft.open >= hour!.opens_at.slice(0, 5) && draft.close <= hour!.closes_at.slice(0, 5)));
      return <div className="weekly-hours-row" key={weekday}>
        <b>{name}</b>
        <label><input type="checkbox" checked={draft.active} disabled={!available || dayRules.length > 1} onChange={(event) => setDrafts((current) => ({ ...current, [weekday]: { ...(current[weekday] ?? draft), active: event.target.checked } }))} />Available</label>
        <input type="time" aria-label={`${name} starts`} value={draft.open} disabled={!draft.active || dayRules.length > 1} onChange={(event) => setDrafts((current) => ({ ...current, [weekday]: { ...(current[weekday] ?? draft), open: event.target.value } }))} />
        <input type="time" aria-label={`${name} ends`} value={draft.close} disabled={!draft.active || dayRules.length > 1} onChange={(event) => setDrafts((current) => ({ ...current, [weekday]: { ...(current[weekday] ?? draft), close: event.target.value } }))} />
        <button type="button" className="secondary-action" disabled={!valid || Boolean(savingDay) || dayRules.length > 1} onClick={() => void saveDay(weekday)}>{savingDay === weekday ? "Saving…" : "Save"}</button>
        {dayRules.length > 1 && <small>Multiple rules exist for this day; edit them in the advanced schedule.</small>}
        {!available && <small>Location closed</small>}
      </div>;
    })}</div>}
  </Modal>;
}

function Forms() {
  const { workspace, addForm, updateForm } = useAppStore();
  const [show, setShow] = useState(false);
  const [formSearch, setFormSearch] = useState("");
  const [formStatus, setFormStatus] = useState<"all" | "published" | "draft">("all");
  const [formError, setFormError] = useState("");
  const [copiedFormId, setCopiedFormId] = useState("");
  const [savingForm, setSavingForm] = useState(false);
  const [updatingFormId, setUpdatingFormId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [selectedFormId, setSelectedFormId] = useState(workspace.forms[0]?.id ?? "");
  const [selectedSubmissionId, setSelectedSubmissionId] = useState("");
  const [fields, setFields] = useState<FormField[]>([
    { id: "new_name", label: "Full name", type: "text", required: true, customerMapping: "full_name" },
  ]);
  const [optionDrafts, setOptionDrafts] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!workspace.forms.some((form) => form.id === selectedFormId)) setSelectedFormId(workspace.forms[0]?.id ?? "");
  }, [workspace.forms, selectedFormId]);
  const visibleForms = workspace.forms.filter((form) => {
    const matchesSearch = `${form.name} ${form.description} ${form.fields.map((field) => field.label).join(" ")}`.toLowerCase().includes(formSearch.trim().toLowerCase());
    const matchesStatus = formStatus === "all" || (formStatus === "published" ? form.active : !form.active);
    return matchesSearch && matchesStatus;
  });
  const addField = () =>
    setFields([
      ...fields,
      {
        id: crypto.randomUUID(),
        label: "New question",
        type: "text" as const,
        required: false,
      },
    ]);
  const normalizeField = (field: FormField): FormField => {
    const choiceField = field.type === "select" || field.type === "radio";
    const { options: _options, ...base } = field;
    return choiceField
      ? { ...base, label: field.label.trim(), options: (field.options ?? []).map((option) => option.trim()).filter(Boolean) }
      : { ...base, label: field.label.trim() };
  };
  const normalizedFields = fields.map(normalizeField);
  const duplicateLabel = normalizedFields.find((field, index) =>
    normalizedFields.findIndex((candidate) => candidate.label.toLowerCase() === field.label.toLowerCase()) !== index,
  );
  const mappedFields = normalizedFields.filter((field) => field.customerMapping);
  const duplicateMapping = mappedFields.find((field, index) =>
    mappedFields.findIndex((candidate) => candidate.customerMapping === field.customerMapping) !== index,
  );
  const invalidChoice = normalizedFields.find((field) => (field.type === "select" || field.type === "radio") && (
    !field.options || field.options.length < 2 || field.options.length > 20 ||
    field.options.some((option) => option.length > 100) ||
    new Set(field.options.map((option) => option.toLowerCase())).size !== field.options.length
  ));
  const formValidation = !name.trim()
    ? "Add a form name."
    : normalizedFields.some((field) => !field.label)
      ? "Every question needs a label."
      : duplicateLabel
        ? `Question labels must be unique. “${duplicateLabel.label}” is repeated.`
        : duplicateMapping
          ? `Only one question can update each CRM field. “${duplicateMapping.label}” repeats a mapping.`
          : invalidChoice
            ? `${invalidChoice.label}: add 2–20 distinct options, one per line.`
            : "";
  const editingForm = workspace.forms.find((form) => form.id === editingId);
  const formDirty = !editingForm || name.trim() !== editingForm.name.trim() || JSON.stringify(normalizedFields) !== JSON.stringify(editingForm.fields.map(normalizeField));
  const save = async () => {
    if (formValidation) { setFormError(formValidation); return; }
    setSavingForm(true); setFormError("");
    try {
      if (editingId) {
        await updateForm(editingId, { name: name.trim(), fields: normalizedFields });
        setShow(false);
        setEditingId("");
        return;
      }
      const form = await addForm({ name: name.trim(), description: "Custom customer intake form", active: true, fields: normalizedFields });
      setSelectedFormId(form.id);
      setShow(false);
      setName("");
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : "Form could not be saved.");
    } finally {
      setSavingForm(false);
    }
  };
  const editForm = (form: BusinessForm) => {
    setFormError("");
    setEditingId(form.id);
    setName(form.name);
    setFields(form.fields.map((field) => ({ ...field })));
    setOptionDrafts(Object.fromEntries(form.fields.map((field) => [field.id, (field.options ?? []).join("\n")])));
    setShow(true);
  };
  const selectedForm = workspace.forms.find((form) => form.id === selectedFormId);
  const chooseForm = (formId: string) => {
    setSelectedFormId(formId);
    setSelectedSubmissionId("");
    setQuery("");
  };
  const submissions = workspace.formSubmissions
    .filter((submission) => submission.formId === selectedFormId)
    .filter((submission) => {
      const customer = workspace.customers.find((item) => item.id === submission.customerId);
      return `${customer?.name ?? ""} ${customer?.email ?? ""} ${Object.values(submission.answers).join(" ")}`
        .toLowerCase()
        .includes(query.toLowerCase());
    })
    .sort((a, b) => String(b.submittedAt ?? "").localeCompare(String(a.submittedAt ?? "")));
  const selectedSubmission = workspace.formSubmissions.find(
    (submission) => submission.id === selectedSubmissionId,
  );
  const intakeAppointment = workspace.appointments.find((appointment) => appointment.id === selectedSubmission?.appointmentId);
  const exportSubmissions = () => {
    if (!selectedForm) return;
    const headers = ["Submission ID", "Submitted", "Customer", "Question", "Answer"];
    const rows = submissions.flatMap((submission) => {
      const customer = workspace.customers.find((item) => item.id === submission.customerId);
      return submission.fields.map((field) => [
        submission.id,
        submission.submittedAt && !Number.isNaN(new Date(submission.submittedAt).getTime()) ? new Date(submission.submittedAt).toISOString() : "Date unavailable",
        customer?.name ?? "Unmatched",
        field.label,
        String(submission.answers[field.id] ?? ""),
      ]);
    });
    const blob = new Blob([[headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${selectedForm.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-submissions.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <PageHeader
        title="Forms"
        copy="Build branded forms and review every real response connected to your CRM."
        action={
          <button className="solid-action" onClick={() => { setEditingId(""); setName(""); setFields([{ id: "new_name", label: "Full name", type: "text", required: true, customerMapping: "full_name" }]); setOptionDrafts({}); setFormError(""); setShow(true); }}>
            <Plus size={16} />
            Create form
          </button>
        }
      />
      {formError && !show && <p className="form-error" role="alert">{formError}</p>}
      {workspace.memberRole === "owner" && <ServiceIntakeSettings key={workspace.business.id}
        businessId={workspace.business.id} services={workspace.services} forms={workspace.forms} />}
      <div className="forms-toolbar panel">
        <div className="table-search"><Search size={16} /><input aria-label="Search forms" value={formSearch} onChange={(event) => setFormSearch(event.target.value)} placeholder="Search forms or questions…" /></div>
        <select aria-label="Filter form status" value={formStatus} onChange={(event) => setFormStatus(event.target.value as typeof formStatus)}><option value="all">All forms</option><option value="published">Accepting responses</option><option value="draft">Drafts</option></select>
        <span>{visibleForms.length} of {workspace.forms.length}</span>
      </div>
      <div className="forms-grid">
        {visibleForms.map((form) => (
          <article
            className={`form-card ${selectedFormId === form.id ? "selected" : ""}`}
            key={form.id}
          >
            <div className="form-card-icon">
              <FormInput size={20} />
            </div>
            <div className="form-card-title">
              <h3>{form.name}</h3>
              <p>{form.description}</p>
            </div>
            <button aria-label={`Edit ${form.name}`} onClick={() => editForm(form)}>
              <MoreHorizontal size={17} />
            </button>
            <div className="form-stats">
              <span>
                <b>{form.fields.length}</b> fields
              </span>
              <span>
                <b>{form.submissions}</b> submissions
              </span>
            </div>
            <div className="form-card-footer">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={form.active}
                  disabled={updatingFormId === form.id}
                  onChange={async (e) => { try { setFormError(""); setUpdatingFormId(form.id); await updateForm(form.id, { active: e.target.checked }); } catch (caught) { setFormError(caught instanceof Error ? caught.message : "Form status could not be changed."); } finally { setUpdatingFormId(""); } }}
                />
                <i />
              </label>
              <span>{form.active ? "Accepting responses" : "Draft"}</span>
              <button
                disabled={!form.active}
                title={form.active ? "Copy published form link" : "Publish the form before sharing"}
                onClick={() => { void (async () => { try { await navigator.clipboard.writeText(`${location.origin}/forms/${form.id}`); setCopiedFormId(form.id); setFormError(""); } catch { setFormError("Could not copy the form link. Check browser clipboard permissions."); } })(); }}
              >
                <Copy size={14} />
                {copiedFormId === form.id ? "Copied" : form.active ? "Copy link" : "Publish first"}
              </button>
            </div>
            <button className="submission-action" onClick={() => {
              chooseForm(form.id);
              document.getElementById("form-submissions-heading")?.focus();
            }}>
              View submissions
            </button>
          </article>
        ))}
      </div>
      {!visibleForms.length && <div className="panel forms-empty"><FormInput size={24} /><b>{workspace.forms.length ? "No forms match these filters" : "No forms yet"}</b><p>{workspace.forms.length ? "Try another form name, question, or status." : "Create a form to collect structured customer information."}</p>{workspace.forms.length > 0 && <button type="button" className="secondary-action" onClick={() => { setFormSearch(""); setFormStatus("all"); }}>Clear filters</button>}</div>}
      <section className="panel submissions-panel">
        <div className="panel-heading">
          <div>
            <h2 id="form-submissions-heading" tabIndex={-1}>Form submissions</h2>
            <p>
              {selectedForm
                ? `${selectedForm.name} · ${submissions.length} saved responses`
                : "Choose a form"}
            </p>
          </div>
          <button
            className="secondary-action"
            disabled={!submissions.length}
            onClick={exportSubmissions}
          >
            <FileText size={14} />
            Export loaded CSV
          </button>
        </div>
        <div className="table-toolbar">
          <div className="table-search">
            <Search size={16} />
            <input
              aria-label="Search form submissions"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search respondents or answers…"
            />
          </div>
          <select
            aria-label="Choose form for submissions"
            value={selectedFormId}
            onChange={(event) => chooseForm(event.target.value)}
          >
            {workspace.forms.map((form) => (
              <option value={form.id} key={form.id}>
                {form.name}
              </option>
            ))}
          </select>
        </div>
        {submissions.length ? (
          <div className="submission-list">
            {submissions.map((submission) => {
              const customer = workspace.customers.find(
                (item) => item.id === submission.customerId,
              );
              return (
                <button key={submission.id} onClick={() => setSelectedSubmissionId(submission.id)}>
                  <span>{initials(customer?.name ?? "Guest")}</span>
                  <div>
                    <b>{customer?.name ?? "Unmatched respondent"}</b>
                    <small>
                      {customer?.email || "No customer email"} ·{" "}
                      {submission.submittedAt && !Number.isNaN(new Date(submission.submittedAt).getTime()) ? new Date(submission.submittedAt).toLocaleString() : "Date unavailable"}
                    </small>
                    <p>
                      {submission.fields
                        .slice(0, 2)
                        .map(
                          (field) =>
                            `${field.label}: ${String(submission.answers[field.id] ?? "—")}`,
                        )
                        .join(" · ")}
                    </p>
                  </div>
                  <ArrowRight size={15} />
                </button>
              );
            })}
          </div>
        ) : (
          <div className="submission-empty">
            <FormInput size={27} />
            <h3>No matching submissions</h3>
            <p>{query.trim() ? "Clear or change the search to see other saved responses." : selectedForm ? "Share this form or attach it to a service to collect responses." : "Choose or create a form first."}</p>
            {query.trim() && <button type="button" className="secondary-action" onClick={() => setQuery("")}>Clear submission search</button>}
          </div>
        )}
      </section>
      {show && (
        <Modal title={editingId ? "Edit form" : "Build a form"} onClose={() => { if (!savingForm) { setShow(false); setEditingId(""); } }}
          footer={<>
            {(formError || (name.trim() && formValidation)) && <p className="form-error" role="alert">{formError || formValidation}</p>}
            <div className="dialog-actions">
              {editingForm && formDirty && <button type="button" className="secondary-action" disabled={savingForm} onClick={() => editForm(editingForm)}>Discard changes</button>}
              <button type="button" className="solid-action" onClick={save} disabled={savingForm || Boolean(formValidation) || !formDirty}>
                {savingForm ? "Saving…" : editingId ? "Save new version" : "Save form"}
              </button>
            </div>
          </>}>
          <label>
            Form name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Pre-appointment questionnaire"
            />
          </label>
          <div className="field-builder">
            {fields.map((field, index) => (
              <div key={field.id}>
                <span>{index + 1}</span>
                <input
                  aria-label={`Question ${index + 1} label`}
                  value={field.label}
                  onChange={(e) =>
                    setFields(
                      fields.map((item, i) =>
                        i === index ? { ...item, label: e.target.value } : item,
                      ),
                    )
                  }
                />
                <select
                  aria-label={`Question ${index + 1} type`}
                  value={field.type}
                  onChange={(e) => {
                    const type = e.target.value as typeof field.type;
                    setFields(fields.map((item, i) => {
                      if (i !== index) return item;
                      if (type === "select" || type === "radio") return { ...item, type };
                      const { options: _options, ...withoutOptions } = item;
                      return { ...withoutOptions, type };
                    }));
                    if (type !== "select" && type !== "radio") setOptionDrafts((current) => { const next = { ...current }; delete next[field.id]; return next; });
                  }}
                >
                  <option value="text">Short text</option>
                  <option value="email">Email</option>
                  <option value="phone">Phone</option>
                  <option value="textarea">Long text</option>
                  <option value="select">Dropdown</option>
                  <option value="checkbox">Checkbox</option>
                  <option value="radio">Multiple choice</option>
                  <option value="date">Date</option>
                  <option value="time">Time</option>
                  <option value="address">Address</option>
                  <option value="consent">Consent checkbox</option>
                </select>
                <label>
                  <input
                    type="checkbox"
                    checked={field.required}
                    onChange={(e) =>
                      setFields(
                        fields.map((item, i) =>
                          i === index ? { ...item, required: e.target.checked } : item,
                        ),
                      )
                    }
                  />
                  Required
                </label>
                <select
                  aria-label={`CRM mapping for ${field.label}`}
                  value={field.customerMapping ?? ""}
                  onChange={(e) => setFields(fields.map((item, i) => {
                    if (i !== index) return item;
                    if (!e.target.value) {
                      const { customerMapping: _mapping, ...withoutMapping } = item;
                      return withoutMapping;
                    }
                    return { ...item, customerMapping: e.target.value as NonNullable<FormField["customerMapping"]> };
                  }))}
                >
                  <option value="">No CRM mapping</option>
                  <option value="full_name">Customer full name</option>
                  <option value="email">Customer email</option>
                  <option value="phone_e164">Customer phone</option>
                  <option value="company_name">Company name</option>
                  <option value="address">Address</option>
                </select>
                {(field.type === "select" || field.type === "radio") && <label className="choice-options">
                  Choices, one per line
                  <textarea value={optionDrafts[field.id] ?? (field.options ?? []).join("\n")} onChange={(event) => {
                    const draft = event.target.value;
                    setOptionDrafts((current) => ({ ...current, [field.id]: draft }));
                    setFields((current) => current.map((item) => item.id === field.id ? { ...item, options: draft.split(/\r?\n/).map((option) => option.trim()).filter(Boolean) } : item));
                  }} placeholder={"First choice\nSecond choice"} />
                </label>}
                <button type="button" className="field-remove" disabled={fields.length === 1} onClick={() => {
                  setFields((current) => current.filter((item) => item.id !== field.id));
                  setOptionDrafts((current) => { const next = { ...current }; delete next[field.id]; return next; });
                }}>Remove question</button>
              </div>
            ))}
          </div>
          <button className="add-another" onClick={addField}>
            <Plus size={15} />
            Add field
          </button>
        </Modal>
      )}
      {selectedSubmission && (
        <Modal title="Submission details" onClose={() => setSelectedSubmissionId("")}>
          <div className="submission-person">
            <span>
              {initials(
                workspace.customers.find((item) => item.id === selectedSubmission.customerId)
                  ?.name ?? "Guest",
              )}
            </span>
            <div>
              <b>
                {workspace.customers.find((item) => item.id === selectedSubmission.customerId)
                  ?.name ?? "Unmatched respondent"}
              </b>
              <small>Submitted {selectedSubmission.submittedAt && !Number.isNaN(new Date(selectedSubmission.submittedAt).getTime()) ? new Date(selectedSubmission.submittedAt).toLocaleString() : "date unavailable"}</small>
            </div>
          </div>
          <div className="answer-list">
            {selectedSubmission.fields.map((field) => (
              <div key={field.id}>
                <small>{field.label}</small>
                <p>{String(selectedSubmission.answers[field.id] ?? "No answer")}</p>
              </div>
            ))}
          </div>
          {selectedSubmission.customerId && <p>Linked customer: {workspace.customers.find((customer) => customer.id === selectedSubmission.customerId)?.name ?? "Customer record"}</p>}
          {selectedSubmission.appointmentId && <p>{intakeAppointment
            ? `Linked appointment: ${formatDate(intakeAppointment.date)} at ${prettyTime(intakeAppointment.time)}`
            : "Linked to a booking"}</p>}
        </Modal>
      )}
    </>
  );
}

function Automations() {
  const { workspace, addWorkflow } = useAppStore();
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    trigger: "booking_created",
    action: "create_task",
    active: false,
  });
  const triggerOptions = [
    { value: "booking_created", label: "New booking" },
    { value: "booking_cancelled", label: "Booking cancelled" },
    { value: "appointment_completed", label: "Appointment completed" },
    { value: "customer_created", label: "New customer" },
    { value: "form_submitted", label: "Form submitted" },
    { value: "payment_failed", label: "Failed payment" },
  ];
  const save = async () => {
    if (!form.name) return;
    setSaving(true);
    setError("");
    try {
      await addWorkflow(form);
      setShow(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Workflow could not be saved.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <PageHeader
        title="Automations"
        copy="Create repeatable workflows with transparent provider requirements and execution history."
        action={
          <button className="solid-action" onClick={() => setShow(true)}>
            <Plus size={16} />
            New workflow
          </button>
        }
      />
      {error && <div className="booking-error" role="alert">{error}</div>}
      <div className="automation-list">
        {workspace.workflows.map((workflow) => (
          <article className="automation-card" key={workflow.id}>
            <div className="automation-icon">
              <Zap size={19} />
            </div>
            <div className="automation-main">
              <div>
                <h3>{workflow.name}</h3>
                <span className={workflow.active ? "workflow-live" : "workflow-draft"}>
                  {workflow.active ? "Active" : "Draft"}
                </span>
              </div>
              <div className="flow-line">
                <span>
                  <small>WHEN</small>
                  {triggerOptions.find((option) => option.value === workflow.trigger)?.label ?? workflow.trigger}
                </span>
                <i>
                  <ArrowRight size={15} />
                </i>
                <span>
                  <small>THEN</small>
                  {workflow.action === "create_task" ? "Create follow-up task" : workflow.action}
                </span>
              </div>
              <p>
                {workflow.runs} recorded runs{" "}
                {workflow.lastRun ? `· Last run ${workflow.lastRun}` : "· No production executions"}
              </p>
            </div>
            <label className="switch">
              <input type="checkbox" checked={workflow.active} disabled aria-label="Workflow activation requires a job runner" />
              <i />
            </label>
          </article>
        ))}
      </div>
      <div className="panel automation-note">
        <Bot size={21} />
        <div>
          <h3>Execution safety</h3>
          <p>
            Workflows are saved as drafts. Execution starts after a production job runner is connected.
          </p>
        </div>
      </div>
      {show && (
        <Modal title="Create automation" onClose={() => setShow(false)}>
          {error && <div className="booking-error" role="alert">{error}</div>}
          <label>
            Workflow name
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Follow up with new customers"
            />
          </label>
          <label>
            Trigger
            <select
              value={form.trigger}
              onChange={(e) => setForm({ ...form, trigger: e.target.value })}
            >
              {triggerOptions.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </label>
          <label>
            Action
            <select
              value={form.action}
              onChange={(e) => setForm({ ...form, action: e.target.value })}
            >
              <option value="create_task">Create follow-up task</option>
            </select>
          </label>
          <button className="solid-action full" disabled={saving || !form.name.trim()} onClick={save}>
            {saving ? "Saving…" : "Save as draft"}
          </button>
        </Modal>
      )}
    </>
  );
}

function Payments() {
  const { workspace, addInvoice, recordManualPayment } = useAppStore();
  const [show, setShow] = useState(false);
  const [invoiceFilter, setInvoiceFilter] = useState("all");
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [invoiceSort, setInvoiceSort] = useState<"due-soon" | "due-latest" | "amount-high">("due-soon");
  const [paymentError, setPaymentError] = useState("");
  const [saving, setSaving] = useState(false);
  const [payingId, setPayingId] = useState("");
  const [paymentInvoiceId, setPaymentInvoiceId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("");
  const [form, setForm] = useState({
    customerId: workspace.customers[0]?.id ?? "",
    amount: 0,
    status: "draft" as const,
    dueDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
  });
  const activeInvoices = workspace.invoices.filter((invoice) => invoice.status !== "void");
  const total = activeInvoices.reduce((sum, invoice) => sum + invoice.amount, 0);
  const paid = activeInvoices.reduce((sum, invoice) => sum + invoice.paid, 0);
  const formatAmount = (amount: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: workspace.business.currency ?? "USD" }).format(amount);
  const paymentInvoice = workspace.invoices.find((invoice) => invoice.id === paymentInvoiceId);
  const paymentBalance = paymentInvoice ? Math.round((paymentInvoice.amount - paymentInvoice.paid) * 100) / 100 : 0;
  const validPaymentAmount = Number.isFinite(paymentAmount) && paymentAmount > 0 && Math.abs(paymentAmount * 100 - Math.round(paymentAmount * 100)) < 0.000001 && Math.round(paymentAmount * 100) <= Math.round(paymentBalance * 100);
  const validInvoiceAmount = Number.isFinite(form.amount) && form.amount > 0 && Math.abs(form.amount * 100 - Math.round(form.amount * 100)) < 0.000001;
  const visibleInvoices = workspace.invoices.filter((invoice) => {
    const customer = workspace.customers.find((item) => item.id === invoice.customerId);
    const matchesSearch = `${invoice.number} ${customer?.name ?? ""} ${customer?.email ?? ""}`.toLowerCase().includes(invoiceSearch.trim().toLowerCase());
    const matchesStatus = invoiceFilter === "all" || (invoiceFilter === "outstanding" ? invoice.status !== "paid" && invoice.status !== "void" && invoice.amount > invoice.paid : invoice.status === invoiceFilter);
    return matchesSearch && matchesStatus;
  }).sort((a, b) => invoiceSort === "amount-high" ? b.amount - a.amount : invoiceSort === "due-latest" ? b.dueDate.localeCompare(a.dueDate) : a.dueDate.localeCompare(b.dueDate));
  const setInvoiceView = (view: "outstanding" | "overdue" | "paid" | "all") => { setInvoiceSearch(""); setInvoiceFilter(view); setInvoiceSort(view === "paid" ? "due-latest" : "due-soon"); };
  const exportInvoices = () => {
    const rows = [
      ["Invoice", "Customer", "Email", "Created", "Due", "Amount", "Paid", "Outstanding", "Status"],
      ...visibleInvoices.map((invoice) => { const customer = workspace.customers.find((item) => item.id === invoice.customerId); return [invoice.number, customer?.name ?? "", customer?.email ?? "", invoice.createdAt, invoice.dueDate, invoice.amount, invoice.paid, Math.max(0, invoice.amount - invoice.paid), invoice.status]; }),
    ];
    const blob = new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = `invoices-${invoiceFilter}-${businessDate(workspace.business.timezone)}.csv`; link.click(); URL.revokeObjectURL(url);
  };
  const save = async () => {
    if (!form.customerId || form.amount <= 0) return;
    setSaving(true); setPaymentError("");
    try { await addInvoice(form); setShow(false); }
    catch (caught) { setPaymentError(caught instanceof Error ? caught.message : "Invoice could not be created."); }
    finally { setSaving(false); }
  };
  const markPaid = async (id: string, amount: number) => {
    if (!paymentMethod) return;
    setPayingId(id); setPaymentError("");
    try { await recordManualPayment(id, amount, paymentMethod); setPaymentInvoiceId(""); }
    catch (caught) { setPaymentError(caught instanceof Error ? caught.message : "Payment could not be recorded."); }
    finally { setPayingId(""); }
  };
  return (
    <>
      <PageHeader
        title="Payments & invoices"
        copy="Track money owed and collected. Card processing stays disabled until Stripe is configured."
        action={
          <button className="solid-action" onClick={() => setShow(true)}>
            <Plus size={16} />
            Create invoice
          </button>
        }
      />
      <div className="metric-grid payments-metrics">
        <Metric
          label="Invoice total"
          value={formatAmount(total)}
          trend="Non-void invoice records"
          icon={FileText}
        />
        <Metric
          label="Collected"
          value={formatAmount(paid)}
          trend={`${total ? Math.round((paid / total) * 100) : 0}% collection rate`}
          icon={CircleDollarSign}
        />
        <Metric
          label="Outstanding"
          value={formatAmount(total - paid)}
          trend="Unpaid non-void balance"
          icon={Clock3}
        />
        <Metric label="Online payments" value="Setup required" trend="Manual payments are available" icon={CreditCard} />
      </div>
      <div className="invoice-quick-views" role="group" aria-label="Invoice views"><span>Quick views</span><button type="button" className={invoiceFilter === "outstanding" ? "active" : ""} onClick={() => setInvoiceView("outstanding")}>Outstanding</button><button type="button" className={invoiceFilter === "overdue" ? "active" : ""} onClick={() => setInvoiceView("overdue")}>Overdue</button><button type="button" className={invoiceFilter === "paid" ? "active" : ""} onClick={() => setInvoiceView("paid")}>Paid</button><button type="button" className={invoiceFilter === "all" ? "active" : ""} onClick={() => setInvoiceView("all")}>All</button></div>
      <div className="panel table-panel">
        <div className="table-toolbar">
          <div className="table-search"><Search size={16} /><input aria-label="Search invoices" value={invoiceSearch} onChange={(event) => setInvoiceSearch(event.target.value)} placeholder="Search invoice or customer…" /></div>
          <select aria-label="Filter invoice status" value={invoiceFilter} onChange={(event) => setInvoiceFilter(event.target.value)}><option value="all">All statuses</option><option value="outstanding">Outstanding</option><option value="draft">Draft</option><option value="sent">Sent</option><option value="overdue">Overdue</option><option value="paid">Paid</option><option value="void">Void</option></select>
          <select aria-label="Sort invoices" value={invoiceSort} onChange={(event) => setInvoiceSort(event.target.value as typeof invoiceSort)}><option value="due-soon">Due soonest</option><option value="due-latest">Due latest</option><option value="amount-high">Highest amount</option></select>
          <button type="button" disabled={!visibleInvoices.length} onClick={exportInvoices}><Download size={14} /> Export CSV</button>
        </div>
        <div className="table-results" role="status">Showing {visibleInvoices.length} of {workspace.invoices.length} invoices</div>
        <div className="invoice-table">
          <div className="invoice-row header">
            <span>Invoice</span>
            <span>Customer</span>
            <span>Due</span>
            <span>Amount</span>
            <span>Status</span>
          </div>
          {visibleInvoices.map((invoice) => (
            <div className="invoice-row" key={invoice.id}>
              <span>
                <b>{invoice.number}</b>
                <small>{formatDate(invoice.createdAt.slice(0, 10))}</small>
              </span>
              <span>{workspace.customers.find((c) => c.id === invoice.customerId)?.name}</span>
              <span>{formatDate(invoice.dueDate)}</span>
              <span>
                <b>{formatAmount(invoice.amount)}</b>
                {invoice.paid > 0 && invoice.status !== "paid" && <small>{formatAmount(invoice.paid)} recorded</small>}
              </span>
              <div className="invoice-row-controls">
                <span className={`invoice-status ${invoice.status}`}>{invoice.status}</span>
                {invoice.status !== "paid" && invoice.status !== "void" && <button type="button" className="secondary-action"
                  aria-label={`Record payment for ${invoice.number}`}
                  disabled={payingId === invoice.id || invoice.amount <= invoice.paid}
                  onClick={() => {
                    setPaymentInvoiceId(invoice.id);
                    setPaymentAmount(Math.round((invoice.amount - invoice.paid) * 100) / 100);
                    setPaymentMethod("");
                    setPaymentError("");
                  }}>Record payment</button>}
              </div>
            </div>
          ))}
        </div>
        {!visibleInvoices.length && <div className="bookings-empty"><p>{workspace.invoices.length ? "No invoices match these filters." : "No invoices yet."}</p>{workspace.invoices.length > 0 && <button type="button" className="secondary-action" onClick={() => { setInvoiceSearch(""); setInvoiceFilter("all"); setInvoiceSort("due-soon"); }}>Clear filters</button>}</div>}
      </div>
      {paymentError && !show && !paymentInvoiceId && <p role="alert" className="form-error">{paymentError}</p>}
      <div className="panel provider-note">
        <CreditCard size={21} />
        <div>
          <h3>Stripe is not configured</h3>
          <p>
            Invoices can be prepared and tracked, but payment links, charges, refunds, and
            subscription events remain unavailable until Stripe and webhook signing are configured
            server-side.
          </p>
        </div>
      </div>
      {show && (
        <Modal title="Create invoice" onClose={() => setShow(false)}>
          <label>
            Customer
            <select
              value={form.customerId}
              onChange={(e) => setForm({ ...form, customerId: e.target.value })}
            >
              {workspace.customers.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <div className="field-pair">
            <label>
              Amount
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
              />
            </label>
            <label>
              Due date
              <input
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
              />
            </label>
          </div>
          {paymentError && <p role="alert" className="form-error">{paymentError}</p>}
          {!validInvoiceAmount && form.amount > 0 && <p className="form-error">Enter an amount with no more than two decimal places.</p>}
          <button className="solid-action full" onClick={save} disabled={saving || !form.customerId || !form.dueDate || !validInvoiceAmount}>
            {saving ? "Saving…" : "Save draft invoice"}
          </button>
        </Modal>
      )}
      {paymentInvoice && (
        <Modal title={`Record payment for ${paymentInvoice.number}`} onClose={() => { if (!payingId) setPaymentInvoiceId(""); }}>
          <p>Record money already received. This does not charge a card.</p>
          <p>Remaining balance: {formatAmount(paymentBalance)}</p>
          <label>Amount received<input type="number" min="0.01" max={paymentBalance} step="0.01" value={paymentAmount} onChange={(event) => setPaymentAmount(Number(event.target.value))} /></label>
          <label>Payment method<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod | "")}><option value="">Select a method</option><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="external_terminal">External terminal</option><option value="card">Card processed elsewhere</option><option value="other">Other</option></select></label>
          {paymentError && <p role="alert" className="form-error">{paymentError}</p>}
          <button className="solid-action full" disabled={Boolean(payingId) || !validPaymentAmount || !paymentMethod} onClick={() => void markPaid(paymentInvoice.id, paymentAmount)}>{payingId ? "Recording…" : "Record manual payment"}</button>
        </Modal>
      )}
    </>
  );
}

function Analytics() {
  const { workspace } = useAppStore();
  const formatAmount = (amount: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: workspace.business.currency ?? "USD" }).format(amount);
  const [analytics, setAnalytics] = useState<any>(null);
  const [analyticsError, setAnalyticsError] = useState("");
  const [rangeDays, setRangeDays] = useState<7 | 30 | 90>(30);
  const [refreshKey, setRefreshKey] = useState(0);
  const through = businessDate(workspace.business.timezone);
  const from = shiftCalendarDate(through, -(rangeDays - 1));
  const periodLabel = `${formatDate(from)}–${formatDate(through)}`;
  useEffect(() => {
    let active = true;
    setAnalytics(null);
    setAnalyticsError("");
    invokeBackend<any>("get_business_analytics", { p_business_id: workspace.business.id, p_location_id: null, p_from_date: from, p_through_date: through })
      .then((result) => { if (active) setAnalytics(result); })
      .catch((caught) => { if (active) setAnalyticsError(caught instanceof Error ? caught.message : "Analytics unavailable"); });
    return () => { active = false; };
  }, [workspace.business.id, workspace.business.timezone, from, through, refreshKey]);
  const activeCount = Number(analytics?.booking_count ?? 0) - Number(analytics?.cancelled_count ?? 0);
  const completedCount = Number(analytics?.completed_count ?? 0);
  const revenue = Number(analytics?.net_revenue_minor ?? 0) / 100;
  const serviceCounts: Array<{ name: string; count: number }> = (analytics?.booking_value_by_service ?? []).map((item: any) => ({ name: item.service_name, count: Number(item.total_minor) / 100 }));
  const bookingSources: Array<{ source: string; count: number }> = analytics?.booking_sources ?? [];
  const max = Math.max(1, ...serviceCounts.map((item) => item.count));
  const exportCsv = () => {
    if (!analytics) return;
    const rows: Array<Array<string | number>> = [
      ["Period start", from],
      ["Period end", through],
      [],
      ["Metric", "Value"],
      ["Total bookings", analytics.booking_count ?? 0],
      ["Cancelled bookings", analytics.cancelled_count ?? 0],
      ["Completed bookings", completedCount],
      ["Collected revenue", revenue],
      ["Repeat customers", analytics.repeat_customers ?? 0],
      [], ["Service", "Booking value"],
      ...serviceCounts.map((item) => [item.name, item.count]),
      [], ["Booking source", "Count"],
      ...bookingSources.map((item) => [item.source, item.count]),
    ];
    const blob = new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `avello-analytics-${from}-to-${through}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <PageHeader
        title="Analytics"
        copy="Metrics are calculated only from workspace records—no fabricated production data."
        action={
          <button className="secondary-action" onClick={exportCsv} disabled={!analytics}>
            <FileText size={15} />
            Export CSV
          </button>
        }
      />
      <div className="analytics-period panel">
        <div><b>Reporting period</b><span>{periodLabel}</span></div>
        <div role="group" aria-label="Analytics reporting period">{([7, 30, 90] as const).map((days) => <button type="button" key={days} className={rangeDays === days ? "active" : ""} aria-pressed={rangeDays === days} onClick={() => setRangeDays(days)}>{days} days</button>)}</div>
        <button type="button" className="secondary-action" disabled={!analytics && !analyticsError} onClick={() => setRefreshKey((value) => value + 1)}>Refresh</button>
      </div>
      {!analytics && !analyticsError && <p className="analytics-loading" role="status">Loading analytics for {periodLabel}…</p>}
      {analyticsError && <div className="booking-error analytics-error" role="alert"><span>{analyticsError}</span><button type="button" onClick={() => setRefreshKey((value) => value + 1)}>Try again</button></div>}
      <div className="metric-grid">
        <Metric
          label="Total bookings"
          value={analytics ? String(activeCount) : "—"}
          trend={`${rangeDays}-day period · excludes cancelled`}
          icon={CalendarDays}
        />
        <Metric
          label="Completed"
          value={analytics ? String(completedCount) : "—"}
          trend={activeCount ? `${Math.round((completedCount / activeCount) * 100)}% completion rate` : "No completed bookings"}
          icon={Check}
        />
        <Metric
          label="Collected revenue"
          value={analytics ? formatAmount(revenue) : "—"}
          trend={`${rangeDays}-day period · paid invoices only`}
          icon={CircleDollarSign}
        />
        <Metric
          label="Repeat customers"
          value={analytics ? String(analytics.repeat_customers ?? 0) : "—"}
          trend="More than one booking"
          icon={Users}
        />
      </div>
      <div className="analytics-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Services by booking volume</h2>
              <p>Authoritative booking value for this {rangeDays}-day period</p>
            </div>
          </div>
          <div className="service-bars">
            {serviceCounts.map((item) => (
              <div key={item.name}>
                <span>{item.name}</span>
                <div>
                  <i style={{ width: `${(item.count / max) * 100}%` }} />
                </div>
                <b>{formatAmount(item.count)}</b>
              </div>
            ))}
            {analytics && !serviceCounts.length && <div className="analytics-empty"><Sparkles size={22} /><b>No service booking value</b><p>No qualifying booking value was recorded in this period.</p></div>}
          </div>
        </section>
        <section className="panel source-panel">
          <div className="panel-heading">
            <div>
              <h2>Booking sources</h2>
              <p>Where appointments were created</p>
            </div>
          </div>
          {bookingSources.map((entry) => {
            const source = String(entry.source);
            const count = Number(entry.count);
            return (
              <div className="source-row" key={source}>
                <span>{source.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase())}</span>
                <b>{count}</b>
                <i
                  style={{
                    width: `${analytics.booking_count ? (count / Number(analytics.booking_count)) * 100 : 0}%`,
                  }}
                />
              </div>
            );
          })}
          {analytics && !bookingSources.length && <div className="analytics-empty"><Link2 size={22} /><b>No booking sources</b><p>No bookings were recorded in this period.</p></div>}
          <div className="analytics-disclaimer">
            Visitor conversion, provider costs, SMS usage, and AI call metrics remain unavailable
            until their real event sources are connected.
          </div>
        </section>
      </div>
    </>
  );
}

function BusinessSettings() {
  const { workspace, updateBusiness, updateBookingPolicy } = useAppStore();
  const [business, setBusiness] = useState(workspace.business);
  const savedPolicy = workspace.bookingPolicy ?? null;
  const [policy, setPolicy] = useState(savedPolicy);
  const [dailyLimit, setDailyLimit] = useState<number | null>(() => {
    const limit = savedPolicy?.["maximum_appointments_per_day"];
    return typeof limit === "number" ? limit : null;
  });
  const [manualApproval, setManualApproval] = useState(() => savedPolicy?.["manual_approval_required"] === true);
  const [policyError, setPolicyError] = useState("");
  const [policySaved, setPolicySaved] = useState(false);
  const [policySaving, setPolicySaving] = useState(false);
  useEffect(() => { setBusiness(workspace.business); setSaved(false); setSaveError(""); }, [workspace.business]);
  const policyFields = [
    { key: "slot_interval_minutes", label: "Slot interval (minutes)", min: 5, max: 120 },
    { key: "minimum_notice_minutes", label: "Minimum booking notice (minutes)", min: 0, max: 525600 },
    { key: "maximum_advance_days", label: "Maximum advance booking (days)", min: 1, max: 730 },
    { key: "cancellation_notice_minutes", label: "Cancellation cutoff (minutes)", min: 0, max: 525600 },
    { key: "reschedule_notice_minutes", label: "Reschedule cutoff (minutes)", min: 0, max: 525600 },
  ] as const;
  const savePolicy = async () => {
    if (!policy) return;
    setPolicySaving(true); setPolicySaved(false); setPolicyError("");
    try {
      const values = { ...Object.fromEntries(policyFields.map(({ key }) => [key, policy[key] ?? null])), maximum_appointments_per_day: dailyLimit, manual_approval_required: manualApproval };
      const updated = await updateBookingPolicy(values);
      setPolicy(updated); setDailyLimit(typeof updated["maximum_appointments_per_day"] === "number" ? updated["maximum_appointments_per_day"] : null); setManualApproval(updated["manual_approval_required"] === true); setPolicySaved(true);
    } catch (caught) { setPolicyError(caught instanceof Error ? caught.message : "Booking policy could not be saved."); }
    finally { setPolicySaving(false); }
  };
  const invalidPolicy = !policy || (dailyLimit !== null && (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 1000)) || policyFields.some(({ key, min, max }) => {
    const value = policy[key];
    return typeof value !== "number" || !Number.isInteger(value) || value < min || value > max;
  });
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const profileValues = { name: String(business.name ?? "").trim(), industry: String(business.industry ?? "").trim(), email: String(business.email ?? "").trim(), phone: String(business.phone ?? "").trim() };
  const savedProfileValues = { name: String(workspace.business.name ?? "").trim(), industry: String(workspace.business.industry ?? "").trim(), email: String(workspace.business.email ?? "").trim(), phone: String(workspace.business.phone ?? "").trim() };
  const profileDirty = JSON.stringify(profileValues) !== JSON.stringify(savedProfileValues);
  const invalidEmail = Boolean(profileValues.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profileValues.email);
  const policyValues = policy ? { ...Object.fromEntries(policyFields.map(({ key }) => [key, policy[key]])), maximum_appointments_per_day: dailyLimit, manual_approval_required: manualApproval } : null;
  const savedPolicyValues = savedPolicy ? { ...Object.fromEntries(policyFields.map(({ key }) => [key, savedPolicy[key]])), maximum_appointments_per_day: savedPolicy["maximum_appointments_per_day"] ?? null, manual_approval_required: savedPolicy["manual_approval_required"] === true } : null;
  const policyDirty = JSON.stringify(policyValues) !== JSON.stringify(savedPolicyValues);
  const resetPolicy = () => {
    if (!savedPolicy) return;
    setPolicy(savedPolicy);
    setDailyLimit(typeof savedPolicy["maximum_appointments_per_day"] === "number" ? savedPolicy["maximum_appointments_per_day"] : null);
    setManualApproval(savedPolicy["manual_approval_required"] === true);
    setPolicyError("");
    setPolicySaved(false);
  };
  const save = async () => {
    setSaving(true);
    setSaved(false);
    setSaveError("");
    try {
      await updateBusiness(profileValues);
      setBusiness((current) => ({ ...current, ...profileValues }));
      setSaved(true);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Unable to save business profile.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <PageHeader
        title="Business settings"
        copy="Manage the details customers see across your booking experience."
      />
      <div className="settings-layout">
        <aside className="settings-nav" aria-label="Settings sections">
          <a href="#business-profile">Business profile</a>
          <a href="#booking-rules">Booking rules</a>
        </aside>
        <section className="panel settings-form" id="business-profile">
          <h2>Business profile</h2>
          <p>These details appear on confirmations and your public booking page.</p>
          <div className="field-pair">
            <label>
              Business name
                <input required
                value={business.name}
                onChange={(e) => setBusiness({ ...business, name: e.target.value })}
              />
            </label>
            <label>
              Industry
              <input
                value={business.industry ?? ""}
                onChange={(e) => setBusiness({ ...business, industry: e.target.value })}
              />
            </label>
          </div>
          <label>
            Booking page slug
            <div className="input-prefix">
              <span>/book/</span>
              <input
                value={business.slug}
                readOnly
              />
            </div>
          </label>
          <p>The booking slug is read only here. Open Booking Page to copy the current public link.</p>
          <div className="field-pair">
            <label>
              Email
              <input type="email" autoComplete="email"
                value={business.email ?? ""}
                onChange={(e) => setBusiness({ ...business, email: e.target.value })}
              />
            </label>
            <label>
              Phone
              <input type="tel" autoComplete="tel"
                value={business.phone ?? ""}
                onChange={(e) => setBusiness({ ...business, phone: e.target.value })}
              />
            </label>
          </div>
          <label>
            Address
            <input
              value={business.address ?? ""}
              readOnly
            />
          </label>
          <p>The address comes from your booking location and is read only in this profile.</p>
          <div className="settings-actions">
            {profileDirty && <button type="button" className="secondary-action" onClick={() => { setBusiness(workspace.business); setSaveError(""); setSaved(false); }}>Discard changes</button>}
            <button className="solid-action" onClick={save} disabled={saving || !profileDirty || !profileValues.name || invalidEmail}>
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
          {!profileValues.name && <p role="alert" className="form-error">Business name is required.</p>}
          {invalidEmail && <p role="alert" className="form-error">Enter a valid business email address.</p>}
          {saveError && <p role="alert" className="form-error">{saveError}</p>}
          {saved && <p role="status">Business profile saved.</p>}
        </section>
        <section className="panel settings-form" id="booking-rules">
          <h2>Booking rules</h2>
          <p>These limits apply to new bookings and customer changes. Enter zero minutes to allow an action until its appointment starts.</p>
          {!policy && !policyError && <p role="status">Booking rules are unavailable. Reload the workspace to try again.</p>}
          {policy && <div className="policy-summary" aria-label="Current booking policy summary"><span>Book up to <b>{String(policy["maximum_advance_days"])} days</b> ahead</span><span><b>{manualApproval ? "Approval required" : "Instant confirmation"}</b></span><span>{dailyLimit === null ? <b>No daily limit</b> : <>Up to <b>{dailyLimit} appointments/day</b></>}</span></div>}
          {policy && <div className="field-pair">{policyFields.map(({ key, label, min, max }) => <label key={key}>{label}<input type="number" min={min} max={max} step="1" value={typeof policy[key] === "number" ? policy[key] : ""} onChange={(event) => setPolicy((current) => current ? { ...current, [key]: event.target.value === "" ? NaN : Number(event.target.value) } : current)} /></label>)}</div>}
          {policy && <><label>Maximum appointments per day <small>Leave blank when there is no daily limit.</small><input type="number" min="1" max="1000" step="1" value={dailyLimit ?? ""} onChange={(event) => setDailyLimit(event.target.value === "" ? null : Number(event.target.value))} /></label><label className="editor-checkbox"><input type="checkbox" checked={manualApproval} onChange={(event) => setManualApproval(event.target.checked)} /> Require manual approval for new bookings</label><p className="field-help">Pending requests reserve their slot until you approve or decline them.</p></>}
          {policy && <div className="settings-actions">{policyDirty && <button type="button" className="secondary-action" onClick={resetPolicy}>Discard changes</button>}<button type="button" className="solid-action" disabled={policySaving || invalidPolicy || !policyDirty} onClick={() => void savePolicy()}>{policySaving ? "Saving…" : "Save booking rules"}</button></div>}
          {policyError && <div className="settings-error" role="alert">{policyError}</div>}
          {policySaved && <p role="status">Booking rules saved.</p>}
        </section>
      </div>
    </>
  );
}

function ComingSoon({ section }: { section: Section }) {
  return (
    <>
      <PageHeader
        title={section}
        copy={`The ${section.toLowerCase()} workspace is architected and queued after the core scheduling data model is promoted to Supabase.`}
      />
      <div className="empty-state panel">
        <span>
          <Sparkles size={25} />
        </span>
        <h2>{section} is in the next build phase</h2>
        <p>
          This screen is not pretending to be functional. Its provider and database dependencies are
          documented in <code>IMPLEMENTATION_STATUS.md</code>.
        </p>
      </div>
    </>
  );
}
function Modal({
  title,
  onClose,
  children,
  footer,
  className = "",
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  wide?: boolean;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.getClientRects().length > 0);
      if (!focusable.length) { event.preventDefault(); dialogRef.current.focus(); return; }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);
  return (
    <div className="modal-backdrop">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`modal-card${wide ? " wide" : ""}${className ? ` ${className}` : ""}`}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button aria-label="Close dialog" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
const prettyTime = (value: string) =>
  new Date(`2026-01-01T${value}:00`).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
const formatDate = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const initials = (name: string) =>
  name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
