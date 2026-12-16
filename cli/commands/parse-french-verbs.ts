import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');

export interface FrenchVerb {
  verb: string;
  kind: 'regular' | 'irregular';
  english: string;
  present: string[];
  imparfait: string[];
  passeCompose: string[];
  passeSimple: string[];
  futurSimple: string[];
  conditionnelPresent: string[];
  subjonctifPresent: string[];
  plusQueParfait: string[];
  imperatif: string[];
  gerund: string;
  pastParticiple: string;
}

export function parseFrenchVerbs(): { verbs: FrenchVerb[]; totalVerbs: number } {
  const filePath = path.join(projectRoot, 'data', 'verbs', 'fr-verbs.txt');
  const parsedDir = path.join(projectRoot, 'data-parsed');

  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }

  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);

  let inVerbsSection = false;
  interface RawVerb {
    verb: string;
    kind: 'regular' | 'irregular';
    english: string;
    lines: string[];
  }

  const rawVerbs: RawVerb[] = [];
  let currentVerb: RawVerb | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;

    if (line.startsWith('- ')) {
      const sectionName = line.slice(2).trim();
      if (sectionName === 'verbs') {
        inVerbsSection = true;
      } else {
        inVerbsSection = false;
        if (currentVerb) {
          rawVerbs.push(currentVerb);
          currentVerb = null;
        }
      }
      continue;
    }

    if (!inVerbsSection) continue;

    const matchVerb = line.match(/^(\t|\s{2,4})-\s+([^\s(]+(?:\s+[^\s(=]+)*?)(?:\s*\((regular|irregular)\))?(?:\s*=\s*(.+))?$/i);
    const matchSubLine = line.match(/^(\t\t|\s{5,8})-\s+(.*)$/);

    if (matchSubLine && currentVerb) {
      currentVerb.lines.push(matchSubLine[2]!.trim());
    } else if (matchVerb) {
      if (currentVerb) {
        rawVerbs.push(currentVerb);
      }
      const rawKind = matchVerb[3]?.toLowerCase();
      currentVerb = {
        verb: matchVerb[2]!.trim(),
        kind: rawKind === 'irregular' ? 'irregular' : 'regular',
        english: matchVerb[4]?.trim() || '',
        lines: []
      };
    }
  }

  if (currentVerb) {
    rawVerbs.push(currentVerb);
  }

  const parsedVerbs: FrenchVerb[] = [];

  for (const raw of rawVerbs) {
    if (raw.lines.length < 9) {
      continue;
    }

    const splitItems = (lineStr: string) =>
      lineStr.split(',').map(s => s.trim()).filter(Boolean);

    const present = splitItems(raw.lines[0]!);
    const imparfait = splitItems(raw.lines[1]!);
    const passeCompose = splitItems(raw.lines[2]!);
    const passeSimple = splitItems(raw.lines[3]!);
    const futurSimple = splitItems(raw.lines[4]!);
    const conditionnelPresent = splitItems(raw.lines[5]!);
    const subjonctifPresent = splitItems(raw.lines[6]!);
    const plusQueParfait = splitItems(raw.lines[7]!);
    const imperatif = splitItems(raw.lines[8]!);
    const nonFinite = raw.lines[9] ? splitItems(raw.lines[9]) : [];

    parsedVerbs.push({
      verb: raw.verb,
      kind: raw.kind,
      english: raw.english,
      present,
      imparfait,
      passeCompose,
      passeSimple,
      futurSimple,
      conditionnelPresent,
      subjonctifPresent,
      plusQueParfait,
      imperatif,
      gerund: nonFinite[0] || '',
      pastParticiple: nonFinite[1] || ''
    });
  }

  if (!fs.existsSync(parsedDir)) {
    fs.mkdirSync(parsedDir, { recursive: true });
  }

  const outputPath = path.join(parsedDir, 'french-verbs.json');
  fs.writeFileSync(outputPath, JSON.stringify(parsedVerbs, null, 2), 'utf8');

  return { verbs: parsedVerbs, totalVerbs: parsedVerbs.length };
}
