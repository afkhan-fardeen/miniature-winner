/**
 * The only module feature code may import UI from. Astryx is confined to this folder
 * (and src/app/providers.tsx); see docs/plan/07-ux.md, Component wrapping strategy.
 */
export { Button, type ButtonProps } from './Button';
export { Chip, BadgeAccent } from './Chip';
export { ThemeToggle } from './ThemeToggle';
export { ThemeScript } from './ThemeScript';
export {
  SeverityBadge,
  StatusPill,
  KindTag,
  type Severity,
  type IssueStatus,
} from './SeverityBadge';
export { DataTable, type DataColumn } from './DataTable';
export { Tabs, type TabItem } from './Tabs';
export { PanelTabs } from './PanelTabs';
export { ConfirmDialog } from './ConfirmDialog';
export { TextField } from './TextField';
export { useNotify, type NotifyOptions } from './Toast';
export { Banner } from './Banner';
export { Sheet } from './Sheet';
export { AppShell, type NavItem, type ShellSite } from './AppShell';
export {
  Card,
  PageHeader,
  StatCard,
  EmptyState,
  ErrorState,
  Skeleton,
  LoadingBlock,
  StepList,
  DiffView,
  Meter,
  Stack,
  Row,
  StatGrid,
  Time,
  LinkButton,
  ScoreRing,
  Sparkline,
  SeverityBar,
  Timeline,
  KeyValue,
  Split,
  Pill,
  NavTabs,
  Toolbar,
  type TimelineEntry,
} from './layout-parts';
export {
  Logo,
  LogoMark,
  LogoStacked,
  Wordmark,
  ParentWordmark,
  EndorsedLogo,
  type LogoVariant,
} from './brand/Logo';
export { Icon, CHECK_KIND_ICON, type IconName } from './brand/Icon';
export { Illustration, type IllustrationKind } from './brand/Illustration';
export {
  Input,
  Select,
  Checkbox,
  Switch,
  SubmitButton,
  FormError,
  CopyField,
  IconButton,
  FormDialog,
} from './forms';
