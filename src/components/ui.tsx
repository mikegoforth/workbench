"use client";

import {
  createContext,
  use,
  useEffect,
  useRef,
  type AnchorHTMLAttributes,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  Button as HeroButton,
  Chip as HeroChip,
  Dropdown,
  Kbd as HeroKbd,
  Label,
  SearchField,
  Separator,
  Tabs as HeroTabs,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  buttonVariants,
  type ButtonProps as HeroButtonProps,
} from "@heroui/react";
import { linkVariants } from "@heroui/styles";
import { Button as AriaButton, type ButtonProps as AriaButtonProps } from "react-aria-components";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Circle,
  CircleAlert,
  CircleCheck,
  CirclePause,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type { Reason } from "@/lib/attention";
import { SEVERITY_TONE, type Status, type Tone } from "@/lib/status";
import type { CheckState, OverviewEntry } from "@/lib/types";
import { useShortcut } from "@/lib/useShortcut";

// Cloud-console primitives: buttons, status, cards, title bars, tables, menus.
// Buttons, toggles and key caps are HeroUI (React Aria) components, colored by the
// active theme through the token bridge in globals.css.

// ---- Buttons ----

/** primary: filled accent. secondary: tinted, accent text. ghost: accent text. plain: grey icon/text. danger: tinted red. */
type Variant = "primary" | "secondary" | "ghost" | "plain" | "danger";
type Size = "sm" | "md";

const HERO_VARIANT = {
  primary: "primary",
  secondary: "secondary",
  ghost: "ghost",
  plain: "ghost",
  danger: "danger-soft",
} as const satisfies Record<Variant, HeroButtonProps["variant"]>;

/** HeroUI's ghost is neutral; ours is an accent-colored action (the title bar's text buttons). */
const VARIANT_CLASS: Record<Variant, string> = { primary: "", secondary: "", ghost: "text-brand-text", plain: "", danger: "" };

/** HeroUI button classes, for an element that isn't a <Button> (e.g. a plain <a>). */
export function buttonClass(variant: Variant = "secondary", size: Size = "md", iconOnly = false) {
  return `${buttonVariants({ variant: HERO_VARIANT[variant], size, isIconOnly: iconOnly })} ${VARIANT_CLASS[variant]}`;
}

/**
 * React Aria buttons don't render a `title` attribute, so show it as a HeroUI
 * tooltip: on hover and on keyboard focus, which a title never did.
 */
function WithTooltip({ title, children }: { title?: string; children: ReactElement }) {
  if (!title) return children;
  return (
    <Tooltip>
      {children}
      <Tooltip.Content>{title}</Tooltip.Content>
    </Tooltip>
  );
}

type ButtonProps = Pick<
  HeroButtonProps,
  "ref" | "type" | "form" | "id" | "autoFocus" | "aria-label" | "aria-describedby" | "aria-haspopup" | "aria-expanded" | "aria-controls" | "aria-pressed"
> & {
  variant?: Variant;
  size?: Size;
  icon?: LucideIcon;
  /** Spins the icon. With `disabled`, the button is pending instead: it keeps focus and its tooltip, and is announced as busy. */
  spin?: boolean;
  /** Runs on HeroUI's onPress: mouse, touch, Enter and Space alike. The click doesn't bubble to parent handlers. */
  onClick?: () => void;
  disabled?: boolean;
  /** Shown as a tooltip; also the accessible name of an icon-only button with no aria-label. */
  title?: string;
  className?: string;
  children?: ReactNode;
};

export function Button({ variant = "secondary", size = "md", icon: Icon, spin = false, onClick, disabled = false, title, className = "", children, ...rest }: ButtonProps) {
  const pending = spin && disabled;
  return (
    <WithTooltip title={title}>
      <HeroButton
        {...rest}
        aria-label={rest["aria-label"] ?? (children ? undefined : title)}
        variant={HERO_VARIANT[variant]}
        size={size}
        isIconOnly={!children}
        isDisabled={disabled && !pending}
        isPending={pending}
        onPress={onClick}
        className={`${VARIANT_CLASS[variant]} ${className}`}
      >
        {Icon && <Icon aria-hidden strokeWidth={2} className={spin ? "animate-spin" : undefined} />}
        {children}
      </HeroButton>
    </WithTooltip>
  );
}

type LinkButtonProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: Variant;
  size?: Size;
  icon?: LucideIcon;
};

/** An external link that looks like a button (HeroUI button classes on a real <a>); always opens in a new tab. */
export function LinkButton({ variant, size = "md", icon: Icon, children, className = "", ...rest }: LinkButtonProps) {
  return (
    <a target="_blank" rel="noopener noreferrer" className={`${buttonClass(variant, size, !children)} ${className}`} {...rest}>
      {Icon && <Icon aria-hidden strokeWidth={2} />}
      {children}
    </a>
  );
}

type TextButtonProps = Pick<AriaButtonProps, "aria-label" | "aria-expanded" | "aria-controls" | "slot"> & {
  onClick?: () => void;
  disabled?: boolean;
  /** sm: 13px, for card and list actions. inherit: the surrounding text's size, for names in tables and sentences. */
  size?: "sm" | "inherit";
  /** Shown as a tooltip. */
  title?: string;
  className?: string;
  children: ReactNode;
};

/**
 * A blue inline text action ("View all", "Show all 78") or a name that opens
 * something (a project, a tab): a React Aria button wearing HeroUI's link style,
 * so it reads as text, not a pill. Long text wraps; add `block truncate` to clip it.
 */
export function TextButton({ onClick, disabled, size = "sm", title, className = "", children, ...rest }: TextButtonProps) {
  return (
    <WithTooltip title={title}>
      <AriaButton
        {...rest}
        onPress={onClick}
        isDisabled={disabled}
        className={`${linkVariants().base()} text-left text-brand-text disabled:status-disabled ${size === "sm" ? "text-[13px]" : ""} ${className}`}
      >
        {children}
      </AriaButton>
    </WithTooltip>
  );
}

// ---- Status ----

/** Our tones as HeroUI Chip colors (soft variant: a tint of the color, text in it). */
const CHIP_COLOR = {
  neutral: "default",
  ok: "success",
  warn: "warning",
  bad: "danger",
  info: "accent",
} as const satisfies Record<Tone, "default" | "success" | "warning" | "danger" | "accent">;

const DOT_TONE: Record<Tone, string> = {
  neutral: "bg-fg-3",
  ok: "bg-ok-dot",
  warn: "bg-warn-dot",
  bad: "bg-bad-dot",
  info: "bg-brand",
};

export function StatusDot({ tone, pulse = false, className = "" }: { tone: Tone; pulse?: boolean; className?: string }) {
  return (
    <span aria-hidden className={`relative inline-flex size-2 shrink-0 ${className}`}>
      {pulse && <span className={`absolute inset-0 rounded-full opacity-60 motion-safe:animate-ping ${DOT_TONE[tone]}`} />}
      <span className={`relative size-full rounded-full ${DOT_TONE[tone]}`} />
    </span>
  );
}

export function Badge({
  tone = "neutral",
  dot = false,
  pulse = false,
  icon: Icon,
  title,
  className = "",
  children,
}: {
  tone?: Tone;
  dot?: boolean;
  pulse?: boolean;
  icon?: LucideIcon;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <HeroChip color={CHIP_COLOR[tone]} variant="soft" title={title} className={`shrink-0 gap-1.5 whitespace-nowrap ${className}`}>
      {dot && <StatusDot tone={tone} pulse={pulse} className="size-1.5!" />}
      {Icon && <Icon aria-hidden size={12} strokeWidth={2.25} className="shrink-0" />}
      {children}
    </HeroChip>
  );
}

