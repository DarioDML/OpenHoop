import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function LoadWeekRedirect() {
  return <RedirectWithParams to="/training" extra={{ range: 'week' }} />;
}
