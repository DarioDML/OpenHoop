import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function SleepAlarmRedirect() {
  return <RedirectWithParams to="/sleep/tonight" extra={{ section: 'alarm' }} />;
}
