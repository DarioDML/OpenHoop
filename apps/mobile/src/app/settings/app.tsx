import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function AppSettingsRedirect() {
  return <RedirectWithParams to="/you" extra={{ section: 'general' }} />;
}
