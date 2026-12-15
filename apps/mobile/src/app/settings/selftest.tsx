import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function SelfTestRedirect() {
  return <RedirectWithParams to="/band/diagnostics" extra={{ part: 'selftest' }} />;
}
