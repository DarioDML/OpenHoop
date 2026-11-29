import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function SleepJetLagRedirect() {
  return <RedirectWithParams to="/sleep/tonight" extra={{ section: 'trip' }} />;
}
