import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function ConnectProviderRedirect() {
  return <RedirectWithParams to="/you" extra={{ section: 'connections' }} />;
}
