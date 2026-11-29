import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function RecoveryImpactsRedirect() {
  return <RedirectWithParams to="/journal" extra={{ tab: 'impacts' }} />;
}
