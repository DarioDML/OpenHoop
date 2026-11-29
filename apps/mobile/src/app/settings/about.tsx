import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function AboutRedirect() {
  return <RedirectWithParams to="/you" extra={{ section: 'about', open: 'about' }} />;
}
