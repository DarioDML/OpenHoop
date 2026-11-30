import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function MorningBriefRedirect() {
  return <RedirectWithParams to="/brief" extra={{ slot: 'morning' }} />;
}
