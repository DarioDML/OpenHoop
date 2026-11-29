import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function PlanMonthlyReportRedirect() {
  return <RedirectWithParams to="/week" extra={{ range: 'month' }} />;
}
