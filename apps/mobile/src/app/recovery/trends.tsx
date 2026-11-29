import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function RecoveryTrendsRedirect() {
  return <RedirectWithParams to="/readiness" extra={{ range: 'week' }} />;
}
