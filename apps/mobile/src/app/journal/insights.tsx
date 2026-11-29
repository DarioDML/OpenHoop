import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function JournalInsightsRedirect() {
  return <RedirectWithParams to="/journal" extra={{ tab: 'impacts' }} />;
}
