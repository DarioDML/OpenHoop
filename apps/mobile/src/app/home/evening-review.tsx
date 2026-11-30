import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function EveningReviewRedirect() {
  return <RedirectWithParams to="/brief" extra={{ slot: 'evening' }} />;
}
