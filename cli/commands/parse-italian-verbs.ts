import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');

export interface ItalianVerb {
  verb: string;
  kind: 'regular' | 'irregular';
  english: string;
  presente: string[];
  imperfetto: string[];
  passatoProssimo: string[];
  passatoRemoto: string[];
  futuro: string[];
  condizionale: string[];
  congiuntivoPresente: string[];
  congiuntivoImperfetto: string[];
  imperativo: string[];
  gerund: string;
  pastParticiple: string;
  irregularCells: string[];
}

export function parseItalianVerbs(): { verbs: ItalianVerb[]; totalVerbs: number } {
  const filePath = path.join(projectRoot, 'data', 'verbs', 'it-verbs.txt');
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
    const line = lines[i];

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

    const matchVerb = line.match(/^(\t|\s{2,4})-\s+([^\s(]+)(?:\s*\((regular|irregular)\))?(?:\s*=\s*(.+))?$/i);
    const matchSubLine = line.match(/^(\t\t|\s{5,8})-\s+(.*)$/);

    if (matchSubLine && currentVerb) {
      currentVerb.lines.push(matchSubLine[2].trim());
    } else if (matchVerb) {
      if (currentVerb) {
        rawVerbs.push(currentVerb);
      }
      const rawKind = matchVerb[3]?.toLowerCase();
      currentVerb = {
        verb: matchVerb[2].trim(),
        kind: rawKind === 'irregular' ? 'irregular' : 'regular',
        english: matchVerb[4]?.trim() || '',
        lines: []
      };
    }
  }

  if (currentVerb) {
    rawVerbs.push(currentVerb);
  }

  const parsedVerbs: ItalianVerb[] = [];

  for (const raw of rawVerbs) {
    if (raw.lines.length < 9) {
      continue;
    }

    const irregularCells: string[] = [];
    const parseTenseLine = (tenseKey: string, lineStr: string) =>
      lineStr.split(',').map(s => s.trim()).filter(Boolean).map((item, idx) => {
        if (item.startsWith('!')) {
          irregularCells.push(`${tenseKey}:${idx}`);
          return item.replace(/^!+/, '');
        }
        return item;
      });

    const presente = parseTenseLine('presente', raw.lines[0]!);
    const imperfetto = parseTenseLine('imperfetto', raw.lines[1]!);
    const passatoProssimo = parseTenseLine('passatoProssimo', raw.lines[2]!);
    const passatoRemoto = parseTenseLine('passatoRemoto', raw.lines[3]!);
    const futuro = parseTenseLine('futuro', raw.lines[4]!);
    const condizionale = parseTenseLine('condizionale', raw.lines[5]!);
    const congiuntivoPresente = parseTenseLine('congiuntivoPresente', raw.lines[6]!);
    const congiuntivoImperfetto = parseTenseLine('congiuntivoImperfetto', raw.lines[7]!);
    const imperativo = parseTenseLine('imperativo', raw.lines[8]!);
    const nonFiniteRaw = raw.lines[9] ? raw.lines[9].split(',').map(s => s.trim()).filter(Boolean) : [];
    const rawGerund = nonFiniteRaw[0] || '';
    const rawPastParticiple = nonFiniteRaw[1] || '';
    const gerund = rawGerund.startsWith('!') ? (irregularCells.push('gerund'), rawGerund.replace(/^!+/, '')) : rawGerund;
    const pastParticiple = rawPastParticiple.startsWith('!') ? (irregularCells.push('pastParticiple'), rawPastParticiple.replace(/^!+/, '')) : rawPastParticiple;

    parsedVerbs.push({
      verb: raw.verb,
      kind: raw.kind,
      english: raw.english,
      presente,
      imperfetto,
      passatoProssimo,
      passatoRemoto,
      futuro,
      condizionale,
      congiuntivoPresente,
      congiuntivoImperfetto,
      imperativo,
      gerund,
      pastParticiple,
      irregularCells
    });
  }

  if (!fs.existsSync(parsedDir)) {
    fs.mkdirSync(parsedDir, { recursive: true });
  }

  const outputPath = path.join(parsedDir, 'italian-verbs.json');
  fs.writeFileSync(outputPath, JSON.stringify(parsedVerbs, null, 2), 'utf8');

  return { verbs: parsedVerbs, totalVerbs: parsedVerbs.length };
}
