import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function LoadTrendsRedirect() {
  return <RedirectWithParams to="/training" extra={{ range: 'month' }} />;
}
