import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';

import type { AddOnContent } from './content';
import { Point } from './parts';

export function AddOnFacts({ content }: { content: AddOnContent }) {
  const { t } = useT();
  return (
    <>
      <ListGroup title={t('addOns.does')}>
        {content.does.map(({ title, sub }) => (
          <ListRow key={title} title={t(title)} subtitle={t(sub)} />
        ))}
      </ListGroup>
      <CapHeader title={t('addOns.sees')} />
      <Card testID="add-on-uses">
        <AppText variant="bodyStrong">{t('addOns.uses')}</AppText>
        {content.uses.map(({ icon, text }) => (
          <Point key={text} lead={{ icon }}>
            {t(text)}
          </Point>
        ))}
      </Card>
      <Card testID="add-on-uses-not">
        <AppText variant="bodyStrong">{t('addOns.usesNot')}</AppText>
        {content.usesNot.map(({ icon, text }) => (
          <Point key={text} lead={{ icon }}>
            {t(text)}
          </Point>
        ))}
      </Card>
      <AppText variant="label" muted>
        {t(content.seesNote)}
      </AppText>
      <CapHeader title={t('addOns.why')} />
      <Card>
        <AppText variant="body" soft>
          {t(content.why)}
        </AppText>
      </Card>
    </>
  );
}