/** A count in a small pill, next to a heading, tab or nav label. */
export function Count({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  return (
    <HeroChip size="sm" color={CHIP_COLOR[tone]} variant="soft" className="min-w-5 justify-center tabular-nums">
      {children}
    </HeroChip>
  );
}

const STATUS_ICON: Record<string, { Icon: LucideIcon; className: string }> = {
  Running: { Icon: CircleCheck, className: "fill-ok-dot text-surface" },
  Failing: { Icon: CircleAlert, className: "fill-bad-dot text-surface" },
  Attention: { Icon: TriangleAlert, className: "fill-warn-dot text-surface" },
  Parked: { Icon: CirclePause, className: "fill-fg-3 text-surface" },
  Idle: { Icon: Circle, className: "text-fg-3" },
};

/** The console's status glyph: a filled icon in the status color, optionally with its word. */
export function StatusIcon({ status, label = false, size = 18 }: { status: Status; label?: boolean; size?: number }) {
  const { Icon, className } = STATUS_ICON[status.label] ?? STATUS_ICON.Idle;
  return (
    <span className="inline-flex items-center gap-2" title={label ? undefined : status.label}>
      <Icon aria-hidden size={size} strokeWidth={2} className={`shrink-0 ${className}`} />
      {label ? <span className="text-[13px] text-fg">{status.label}</span> : <span className="sr-only">{status.label}</span>}
    </span>
  );
}

export function ReasonBadge({ reason }: { reason: Reason }) {
  return <Badge tone={SEVERITY_TONE[reason.severity]}>{reason.label}</Badge>;
}

/** Ahead / behind the upstream; non-zero values in the warning color. */
export function SyncValue({ ahead, behind }: { ahead: number; behind: number }) {
  const part = (n: number, Icon: LucideIcon, word: string) => (
    <span className={`inline-flex items-center gap-0.5 tabular-nums ${n ? "font-medium text-warn" : "text-fg-3"}`}>
      <Icon aria-hidden size={13} strokeWidth={2.25} />
      {n}
      <span className="sr-only"> {word}</span>
    </span>
  );
  return (
    <span className="inline-flex items-center gap-2.5">
      {part(ahead, ArrowUp, "ahead")}
      {part(behind, ArrowDown, "behind")}
    </span>
  );
}

/** CI on the latest pushed commit of the current branch. */
export function CiBadge({ github, loaded }: { github: OverviewEntry["github"] | undefined; loaded: boolean }) {
  if (!loaded) return <span className="text-[13px] text-fg-3">Checking</span>;
  if (!github) return <span className="text-[13px] text-fg-3" title="Not on GitHub">—</span>;
  return <ChecksBadge state={github.ci} />;
}

/** A commit's combined checks, in the same words everywhere: Passing, Failing, In progress, No checks. */
export function ChecksBadge({ state }: { state: CheckState | null }) {
  switch (state) {
    case "SUCCESS":
      return <Badge tone="ok" dot>Passing</Badge>;
    case "FAILURE":
    case "ERROR":
      return <Badge tone="bad" dot>Failing</Badge>;
    case "PENDING":
    case "EXPECTED":
      return <Badge tone="warn" dot>In progress</Badge>;
    default:
      return <span className="text-[13px] text-fg-3">No checks</span>;
  }
}

// ---- Page structure ----

/**
 * The console title bar: optional back arrow, the page title and its status on
 * the left, with an optional quiet line under them (a project's folder and
 * repo); the page's actions at the far right (under the title when it wraps,
 * on phones).
 */
export function TitleBar({
  title,
  onBack,
  backLabel = "Back",
  status,
  subtitle,
  actions,
}: {
  title: ReactNode;
  onBack?: () => void;
  backLabel?: string;
  status?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center gap-x-5 gap-y-2 border-b border-line bg-surface/95 px-5 py-3.5 backdrop-blur-sm sm:px-8">
      <div className="flex min-w-0 items-center gap-2">
        {onBack && <Button variant="plain" icon={ArrowLeft} onClick={onBack} aria-label={backLabel} title={`${backLabel} (Esc)`} />}
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h1 className="min-w-0 text-[22px] leading-tight font-normal wrap-break-word text-fg">{title}</h1>
            {status}
          </div>
          {subtitle && <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-fg-3">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="-ml-2 flex flex-wrap items-center gap-0.5 sm:-mr-2 sm:ml-auto sm:justify-end">{actions}</div>}
    </div>
  );
}

/** Page body: the padded column under the title bar. */
export function PageBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-8 sm:py-7 ${className}`}>{children}</div>;
}

export function Card({ children, className = "", ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <section className={`min-w-0 rounded-lg border border-line bg-surface ${className}`} {...rest}>
      {children}
    </section>
  );
}

export function CardHeader({
  id,
  title,
  icon: Icon,
  count,
  countTone,
  description,
  actions,
}: {
  id?: string;
  title: ReactNode;
  icon?: LucideIcon;
  count?: ReactNode;
  countTone?: Tone;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-line px-5 py-3.5">
      <div className="min-w-0">
        <h2 id={id} className="flex items-center gap-2 text-[15px] leading-tight font-medium text-fg">
          {Icon && <Icon aria-hidden size={17} strokeWidth={2} className="shrink-0 text-fg-3" />}
          {title}
          {count !== undefined && count !== null && <Count tone={countTone}>{count}</Count>}
        </h2>
        {description && <p className="mt-0.5 text-[12.5px] text-fg-3">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-1">{actions}</div>}
    </div>
  );
}

/** A card with a header; the usual container for one job on a page. */
export function Panel({
  id,
  title,
  icon,
  count,
  countTone,
  description,
  actions,
  footer,
  className = "",
  bodyClassName = "p-5",
  children,
}: {
  id: string;
  title: ReactNode;
  icon?: LucideIcon;
  count?: ReactNode;
  countTone?: Tone;
  description?: ReactNode;
  actions?: ReactNode;
  /** A footer link row, e.g. "Go to Todos". */
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <Card aria-labelledby={id} className={`flex flex-col ${className}`}>
      <CardHeader id={id} title={title} icon={icon} count={count} countTone={countTone} description={description} actions={actions} />
      <div className={`flex-1 ${bodyClassName}`}>{children}</div>
      {footer && <div className="border-t border-line px-3 py-2">{footer}</div>}
    </Card>
  );
}

/** Label / value rows, as on a console resource's Details tab. */
export function PropertyList({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-line">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-1 gap-0.5 px-5 py-3 sm:grid-cols-[176px_minmax(0,1fr)] sm:gap-5">
          <dt className="text-[13px] text-fg-3">{r.label}</dt>
          <dd className="min-w-0 text-[13px] wrap-break-word text-fg">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Lists show their first rows; this reveals the rest. */
export function ShowAll({
  total,
  limit,
  expanded,
  onToggle,
}: {
  total: number;
  limit: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  if (total <= limit) return null;
  return (
    <TextButton onClick={onToggle} aria-expanded={expanded} className="mt-3">
      {expanded ? "Show fewer" : `Show all ${total}`}
    </TextButton>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <HeroKbd>{children}</HeroKbd>;
}

export function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 py-8 text-center">
      <span className="grid size-10 place-items-center rounded-full bg-hover text-fg-3">
        <Icon aria-hidden size={18} strokeWidth={2} />
      </span>
      <p className="mt-3 text-[14px] font-medium text-fg">{title}</p>
      {children && <div className="mt-1 max-w-sm text-[13px] text-fg-3">{children}</div>}
    </div>
  );
}

// ---- Tabs and filters ----

export interface TabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
  countTone?: Tone;
}

const TabSet = createContext<{ tabs: TabItem<string>[]; value: string; label: string }>({ tabs: [], value: "", label: "" });

/**
 * Resource tabs: HeroUI Tabs in the underline style. Wrap everything from the
 * strip to the content, so the strip (<TabStrip />, e.g. in a sticky header) and
 * the content (<TabPanel>, in the page body) are one tab set: the tabs control
 * the panel, and Left/Right/Home/End move and select. With `shortcuts`, [ and ]
 * select the previous/next tab from anywhere on the page (unless the user is
 * typing in a field).
 */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  shortcuts = false,
  className = "block",
  children,
}: {
  tabs: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  /** Bind [ and ] to the previous/next tab. Use on one tab set per page. */
  shortcuts?: boolean;
  /** The root's layout; a plain block unless the page needs more. */
  className?: string;
  children: ReactNode;
}) {
  const current = Math.max(0, tabs.findIndex((t) => t.id === value));
  useShortcut(
    ["[", "]"],
    (e) => {
      if (tabs.length === 0) return;
      const next = tabs[(current + (e.key === "]" ? 1 : -1) + tabs.length) % tabs.length];
      if (next.id !== value) onChange(next.id);
    },
    { enabled: shortcuts }
  );
  return (
    <TabSet value={{ tabs, value, label }}>
      {/* block: the root only provides the tab set; the page lays itself out. */}
      <HeroTabs variant="secondary" selectedKey={value} onSelectionChange={(key) => onChange(String(key) as T)} className={className}>
        {children}
      </HeroTabs>
    </TabSet>
  );
}

// HeroUI styles its underline variant only when the strip is a direct child of
// the Tabs root. Ours sits in the page's sticky header, so the strip carries the
// underline look itself (and the console's height and type).
const TAB_CLASS =
  "h-12 w-auto shrink-0 gap-2 rounded-none px-5 text-[13.5px] text-fg-2 data-[selected=true]:text-brand-text data-[focus-visible=true]:ring-inset data-[focus-visible=true]:[--tw-ring-offset-width:0px]";

/** The enclosing <Tabs>' strip: blue text and underline on the active tab; scrolls sideways, with arrows, when it doesn't fit. */
export function TabStrip() {
  const { tabs, value, label } = use(TabSet);
  const listRef = useRef<HTMLDivElement>(null);

  // Keep the active tab in view when it changes some other way than by focus ([ ], a link, the URL),
  // or when tabs come and go (Logs appears once containers are known) and push it aside.
  // A frame later: React Aria renders the tabs after the list itself, so on mount they aren't there yet.
  const ids = tabs.map((t) => t.id).join(" ");
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      listRef.current?.querySelector('[role="tab"][aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" })
    );
    return () => cancelAnimationFrame(frame);
  }, [value, ids]);

  return (
    <HeroTabs.ListContainer className="rounded-none bg-surface px-1 shadow-[inset_0_-1px_0_var(--color-line)] sm:px-3">
      <HeroTabs.List ref={listRef} aria-label={label} className="p-0">
        {tabs.map((t) => (
          <HeroTabs.Tab key={t.id} id={t.id} className={TAB_CLASS}>
            {t.label}
            {t.count !== undefined && <Count tone={t.countTone}>{t.count}</Count>}
            <HeroTabs.Indicator className="top-auto bottom-0 h-0.5 rounded-none bg-accent shadow-none" />
          </HeroTabs.Tab>
        ))}
      </HeroTabs.List>
    </HeroTabs.ListContainer>
  );
}

/** The enclosing <Tabs>' content for the active tab. */
export function TabPanel({ id, children }: { id: string; children: ReactNode }) {
  return (
    <HeroTabs.Panel id={id} className="p-0">
      {children}
    </HeroTabs.Panel>
  );
}

/**
 * A compact pick-one group, e.g. Commits / Branches / Stashes: a HeroUI
 * ToggleButtonGroup, so it's a radio group (arrow keys move between options).
 */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  label,
  size = "md",
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  size?: "sm" | "md";
}) {
  return (
    <ToggleButtonGroup
      aria-label={label}
      size={size}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[value]}
      onSelectionChange={(keys) => {
        const [next] = keys;
        if (next !== undefined && next !== value) onChange(String(next) as T);
      }}
      className="max-w-full flex-wrap"
    >
      {items.map((t, i) => (
        <ToggleButton key={t.id} id={t.id}>
          {i > 0 && <ToggleButtonGroup.Separator />}
          {t.id === value && <Check aria-hidden strokeWidth={2.5} />}
          {t.label}
          {t.count !== undefined && <span className="text-[12px] tabular-nums opacity-80">{t.count}</span>}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}

/** A filter chip: a HeroUI ToggleButton; checked chips are tinted with a tick. */
export function Chip({
  active,
  onClick,
  count,
  children,
}: {
  active: boolean;
  onClick: () => void;
  count?: number;
  children: ReactNode;
}) {
  return (
    <ToggleButton size="sm" isSelected={active} onChange={onClick} className="shrink-0">
      {active && <Check aria-hidden strokeWidth={2.5} />}
      {children}
      {count !== undefined && <span className="tabular-nums opacity-75">{count}</span>}
    </ToggleButton>
  );
}

/**
 * The console filter bar above a table: a HeroUI search field plus optional
 * chips. Esc clears the text; with nothing to clear it passes on (e.g. to "back").
 */
export function FilterBar({
  value,
  onChange,
  placeholder = "Enter property name or value",
  className = "border-b border-line",
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Defaults to a bottom border, for sitting on top of a table. */
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3 ${className}`}>
      <SearchField aria-label="Filter rows" value={value} onChange={onChange} variant="secondary" fullWidth className="min-w-56 flex-1">
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder={placeholder} />
          <SearchField.ClearButton aria-label="Clear filter" />
        </SearchField.Group>
      </SearchField>
      {children && <div className="flex flex-wrap items-center gap-1.5">{children}</div>}
    </div>
  );
}

