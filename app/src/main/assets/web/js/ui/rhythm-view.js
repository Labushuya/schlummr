import { html, useState } from '../../vendor/preact-htm.js';
import { duration, MIN, clockOfMinutes } from '../time.js';
import { ageOf, normsAt, phasesAt, stageAt } from '../rhythm.js';
import { openUrl } from '../native.js';
import { useApp } from './common.js';

const STAGES = [
  ['Schlaf rund um die Uhr', 'Tag und Nacht spielen noch keine Rolle, der Schlaf verteilt sich in kurzen Stücken. Neugeborene schlafen meist unruhig ein: Zucken, Grimassen und Geräusche gehören zum aktiven Schlaf und heißen nicht, dass das Kind wach ist.'],
  ['Tag und Nacht trennen sich', 'Ab etwa zwei Monaten bildet sich langsam ein Tagesrhythmus. Mit rund drei Monaten ist er bei vielen deutlich zu erkennen: nachts mehr, tagsüber weniger Schlaf.'],
  ['Der Schlaf baut sich um', 'Das Kind schläft jetzt zunehmend über leichten und ruhigen Schlaf ein statt über den unruhigen. Kurzes Aufwachen zwischen den Zyklen ist normal, und manches Nickerchen endet schon nach einem Zyklus.'],
  ['Von drei auf zwei Nickerchen', 'Die Wachphasen werden deutlich länger. Fällt das dritte Nickerchen weg, kann an diesen Tagen eine etwas frühere Bettzeit helfen.'],
  ['Zwei Nickerchen', 'Der Tag bekommt eine verlässliche Form: meist ein Schlaf am Vormittag und einer am frühen Nachmittag. Der Nachtschlaf ist jetzt gut gebündelt.'],
  ['Von zwei auf ein Nickerchen', 'Rund um anderthalb Jahre stellen die meisten auf einen Mittagsschlaf um. Bis dahin wechseln sich Tage mit einem und mit zwei Nickerchen ab.'],
  ['Ein Mittagsschlaf', 'Ein Schlaf am Mittag reicht. Mit drei Jahren hält noch etwa die Hälfte der Kinder Mittagsschlaf.'],
];

const SOURCES = [
  ['Schlafdauer: Zürcher Längsschnittstudien (Iglowstein u. a., Pediatrics 2003)', 'https://pubmed.ncbi.nlm.nih.gov/12563055/'],
  ['Schlafzyklen und Schlafaufbau im ersten Jahr (Pediatric Research 2026)', 'https://link.springer.com/article/10.1038/s41390-026-04780-4'],
  ['Wachphasen nach Alter (Cleveland Clinic)', 'https://health.clevelandclinic.org/wake-windows-by-age'],
  ['Stillmahlzeiten und nasse Windeln (Universitätsklinikum Tübingen)', 'https://www.medizin.uni-tuebingen.de/files/view/E41WB9nbrJ3qr4KV8wRqjXxk/Stillmen%C3%BC.pdf'],
  ['Stuhlfarbkarte (Stiftung Kindergesundheit)', 'https://www.kindergesundheit.de/Info/Aktuelles/Archiv/News/_docs/Newsletter_02_1.pdf'],
];

const r5 = (/** @type {number} */ m) => Math.round(m / 5) * 5;
const span = (/** @type {number} */ lo, /** @type {number} */ hi) => `${duration(r5(lo) * MIN)} bis ${duration(r5(hi) * MIN)}`;

