import { describe, it, expect, vi } from 'vitest';
import { TTSManager } from '../js/tts.js';

describe('Dual-Voice TTSManager (Issue #12)', () => {
    it('pairs distinct voices and plays dialogue turns sequentially with speed & controls', () => {
        const spoken = [];
        const synthMock = {
            speaking: false,
            paused: false,
            getVoices: () => [
                { name: 'Voice A', lang: 'en-US' },
                { name: 'Voice B', lang: 'en-GB' },
            ],
            speak: vi.fn((utt) => {
                spoken.push(utt);
            }),
            pause: vi.fn(),
            resume: vi.fn(),
            cancel: vi.fn(),
        };

        class MockUtterance {
            constructor(text) {
                this.text = text;
                this.rate = 1;
                this.pitch = 1;
                this.voice = null;
                this.onend = null;
                this.onerror = null;
            }
        }

        const onTurnChange = vi.fn();
        const onComplete = vi.fn();
        const mgr = new TTSManager({
            synth: synthMock,
            UtteranceCtor: MockUtterance,
            onTurnChange,
            onComplete,
        });

        mgr.setSpeed(1.5);
        mgr.play([
            { speaker: 'A', text: 'Hello from A.' },
            { speaker: 'B', text: 'Hello from B.' },
        ]);

        expect(spoken).toHaveLength(1);
        expect(spoken[0].voice.name).toBe('Voice A');
        expect(spoken[0].rate).toBe(1.5);
        expect(onTurnChange).toHaveBeenCalledWith(0, { speaker: 'A', text: 'Hello from A.' });

        // Advance to turn 2
        spoken[0].onend();
        expect(spoken).toHaveLength(2);
        expect(spoken[1].voice.name).toBe('Voice B');

        // Pause / Resume / Stop
        mgr.pause();
        expect(mgr.state).toBe('paused');
        mgr.resume();
        expect(mgr.state).toBe('playing');

        // Complete playback
        spoken[1].onend();
        expect(onComplete).toHaveBeenCalledTimes(1);
        expect(mgr.state).toBe('idle');
    });

    it('reports error gracefully when speechSynthesis is unsupported', () => {
        const onError = vi.fn();
        const mgr = new TTSManager({ synth: null, UtteranceCtor: null, onError });
        mgr.play([{ speaker: 'A', text: 'Test.' }]);
        expect(onError).toHaveBeenCalledTimes(1);
        expect(mgr.isSupported()).toBe(false);
    });
});
