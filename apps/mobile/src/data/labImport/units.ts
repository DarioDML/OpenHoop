import { BIOMARKER_UNITS, LAB_LIMITS, type BiomarkerId } from '@/data/labs';

const MICRO = 'µ';

const UNIT_LABELS: Readonly<Record<string, string>> = {
  'mmol/l': 'mmol/L',
  'mg/dl': 'mg/dL',
  '%': '%',
  'mmol/mol': 'mmol/mol',
  'ng/ml': 'ng/mL',
  'µg/l': 'µg/L',
  'mcg/l': 'µg/L',
  'pmol/l': 'pmol/L',
  'nmol/l': 'nmol/L',
  'miu/l': 'mIU/L',
  'mu/l': 'mIU/L',
  'me/l': 'mIU/L',
  'mie/l': 'mIU/L',
  'µiu/ml': 'µIU/mL',
  'µu/ml': 'µIU/mL',
  'µie/ml': 'µIU/mL',
  'mg/l': 'mg/L',
  'g/dl': 'g/dL',
  'g/l': 'g/L',
  'µmol/l': 'µmol/L',
  'mcmol/l': 'µmol/L',
  'fl': 'fL',
  'u/l': 'U/L',
  'iu/l': 'U/L',
  'ie/l': 'U/L',
  'µkat/l': 'µkat/L',
  '10^9/l': '10^9/L',
  '10*9/l': '10^9/L',
  '10e9/l': '10^9/L',
  'x10^9/l': '10^9/L',
  'x10e9/l': '10^9/L',
  '10⁹/l': '10^9/L',
  '/nl': '10^9/L',
  '10^3/µl': '10^3/µL',
  '10*3/µl': '10^3/µL',
  '10³/µl': '10^3/µL',
  'x10^3/µl': '10^3/µL',
  'k/µl': '10^3/µL',
  '10^3/ul': '10^3/µL',
  '10*3/ul': '10^3/µL',
  '10³/ul': '10^3/µL',
  'x10^3/ul': '10^3/µL',
  'k/ul': '10^3/µL',
  'x1.000/µl': '10^3/µL',
  'x1000/µl': '10^3/µL',
  'x1.000/ul': '10^3/µL',
  'x1000/ul': '10^3/µL',
  '/µl': '/µL',
  '/ul': '/µL',
  '/mm3': '/µL',
  '/mm³': '/µL',
};

/** A Map, so that a printed word such as "constructor" finds nothing. */
const UNIT_LOOKUP: ReadonlyMap<string, string> = new Map(Object.entries(UNIT_LABELS));

function unitKey(raw: string): string {
  return raw
    .replace(/\s+/g, '')
    .replace(/μ/g, MICRO)
    .replace(/^u(?=[a-z]+\/)/i, MICRO)
    .toLowerCase()
    .replace(/\/([dm]?)[i1|]$/, '/$1l');
}

export function normalizeUnit(raw: string): string | null {
  const key = unitKey(raw);
  if (key === '') return null;
  return UNIT_LOOKUP.get(key) ?? null;
}

export function unitFits(id: BiomarkerId, label: string): boolean {
  return BIOMARKER_UNITS[id].some((unit) => unit.label === label);
}

const PRINTED_UNIT = /^[A-Za-z0-9µμ%^*./]+$/;

export function printedUnit(raw: string): string | null {
  const known = normalizeUnit(raw);
  if (known !== null) return known;
  const compact = raw.replace(/\s+/g, '');
  if (compact.length === 0 || compact.length > LAB_LIMITS.unitLength || !PRINTED_UNIT.test(compact)) return null;
  if (!/[A-Za-zµμ]/.test(compact) || !compact.includes('/')) return null;
  return compact.replace(/μ/g, MICRO);
}
