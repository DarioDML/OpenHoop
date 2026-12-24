import { redirectSystemPath } from '@/app/+native-intent';

const open = (path: string): string => redirectSystemPath({ path, initial: true });

describe('links from outside the app', () => {
  it('cannot start a workout or a route recording', () => {
    expect(open('openhoop://activity/live?type=running&start=1')).toBe('openhoop://activity/live?type=running');
    expect(open('openhoop://activity/gps?start=1')).toBe('openhoop://activity/gps');
    expect(open('/activity/gps?start=1&type=cycling')).toBe('/activity/gps?type=cycling');
  });

  it('cannot adopt or restore a running workout', () => {
    expect(open('openhoop:///activity/live?live=1&restore=1')).toBe('openhoop:///activity/live');
  });

  it('is not fooled by an encoded name or a fragment', () => {
    expect(open('openhoop://activity/live?st%61rt=1')).toBe('openhoop://activity/live');
    expect(open('openhoop://activity/live?start=1#part')).toBe('openhoop://activity/live#part');
  });

  it('keeps every other link as it is', () => {
    expect(open('openhoop:///band/diagnostics?part=selftest')).toBe('openhoop:///band/diagnostics?part=selftest');
    expect(open('openhoop:///')).toBe('openhoop:///');
    expect(open('openhoop://localhost/strava-callback?code=abc')).toBe('/strava-callback');
  });

  it('goes home when a link cannot be read', () => {
    expect(open('openhoop://activity/live?%E0%A4%A=1')).toBe('/');
  });
});
