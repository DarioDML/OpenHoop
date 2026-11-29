import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function PlanWeeklyReportRedirect() {
  return <RedirectWithParams to="/week" extra={{ range: 'week' }} />;
}