export function RhythmView() {
  const { store, status, now } = useApp();
  const child = store.child;
  const age = child ? ageOf(child, now) : null;
  const current = Math.min(156, Math.floor(age?.rhythmWeeks ?? 0));
  const [picked, setPicked] = useState(/** @type {number|null} */ (null));
  const week = picked ?? current;
  const n = normsAt(week);
  const [title, text] = STAGES[stageAt(week)];
  const m = status?.model;
  const here = week === current && !age?.unborn;
  const phases = phasesAt(week);
  const share = (/** @type {string} */ k) => phases.filter((p) => p.key === k).reduce((s, p) => s + p.share, 0);
  const cyc = Math.round(n.cycle);
  const naps = n.naps ? (n.naps[0] === n.naps[1] ? `${n.naps[0]}` : `${n.naps[0]} bis ${n.naps[1]}`) : 'noch kein festes Muster';

  return html`<main class="page">
    <h1>${week + 1}. Lebenswoche</h1>
    <p class="quiet">${week === 0 ? 'Die ersten sieben Tage' : `${week} ${week === 1 ? 'Woche' : 'Wochen'} alt${week >= 26 ? `, etwa ${Math.round(week / 4.345)} Monate` : ''}`}${here ? ', so alt ist ' + child?.name + ' gerade' : ''}${here && age?.isCorrected ? ' (korrigiertes Alter)' : ''}</p>
    <input type="range" min="0" max="156" value=${week} aria-label="Alter in Wochen" onInput=${(/** @type {any} */ e) => setPicked(Number(e.target.value))} />
    <div class="range-ends"><span>Geburt</span>${week !== current ? html`<button class="link" onClick=${() => setPicked(null)}>Zurück zu heute</button>` : null}<span>3 Jahre</span></div>

    <section><h2>${title}</h2><p>${text}</p></section>

    <section>
      <h2>Übliche Werte${here && (m?.ownWake || m?.ownNap) ? ` und ${child?.name}` : ''}</h2>
      <dl class="facts">
        <div><dt>Wachphase</dt><dd>${span(n.wakeLo, n.wakeHi)}</dd>${here && m?.ownWake ? html`<dd class="own">zuletzt ${duration(r5(m.ownWake) * MIN)}</dd>` : null}</div>
        <div><dt>Nickerchen am Tag</dt><dd>${naps}</dd></div>
        ${here && m?.ownNap ? html`<div><dt>Dauer eines Nickerchens</dt><dd>etwa ${duration(r5(n.nap) * MIN)}</dd><dd class="own">zuletzt ${duration(r5(m.ownNap) * MIN)}</dd></div>` : null}
        <div><dt>Schlaf in 24 Stunden</dt><dd>${n.totalLo} bis ${n.totalHi} h</dd></div>
        <div><dt>Beginn der Nacht</dt><dd>${week < 6 ? 'noch offen' : `etwa ${clockOfMinutes(r5(n.bed))}`}</dd>${here && m && m.wakeSamples >= 3 ? html`<dd class="own">geplant ${clockOfMinutes(r5(m.bed))}</dd>` : null}</div>
        ${week < 8 ? html`<div><dt>Trinken</dt><dd>8 bis 12-mal in 24 h</dd></div><div><dt>Nasse Windeln</dt><dd>ab Tag 6 etwa 5 bis 6</dd></div>` : null}
      </dl>
    </section>

    <section>
      <h2>Ein Schlafzyklus dauert etwa ${cyc} Minuten</h2>
      <div class="phases" role="img" aria-label=${`Ruhiger Schlaf ${Math.round(share('quiet') * 100)} Prozent, leichter Schlaf ${Math.round(share('light') * 100)} Prozent, unruhiger Schlaf ${Math.round(share('active') * 100)} Prozent`}>
        ${phases.map((p) => html`<svg class=${`ph ${p.key}`} preserveAspectRatio="none" viewBox="0 0 10 10" width=${`${p.share * 100}%`} height="100%"><rect width="10" height="10" /></svg>`)}
      </div>
      <ul class="legend">
        <li><i class="active"></i>Unruhiger Schlaf (Traumschlaf), ${Math.round(share('active') * cyc)} min</li>
        <li><i class="quiet-ph"></i>Ruhiger, tiefer Schlaf, ${Math.round(share('quiet') * cyc)} min</li>
        <li><i class="light"></i>Leichter Schlaf und Übergang, ${Math.round(share('light') * cyc)} min</li>
      </ul>
      <p class="quiet">Am Ende jedes Zyklus wachen Babys kurz auf. Manche schlafen allein weiter, andere brauchen Hilfe. Während ein Schlaf läuft, zeigt „Heute“, wo im Zyklus ihr vermutlich gerade seid.</p>
    </section>

    <section>
      <h2>Woher die Werte kommen</h2>
      <p>Schlafdauer und Zyklen stammen aus Studien. Für Wachphasen gibt es kaum Forschung, sie beruhen auf Erfahrungswerten aus der Praxis. Deshalb gilt: Müdigkeitszeichen wie Gähnen, Augenreiben und Wegschauen gehen vor. Die App misst nichts und ersetzt keinen ärztlichen Rat.</p>
      <ul class="sources">${SOURCES.map(([t, u]) => html`<li><button class="link" onClick=${() => openUrl(u)}>${t}</button></li>`)}</ul>
    </section>
  </main>`;
}
