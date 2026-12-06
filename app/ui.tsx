'use client';

// `@sovereignfs/ui` is one bundle with components that use React context, so a Server Component cannot import it directly. It is
// re-exported from here, a Client Component module, and pages import the parts they use from "./ui". They still render on the server.
export {
  Alert,
  AppTile,
  AuthCard,
  AuthFooter,
  AuthLink,
  AuthNotice,
  Badge,
  BrandBadge,
  Button,
  ButtonLink,
  CardTileGrid,
  EmptyState,
  Icon,
  Item,
  PageContainer,
  PageHeader,
} from '@sovereignfs/ui';