// ---- Tables ----

export const TABLE = "w-full border-collapse text-left text-[13px]";
export const TH = "h-11 border-b border-line px-4 text-[12.5px] font-medium whitespace-nowrap text-fg-2";
export const TD = "border-b border-line px-5 py-3.5 align-middle";
export const TR = "group cursor-pointer transition-colors hover:bg-hover";

export type SortDir = "asc" | "desc";

/** A sortable column header. */
export function SortTh({
  label,
  icon: LabelIcon,
  active,
  dir,
  onSort,
  className = "",
}: {
  label: string;
  /** Shown in place of the label (which stays its name for screen readers and its tooltip), for a narrow column. */
  icon?: LucideIcon;
  active: boolean;
  dir: SortDir;
  onSort: () => void;
  className?: string;
}) {
  const Icon = dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"} className={`${TH} ${className}`}>
      <button
        type="button"
        onClick={onSort}
        aria-label={LabelIcon ? label : undefined}
        title={LabelIcon ? `Sort by ${label.toLowerCase()}` : undefined}
        className={`group/sort inline-flex items-center gap-1 hover:text-fg ${active ? "text-fg" : ""}`}
      >
        {LabelIcon ? <LabelIcon aria-hidden size={15} strokeWidth={2} /> : label}
        <Icon aria-hidden size={13} strokeWidth={2.25} className={active ? "opacity-100" : "opacity-0 group-hover/sort:opacity-50"} />
      </button>
    </th>
  );
}

