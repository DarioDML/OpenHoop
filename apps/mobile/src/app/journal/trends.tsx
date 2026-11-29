import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function JournalTrendsRedirect() {
  return <RedirectWithParams to="/journal" extra={{ tab: 'history' }} />;
}
