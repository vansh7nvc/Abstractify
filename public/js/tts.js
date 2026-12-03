/**
 * Dual-Voice Web Speech TTS Playback Engine
 * Issue #12: Plays structured two-host dialogue turns sequentially with
 * distinct Host A / Host B voices, speed control, and Chrome keep-alive.
 */

export class TTSManager {
    constructor(options = {}) {
        this.synth =
            options.synth ||
            (typeof window !== 'undefined' && 'speechSynthesis' in window
                ? window.speechSynthesis
                : null);
        this.UtteranceCtor =
            options.UtteranceCtor ||
            (typeof window !== 'undefined' && 'SpeechSynthesisUtterance' in window
                ? window.SpeechSynthesisUtterance
                : null);

        this.turns = [];
        this.currentIndex = 0;
        this.speed = 1.0;
        this.state = 'idle'; // 'idle' | 'playing' | 'paused'
        this.voiceA = null;
        this.voiceB = null;
        this.keepAliveTimer = null;

        this.onTurnChange = options.onTurnChange || (() => {});
        this.onStateChange = options.onStateChange || (() => {});
        this.onComplete = options.onComplete || (() => {});
        this.onError = options.onError || (() => {});
    }

    isSupported() {
        return Boolean(this.synth && this.UtteranceCtor);
    }

    getVoices() {
        if (!this.synth || typeof this.synth.getVoices !== 'function') return [];
        const all = this.synth.getVoices() || [];
        const english = all.filter((v) => String(v.lang || '').toLowerCase().startsWith('en'));
        return english.length > 0 ? english : all;
    }

    autoPairVoices() {
        const voices = this.getVoices();
        if (voices.length === 0) return { voiceA: null, voiceB: null };
        if (!this.voiceA) this.voiceA = voices[0];
        if (!this.voiceB) this.voiceB = voices.length > 1 ? voices[1] : voices[0];
        return { voiceA: this.voiceA, voiceB: this.voiceB };
    }

    setVoices(voiceAName, voiceBName) {
        const voices = this.getVoices();
        if (voiceAName) {
            this.voiceA = voices.find((v) => v.name === voiceAName) || this.voiceA;
        }
        if (voiceBName) {
            this.voiceB = voices.find((v) => v.name === voiceBName) || this.voiceB;
        }
    }

    setSpeed(rate) {
        const parsed = Number(rate);
        if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 3.0) {
            this.speed = parsed;
        }
    }

    _setState(nextState) {
        this.state = nextState;
        this.onStateChange(nextState);
    }

    _startKeepAlive() {
        this._stopKeepAlive();
        if (!this.synth || typeof this.synth.pause !== 'function') return;
        this.keepAliveTimer = setInterval(() => {
            if (this.state === 'playing' && this.synth.speaking && !this.synth.paused) {
                this.synth.pause();
                this.synth.resume();
            }
        }, 14000);
    }

    _stopKeepAlive() {
        if (this.keepAliveTimer) {
            clearInterval(this.keepAliveTimer);
            this.keepAliveTimer = null;
        }
    }

    play(turns, startIndex = 0) {
        if (!Array.isArray(turns) || turns.length === 0) return;
        this.stop();
        this.turns = turns;
        this.currentIndex = Math.max(0, startIndex);

        if (!this.isSupported()) {
            this._setState('idle');
            this.onError(new Error('Speech synthesis is not supported in this browser.'));
            return;
        }

        this.autoPairVoices();
        this._setState('playing');
        this._startKeepAlive();
        this._speakCurrentTurn();
    }

    _speakCurrentTurn() {
        if (this.state !== 'playing' || this.currentIndex >= this.turns.length) {
            this._stopKeepAlive();
            this._setState('idle');
            if (this.currentIndex >= this.turns.length && this.turns.length > 0) {
                this.onComplete();
            }
            return;
        }

        const turn = this.turns[this.currentIndex];
        this.onTurnChange(this.currentIndex, turn);

        const utterance = new this.UtteranceCtor(turn.text);
        utterance.rate = this.speed;
        const selectedVoice = turn.speaker === 'B' ? this.voiceB : this.voiceA;
        if (selectedVoice) {
            utterance.voice = selectedVoice;
        }
        utterance.pitch = turn.speaker === 'B' ? 1.05 : 0.98;

        utterance.onend = () => {
            if (this.state !== 'playing') return;
            this.currentIndex += 1;
            this._speakCurrentTurn();
        };

        utterance.onerror = (err) => {
            this._stopKeepAlive();
            this._setState('idle');
            this.onError(err);
        };

        this.synth.speak(utterance);
    }

    pause() {
        if (this.state !== 'playing' || !this.synth) return;
        this.synth.pause();
        this._setState('paused');
    }

    resume() {
        if (this.state !== 'paused' || !this.synth) return;
        this.synth.resume();
        this._setState('playing');
    }

    stop() {
        this._stopKeepAlive();
        if (this.synth && typeof this.synth.cancel === 'function') {
            this.synth.cancel();
        }
        this.currentIndex = 0;
        if (this.state !== 'idle') {
            this._setState('idle');
        }
    }
}
