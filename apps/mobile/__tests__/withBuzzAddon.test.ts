import { applyBuzzAddon } from '../plugins/withBuzzAddon';

const SETTINGS = "rootProject.name = 'OpenHoop'\n\ninclude ':app'\n";

describe('withBuzzAddon', () => {
  it('adds the add-on to the Gradle project once', () => {
    const once = applyBuzzAddon(SETTINGS);
    expect(once).toContain("include ':buzz-addon'");
    expect(once).toContain("project(':buzz-addon').projectDir = new File(rootDir, '../buzz-addon')");
    expect(applyBuzzAddon(once)).toBe(once);
  });

  it('refuses a settings file it does not recognise', () => {
    expect(() => applyBuzzAddon('')).toThrow('withBuzzAddon');
  });
});
