import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function SupportRedirect() {
  return <RedirectWithParams to="/you" extra={{ section: 'about', open: 'support' }} />;
}
