import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function PrivacyRedirect() {
  return <RedirectWithParams to="/you" extra={{ section: 'privacy' }} />;
}
