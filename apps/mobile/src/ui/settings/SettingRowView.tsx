import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useT } from '@/i18n/useT';
import { AppText } from '@/ui/AppText';
import { Chip } from '@/ui/Chip';
import { Segmented, Toggle } from '@/ui/controls';
import { CapHeader, ListGroup, ListRow } from '@/ui/ListGroup';
import { RowStatus } from '@/ui/manage/rows';
import { spacing, useTheme } from '@/ui/theme';

import { settingById, type SettingDescriptor } from './settingsIndex';

export interface SegmentOption {
  value: string;
  label: string;
  testID?: string;
}

interface BindingBase {
  sub?: string;
  value?: string;
  status?: ReactNode;
  statusRight?: boolean;
  statusTestID?: string;
  extra?: ReactNode;
  disabled?: boolean;
  controlTestID?: string;
}

export type SettingBinding =
  | (BindingBase & { kind: 'toggle'; on: boolean; onChange: (on: boolean) => void })
  | (BindingBase & { kind: 'segmented'; selected: string; options: readonly SegmentOption[]; onSelect: (value: string) => void; wrap?: boolean })
  | (BindingBase & { kind: 'press'; onPress: () => void; destructive?: boolean; expanded?: boolean })
  | (BindingBase & { kind: 'info' });

export type SettingBindings = Readonly<Partial<Record<string, SettingBinding>>>;

export function choice<T extends string>(
  selected: T,
  options: ReadonlyArray<{ value: T; label: string; testID?: string }>,
  onSelect: (value: T) => void,
  base: BindingBase & { wrap?: boolean } = {},
): SettingBinding {
  return {
    ...base,
    kind: 'segmented',
    selected,
    options,
    onSelect: (value) => {
      const match = options.find((option) => option.value === value);
      if (match !== undefined) onSelect(match.value);
    },
  };
}

function rowTestID(setting: SettingDescriptor): string {
  return `setting-row-${setting.id}`;
}

function SettingChip({ setting }: { setting: SettingDescriptor }) {
  const { t } = useT();
  if (setting.chip === undefined) return null;
  const label = setting.chip === 'notBuilt' ? t('appSettings.integrations.notBuilt') : t('health.hub.notAvailable');
  return (
    <RowStatus placement="chip">
      <Chip label={label} tone={setting.chip === 'notBuilt' ? 'pink' : 'neutral'} small testID={`${rowTestID(setting)}-chip`} />
    </RowStatus>
  );
}

interface RowViewProps {
  setting: SettingDescriptor;
  binding?: SettingBinding;
}

export function SettingRowView({ setting, binding }: RowViewProps) {
  const { t } = useT();
  const { colors } = useTheme();
  const title = t(setting.label);
  const subtitle = binding?.sub ?? (setting.sub === undefined ? undefined : t(setting.sub));
  const statusRight = binding?.statusRight === true && binding.status !== undefined;
  const chip =
    binding?.status === undefined ? (
      <SettingChip setting={setting} />
    ) : (
      <RowStatus placement={statusRight ? 'right' : 'chip'} testID={binding.statusTestID}>
        {binding.status}
      </RowStatus>
    );
  const hasChip = !statusRight && (binding?.status !== undefined || setting.chip !== undefined);
  const right = statusRight ? chip : undefined;
  const testID = rowTestID(setting);
  const disabled = binding?.disabled === true;
  const extra = binding?.extra ?? null;

  if (binding?.kind === 'segmented') {
    return (
      <View testID={testID} style={{ gap: spacing.sm, paddingVertical: spacing.md, opacity: disabled ? 0.6 : 1 }}>
        <View style={{ gap: 3 }}>
          <AppText variant="body" style={{ fontWeight: '500' }}>
            {title}
          </AppText>
          {subtitle ? (
            <AppText variant="label" muted>
              {subtitle}
            </AppText>
          ) : null}
        </View>
        <Segmented<string>
          testID={binding.controlTestID ?? `${testID}-control`}
          value={binding.selected}
          onChange={(value) => {
            if (!disabled) binding.onSelect(value);
          }}
          options={binding.options}
          wrap={binding.wrap}
          track={colors.surfaceAlt}
        />
        {extra}
      </View>
    );
  }

  const row =
    binding?.kind === 'toggle' ? (
      <ListRow
        title={title}
        subtitle={subtitle}
        chip={hasChip ? chip : undefined}
        chevron={false}
        disabled={disabled}
        right={<Toggle label={title} value={binding.on} onChange={binding.onChange} disabled={disabled} testID={binding.controlTestID ?? `${testID}-control`} />}
        testID={testID}
      />
    ) : binding?.kind === 'press' ? (
      <ListRow
        title={title}
        subtitle={subtitle}
        value={binding.value}
        chip={hasChip ? chip : undefined}
        right={right}
        onPress={binding.onPress}
        destructive={binding.destructive}
        disabled={disabled}
        expanded={binding.expanded}
        testID={testID}
      />
    ) : (
      <ListRow
        title={title}
        subtitle={subtitle}
        value={binding?.value}
        chip={hasChip ? chip : undefined}
        right={right}
        href={setting.href}
        chevron={setting.href !== undefined}
        disabled={disabled}
        testID={testID}
      />
    );

  if (extra === null) return row;
  return (
    <View>
      {row}
      <View style={{ paddingBottom: spacing.md, gap: spacing.sm }}>{extra}</View>
    </View>
  );
}

export interface SectionKit {
  bindings: SettingBindings;
  sheets?: ReactNode;
  footer?: ReactNode;
}

interface GroupProps {
  ids: readonly string[];
  bindings: SettingBindings;
  title?: string;
  footer?: ReactNode;
  children?: ReactNode;
  testID?: string;
}

export function SettingsGroup({ ids, bindings, title, footer, children, testID }: GroupProps) {
  const rows = ids.map((id) => settingById(id)).filter((setting): setting is SettingDescriptor => setting !== undefined);
  if (rows.length === 0) return <>{children}</>;
  return (
    <View style={{ gap: spacing.sm }} testID={testID}>
      {title === undefined ? null : <CapHeader title={title} />}
      <ListGroup>
        {rows.map((setting) => (
          <SettingRowView key={setting.id} setting={setting} binding={bindings[setting.id]} />
        ))}
      </ListGroup>
      {footer}
      {children}
    </View>
  );
}