// ---- Menus ----

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  onSelect?: () => void;
  href?: string;
  disabled?: boolean;
  danger?: boolean;
  /** Shows a tick: the current choice in a pick-one menu. */
  checked?: boolean;
}

/** A menu's line: an action, or null for a divider. */
export type MenuLine = MenuItem | null;

/** The lines with no divider first, last or twice in a row. */
export function tidyMenu(lines: MenuLine[]): MenuLine[] {
  const out: MenuLine[] = [];
  for (const line of lines) if (line !== null || (out.length > 0 && out[out.length - 1] !== null)) out.push(line);
  while (out.length > 0 && out[out.length - 1] === null) out.pop();
  return out;
}

/**
 * The list inside a menu, shared by ⋮ menus and right-click menus so they
 * look and behave the same. Items are keyed by label, so labels must be
 * unique within a menu.
 */
export function MenuList({ label, items }: { label: string; items: MenuLine[] }) {
  const lines = tidyMenu(items);
  const actions = lines.filter((it): it is MenuItem => it !== null);
  // A pick-one menu (some item has `checked`) shows ticks and is announced as radio items.
  const pickOne = actions.some((it) => it.checked !== undefined);
  return (
    <Dropdown.Menu
      aria-label={label}
      disabledKeys={actions.filter((it) => it.disabled).map((it) => it.label)}
      selectionMode={pickOne ? "single" : "none"}
      selectedKeys={actions.filter((it) => it.checked).map((it) => it.label)}
      onAction={(key) => actions.find((it) => it.label === key)?.onSelect?.()}
    >
      {lines.map((it, i) => {
        if (it === null) return <Separator key={`divider-${i}`} className="my-1" />;
        const Icon = it.icon;
        return (
          <Dropdown.Item
            key={it.label}
            id={it.label}
            textValue={it.label}
            variant={it.danger ? "danger" : "default"}
            href={it.href}
            target={it.href ? "_blank" : undefined}
            rel={it.href ? "noopener noreferrer" : undefined}
          >
            {Icon && <Icon aria-hidden size={16} strokeWidth={2} className={it.danger ? "text-bad" : "text-fg-2"} />}
            <Label>{it.label}</Label>
            {pickOne && <Dropdown.ItemIndicator />}
          </Dropdown.Item>
        );
      })}
    </Dropdown.Menu>
  );
}

