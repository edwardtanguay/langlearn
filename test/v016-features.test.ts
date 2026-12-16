import { describe, it, expect } from 'vitest'
import { parseImportText } from '../server/utils/import-parser'
import { analyzeImportRows } from '../server/utils/import-service'
import { isActivityVisible } from '../app/utils/allowedLanguages'
import frenchVerbs from '../data-parsed/french-verbs.json'
import italianVerbs from '../data-parsed/italian-verbs.json'

describe('v0.16.0 features verification', () => {
  it('parses multiple // directives (tags + rank) end-to-end on Google Translate imports', () => {
    const tsv = [
      'English\tFrench\tto attend class //t.class //499\tassister au cours',
      'English\tFrench\tto speak fluently //t.class //t.verb //485\tparler couramment'
    ].join('\n')

    const rows = parseImportText(tsv)
    expect(rows).toHaveLength(2)

    const { willImport, willNotImport } = analyzeImportRows(new Set(), rows, 'en')
    expect(willNotImport).toHaveLength(0)
    expect(willImport).toHaveLength(2)

    expect(willImport[0]!.front).toBe('to attend class')
    expect(willImport[0]!.back).toBe('assister au cours')
    expect(willImport[0]!.tags).toEqual(['class'])
    expect(willImport[0]!.rank).toBe(4.99)

    expect(willImport[1]!.front).toBe('to speak fluently')
    expect(willImport[1]!.tags).toEqual(['class', 'verb'])
    expect(willImport[1]!.rank).toBe(4.85)
  })

  it('has 100 unique French verbs (30 regular, 70 irregular) with all 9 tenses', () => {
    expect(frenchVerbs).toHaveLength(100)
    const regular = frenchVerbs.filter((v: any) => v.kind === 'regular')
    const irregular = frenchVerbs.filter((v: any) => v.kind === 'irregular')
    expect(regular).toHaveLength(30)
    expect(irregular).toHaveLength(70)

    const tenseKeys = [
      'present',
      'imparfait',
      'passeCompose',
      'passeSimple',
      'futurSimple',
      'conditionnelPresent',
      'subjonctifPresent',
      'plusQueParfait',
      'imperatif'
    ]
    for (const v of frenchVerbs as any[]) {
      expect(v.english.length).toBeGreaterThan(0)
      expect(v.gerund.length).toBeGreaterThan(0)
      expect(v.pastParticiple.length).toBeGreaterThan(0)
      for (const k of tenseKeys) {
        expect(Array.isArray(v[k])).toBe(true)
        expect(v[k]).toHaveLength(6)
      }
    }
  })

  it('includes all 6 newly added Italian verbs with complete conjugations', () => {
    const required = ['capitare', 'attraversare', 'condividere', 'insegnare', 'raggiungere', 'cuocere']
    const byName = new Map((italianVerbs as any[]).map(v => [v.verb, v]))
    for (const name of required) {
      const verb = byName.get(name)
      expect(verb, `Missing Italian verb: ${name}`).toBeDefined()
      expect(verb.presente).toHaveLength(6)
      expect(verb.passatoProssimo).toHaveLength(6)
      expect(verb.pastParticiple.length).toBeGreaterThan(0)
    }
  })

  it('filters French and Italian verb pages by allowedLanguages', () => {
    expect(isActivityVisible('/activities/french-verbs', new Set(['fr']))).toBe(true)
    expect(isActivityVisible('/activities/french-verbs', new Set(['es']))).toBe(false)
    expect(isActivityVisible('/activities/italian-verbs', new Set(['it']))).toBe(true)
    expect(isActivityVisible('/activities/italian-verbs', new Set(['fr']))).toBe(false)
  })

  it('matches Italian standalone ci/ce/c\' and ne without false positives', () => {
    const ciRegex = /(?:^|[^\p{L}])(?:(?:ci|ce)(?=[^\p{L}]|$)|c'(?=\p{L}))/iu
    const neRegex = /(?:^|[^\p{L}])ne(?=[^\p{L}]|$)/iu

    expect(ciRegex.test('Ci vado domani')).toBe(true)
    expect(ciRegex.test("Non c'è problema")).toBe(true)
    expect(ciRegex.test("Ce l'ho fatta")).toBe(true)
    expect(ciRegex.test('abito vicino alla città')).toBe(false)

    expect(neRegex.test('Non ne posso più')).toBe(true)
    expect(neRegex.test('Ne voglio due')).toBe(true)
    expect(neRegex.test('va bene, il cane mangia il pane alla fine')).toBe(false)
  })
})
