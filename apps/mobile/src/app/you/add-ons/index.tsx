import { ADD_ONS } from '@/data/addOns';
import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { isIos } from '@/lib/platform';
import { AddOnCard, AndroidOnlyCard } from '@/ui/addOns/AddOnCard';
import { groupOf, statusOf, type AddOnGroup } from '@/ui/addOns/addOnView';
import { ADD_ON_CONTENT } from '@/ui/addOns/content';
import { useAddOns, type AddOnItem } from '@/ui/addOns/useAddOns';
import { AppText } from '@/ui/AppText';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { SettingsPage } from '@/ui/manage/SettingsPage';
import { useTheme } from '@/ui/theme';

const GROUPS: readonly { id: AddOnGroup; title: TranslationKey }[] = [
  { id: 'todo', title: 'addOns.group.todo' },
  { id: 'installed', title: 'addOns.group.installed' },
  { id: 'available', title: 'addOns.group.available' },
];

function InstalledRows({ items, title }: { items: readonly AddOnItem[]; title?: string }) {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <ListGroup title={title}>
      {items.map((item) => (
        <ListRow
          key={item.addOn.id}
          icon={{ icon: ADD_ON_CONTENT[item.addOn.id].icon, color: colors.accent, background: colors.accentSoft }}
          title={item.addOn.name}
          subtitle={t(statusOf(item).text)}
          href={{ pathname: '/you/add-ons/[id]', params: { id: item.addOn.id } }}
          testID={`add-on-row-${item.addOn.id}`}
        />
      ))}
    </ListGroup>
  );
}

function AddOnList() {
  const { t } = useT();
  const items = ADD_ONS.map(useAddOns());
  const groups = GROUPS.map(({ id, title }) => ({ id, title, items: items.filter((item) => groupOf(item.state, item.on) === id) })).filter((group) => group.items.length > 0);
  const titled = groups.length > 1;
  return (
    <>
      <AppText variant="body" soft>
        {t('addOns.intro')}
      </AppText>
      {groups.map((group) =>
        group.id === 'installed' ? (
          <InstalledRows key={group.id} items={group.items} title={titled ? t(group.title) : undefined} />
        ) : (
          [titled ? <CapHeader key={group.id} title={t(group.title)} /> : null, ...group.items.map((item) => <AddOnCard key={item.addOn.id} item={item} />)]
        ),
      )}
      <AppText variant="caption" muted>
        {t('addOns.end')}
      </AppText>
    </>
  );
}

export default function AddOnsScreen() {
  const { t } = useT();
  return (
    <SettingsPage title={t('set.section.addons')} testID="add-ons-screen">
      {isIos() ? <AndroidOnlyCard /> : <AddOnList />}
    </SettingsPage>
  );
}