/**
 * A button that opens a list of actions: a HeroUI Dropdown. The list is a
 * popover (a scrolling table can't clip it) with arrow-key navigation and
 * type-ahead; it closes on outside click or Esc and returns focus to the button.
 */
export function Menu({
  label,
  icon,
  text,
  items,
  variant = "plain",
  size = "sm",
}: {
  label: string;
  icon?: LucideIcon;
  text?: ReactNode;
  items: MenuLine[];
  variant?: Variant;
  size?: Size;
}) {
  return (
    <Dropdown>
      <Button variant={variant} size={size} icon={icon} aria-label={text ? undefined : label} title={label}>
        {text}
      </Button>
      <Dropdown.Popover placement="bottom end" className="min-w-52">
        <MenuList label={label} items={items} />
      </Dropdown.Popover>
    </Dropdown>
  );
}

// ---- Dialogs ----

/**
 * A modal dialog: dims the page, closes on Esc or a click outside it, and keeps
 * Tab inside. Focus moves to the dialog itself unless the caller moves it in
 * (to its close button, say); the caller puts it back on close.
 */
export function Dialog({
  labelledBy,
  describedBy,
  onClose,
  className = "",
  children,
}: {
  /** Id of the dialog's title. */
  labelledBy: string;
  describedBy?: string;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDivElement>(null);

  // Runs before the caller's effects, so a caller that focuses something inside wins.
  useEffect(() => {
    if (!dialog.current?.contains(document.activeElement)) dialog.current?.focus();
  }, []);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !dialog.current) return;
    // Disabled buttons can't take focus, so they don't count as the first or last stop.
    const focusable = dialog.current.querySelectorAll<HTMLElement>("button:not(:disabled), [href], [tabindex]:not([tabindex='-1'])");
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="no-drag fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-3 pt-[8vh] sm:p-6 sm:pt-[10vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={`flex max-h-[76vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg bg-surface shadow-pop outline-none motion-safe:animate-dialog-in ${className}`}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * The Workbench mark: a dashboard of project tiles, one with a green status
 * light, on a navy tile. Same artwork as docs/assets/logo.svg and the app
 * icons, with a flat background (the gradient doesn't show at this size).
 */
export function Logo() {
  return (
    <svg aria-hidden viewBox="0 0 512 512" width="28" height="28" className="size-7 shrink-0">
      <rect width="512" height="512" rx="114" fill="#111b2e" />
      <rect x="108" y="108" width="136" height="136" rx="32" fill="#1a73e8" />
      <rect x="268" y="108" width="136" height="136" rx="32" fill="#fff" fillOpacity=".92" />
      <rect x="108" y="268" width="136" height="136" rx="32" fill="#fff" fillOpacity=".92" />
      <rect x="268" y="268" width="136" height="136" rx="32" fill="#fff" fillOpacity=".18" />
      <circle cx="336" cy="336" r="30" fill="#3ddc97" />
    </svg>
  );
}
