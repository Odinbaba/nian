import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { safetyCode } from '../core/safety';
import type { Bond } from '../core/types';
import { loadCorpus, safetyVerseIndex, speaksVerse, type Corpus } from '../core/verse';
import { SafetyGrid, SasRow } from './Pairing';

/** The verse corpus, read on first use. `undefined` while loading, `null` if unavailable. */
export function useCorpus() {
  const [c, setC] = useState<Corpus | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void loadCorpus().then((x) => live && setC(x));
    return () => {
      live = false;
    };
  }, []);
  return c;
}

export function VersePoem({ corpus, lines, size = 22, notes = true, delay = 0 }: { corpus: Corpus; lines: number[]; size?: number; notes?: boolean; delay?: number }) {
  return (
    <div className="verse" style={{ ['--vs' as string]: `${size}px` }}>
      {lines.map((n, i) => {
        const l = corpus.line(n);
        return (
          <motion.div key={i} className="verse-line" initial={{ opacity: 0, y: 6, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} transition={{ delay: delay + i * 0.32, duration: 0.6 }}>
            <span className="serif">{l.text}</span>
            {notes && (
              <small>
                {l.author}
                {l.title ? `《${l.title}》` : ''}
              </small>
            )}
          </motion.div>
        );
      })}
    </div>
  );
}

/**
 * 同心码 for a bond: four lines of verse when both apps can read them, otherwise the eight characters.
 * Either way it is the same 64-bit fingerprint of both identity keys.
 */
export function SafetyCode({ myKey, bond, size = 22, compact = false, delay = 0 }: { myKey: string; bond: Bond; size?: number; compact?: boolean; delay?: number }) {
  const corpus = useCorpus();
  const both = speaksVerse(bond.profile.caps);
  const [chars, setChars] = useState(false);
  if (corpus === undefined && both) return <div className="verse-wait" style={{ height: compact ? 64 : size * 7 }} />;
  if (!corpus || !both || chars)
    return (
      <>
        <SafetyGrid chars={safetyCode(myKey, bond.ik)} size={compact ? 18 : Math.round(size * 1.1)} />
        {corpus && both && !compact && (
          <button className="verse-swap" onClick={() => setChars(false)}>
            改看同心诗
          </button>
        )}
      </>
    );
  return (
    <>
      <VersePoem corpus={corpus} lines={safetyVerseIndex(myKey, bond.ik)} size={compact ? 15 : size} notes={!compact} delay={delay} />
      {!compact && (
        <button className="verse-swap" onClick={() => setChars(true)}>
          改看八字码
        </button>
      )}
    </>
  );
}

/** What two devices compare while they tie: a couplet when both can show it, otherwise four pictures. */
export function SasVerse({ sas, verse }: { sas: string[]; verse?: number[] }) {
  const corpus = useCorpus();
  if (verse && corpus) return <VersePoem corpus={corpus} lines={verse} size={22} notes={false} />;
  if (verse && corpus === undefined) return <div className="verse-wait" style={{ height: 76 }} />;
  return <SasRow sas={sas} />;
}

/** Whether this bond will see verse (for choosing the words around it). */
export const usesVerse = (bond: Bond, corpus: Corpus | null | undefined) => !!corpus && speaksVerse(bond.profile.caps);
