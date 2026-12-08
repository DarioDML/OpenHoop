const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod } = require('expo/config-plugins');

const WIDGET_PLUGIN = 'react-native-android-widget';

function widgetsOf(config) {
  const entry = (config.plugins ?? []).find((plugin) => Array.isArray(plugin) && plugin[0] === WIDGET_PLUGIN);
  return Array.isArray(entry) ? (entry[1]?.widgets ?? []) : [];
}

function nightPathOf(previewImage) {
  const ext = path.extname(previewImage);
  return `${previewImage.slice(0, -ext.length)}.night${ext}`;
}

/**
 * react-native-android-widget copies each `previewImage` into res/drawable. A `<image>.night.<ext>` beside it goes to
 * res/drawable-night under the same name, so a dark phone's widget picker shows the dark widget.
 */
function withWidgetNightPreviews(config) {
  return withDangerousMod(config, [
    'android',
    (cfg) => {
      const nightDir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'drawable-night');
      for (const widget of widgetsOf(cfg)) {
        if (typeof widget.previewImage !== 'string') throw new Error(`Widget ${widget.name} has no previewImage`);
        const source = path.resolve(cfg.modRequest.projectRoot, nightPathOf(widget.previewImage));
        if (!fs.existsSync(source)) throw new Error(`Widget ${widget.name} has no dark preview at ${nightPathOf(widget.previewImage)}`);
        fs.mkdirSync(nightDir, { recursive: true });
        fs.copyFileSync(source, path.join(nightDir, `${widget.name.toLowerCase()}_preview${path.extname(source)}`));
      }
      return cfg;
    },
  ]);
}

module.exports = withWidgetNightPreviews;
module.exports.nightPathOf = nightPathOf;
