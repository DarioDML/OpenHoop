import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function SleepLastNightRedirect() {
  return <RedirectWithParams to="/sleep" extra={{ range: 'day' }} />;
}
