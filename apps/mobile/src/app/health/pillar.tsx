import { useLocalSearchParams } from 'expo-router';

import { isContributorId } from '@/data/contributors';
import { isPillarId } from '@/data/healthspanDerived';
import { RedirectWithParams } from '@/ui/RedirectWithParams';

export default function PillarRedirect() {
  const params = useLocalSearchParams<{ id?: string; contributor?: string }>();
  const sheet = isContributorId(params.contributor) ? 'contributor' : isPillarId(params.id) ? 'pillar' : 'pillars';
  return <RedirectWithParams to="/health/body-age" extra={{ sheet }} />;
}
