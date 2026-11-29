import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function SleepPlannerRedirect() {
  return <RedirectWithParams to="/sleep/tonight" extra={{ section: 'planner' }} />;
}
