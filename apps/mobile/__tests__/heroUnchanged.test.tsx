import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { createFixtureDays } from '@/data/fixtureSource';
import { Hero } from '@/ui/daily/Hero';

import { FIXTURE_NOW, withAppData } from './support/appData';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

type Json = ReturnType<typeof screen.toJSON>;

function texts(node: Json): string[] {
  if (node === null) return [];
  if (Array.isArray(node)) return node.flatMap((child: Json) => texts(child));
  const single = node as Exclude<Json, null | readonly unknown[]>;
  return (single.children ?? []).flatMap((child) => (typeof child === 'string' ? [child] : texts(child)));
}

const days = createFixtureDays(FIXTURE_NOW);
const index = days.length - 1;

describe('the rings on Today', () => {
  it.each(['classic', 'compact'] as const)('show the same words and numbers as before in the %s hero', async (variant) => {
    await render(withAppData(<Hero days={days} index={index} variant={variant} footnote="Synced 08:00, pull to sync" />, 'en'));
    expect(texts(screen.toJSON())).toMatchSnapshot();
  });

  it.each(['classic', 'compact'] as const)('show the same words and numbers as before in Dutch in the %s hero', async (variant) => {
    await render(withAppData(<Hero days={days} index={index} variant={variant} footnote="Gesynchroniseerd 08:00" />, 'nl'));
    expect(texts(screen.toJSON())).toMatchSnapshot();
  });

  it('keep the old ring caption and label styles', async () => {
    await render(withAppData(<Hero days={days} index={index} variant="classic" />, 'en'));
    const label = screen.getByText('Sleep score', { exact: false });
    expect(StyleSheet.flatten(label.props.style)).toMatchObject({ fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 1.4, textTransform: 'uppercase' });
  });
});
