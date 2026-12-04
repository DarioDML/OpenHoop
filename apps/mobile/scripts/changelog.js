const fs = require('node:fs');
const path = require('node:path');

const HEADING = /^## (\d+\.\d+\.\d+)\b.*$/;
const ROOT_CHANGELOG = path.join(__dirname, '..', '..', '..', 'CHANGELOG.md');
const BUNDLE = path.join(__dirname, '..', 'src', 'data', 'changelog.json');

function changelogSections(markdown) {
  const sections = {};
  let version = null;
  let lines = [];
  const close = () => {
    if (version !== null) sections[version] = lines.join('\n').trim();
  };
  for (const line of markdown.split(/\r?\n/)) {
    const match = HEADING.exec(line);
    if (match) {
      close();
      version = match[1];
      lines = [];
    } else if (line.startsWith('## ')) {
      close();
      version = null;
    } else if (version !== null) {
      lines.push(line);
    }
  }
  close();
  return sections;
}

function changelogSection(markdown, version) {
  const sections = changelogSections(markdown);
  return Object.prototype.hasOwnProperty.call(sections, version) ? sections[version] : null;
}

function main(argv) {
  const markdown = fs.readFileSync(ROOT_CHANGELOG, 'utf8');
  const [command, version] = argv;
  if (command === 'section' && version) {
    const section = changelogSection(markdown, version);
    if (section === null) {
      process.stderr.write(`CHANGELOG.md has no section for ${version}\n`);
      return 1;
    }
    process.stdout.write(`${section}\n`);
    return 0;
  }
  if (command === 'json') {
    fs.writeFileSync(BUNDLE, `${JSON.stringify(changelogSections(markdown), null, 2)}\n`);
    return 0;
  }
  process.stderr.write('usage: changelog.js section <version> | json\n');
  return 2;
}

module.exports = { changelogSections, changelogSection };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
