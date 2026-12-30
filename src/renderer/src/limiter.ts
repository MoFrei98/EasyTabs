/** Ab diesem Pegel in dB wird leiser gedreht. Ganze Songs liegen fast immer darunter und bleiben unverändert. */
const THRESHOLD = -4;
/**
 * Der Kompressor des Browsers hebt von sich aus alles um gut 2 dB an. Ein Teil davon ist willkommen,
 * der Rest geht als Abstand zum Vollausschlag drauf.
 */
const OUTPUT_GAIN = 0.9;

/** Hält Lautstärkespitzen unter dem Vollausschlag. Eingang ist der Rückgabewert, der Ausgang liegt am Lautsprecher. */
export function createLimiter(context: AudioContext): AudioNode {
    const limiter = new DynamicsCompressorNode(context, {
        threshold: THRESHOLD,
        knee: 0,
        ratio: 20,
        attack: 0.001,
        release: 0.1
    });
    limiter.connect(new GainNode(context, { gain: OUTPUT_GAIN })).connect(context.destination);
    return limiter;
}
