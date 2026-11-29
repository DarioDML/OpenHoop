import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function PlanRedirect() {
  return <RedirectWithParams to="/week" extra={{ range: 'week' }} />;
}
