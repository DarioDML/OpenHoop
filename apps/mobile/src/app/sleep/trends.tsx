import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function SleepTrendsRedirect() {
  return <RedirectWithParams to="/sleep" extra={{ range: 'week' }} />;
}
