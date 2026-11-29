import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function IntegrationsRedirect() {
  return <RedirectWithParams to="/you" extra={{ section: 'connections' }} />;
}
