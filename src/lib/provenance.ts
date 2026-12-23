export type ProvenanceKind = 'live' | 'delayed' | 'simulated' | 'stale' | 'unavailable';

export type Provenance = {
  kind: ProvenanceKind;
  source: string;
  asOf: string | null;
  note?: string;
};

const LABEL: Record<ProvenanceKind, string> = {
  live: 'LIVE',
  delayed: 'DELAYED',
  simulated: 'SIMULATED',
  stale: 'STALE',
  unavailable: 'UNAVAILABLE',
};

export function provenanceLabel(p: Provenance): string {
  return LABEL[p.kind];
}

export function provenanceTone(p: Provenance): 'pos' | 'warn' | 'neg' | 'accent' | 'muted' {
  switch (p.kind) {
    case 'live': return 'pos';
    case 'delayed': return 'accent';
    case 'simulated': return 'warn';
    case 'stale': return 'warn';
    default: return 'neg';
  }
}

/** Phase 1 default: every dataset in this build is generated locally and labelled. */
export function simulated(source: string, note?: string): Provenance {
  return {
    kind: 'simulated',
    source,
    asOf: new Date().toISOString(),
    note: note ?? 'Generated locally by the CODE-F UI layer. No market connection exists.',
  };
}

export function notConnected(source: string): Provenance {
  return { kind: 'unavailable', source, asOf: null, note: 'Backend service not yet operational.' };
}