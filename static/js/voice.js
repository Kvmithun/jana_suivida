/**
 * Jan Suvidha Portal — Voice Assistant (Stable Production Version)
 * Text-to-Speech: Native Web Speech + Google TTS fallback
 * Speech-to-Text: Web Speech Recognition with multilingual fallback chain
 * Languages: English, Hindi, Kannada, Telugu, Tamil
 */

let speechSynth = window.speechSynthesis;
let currentUtterance = null;
let isVoiceEnabled = true;
let audioPlayer = null;

const langVoiceMap = {
    en: { code: 'en-IN', gttsCode: 'en', name: 'English' },
    hi: { code: 'hi-IN', gttsCode: 'hi', name: 'Hindi' },
    kn: { code: 'kn-IN', gttsCode: 'kn', name: 'Kannada' },
    te: { code: 'te-IN', gttsCode: 'te', name: 'Telugu' },
    ta: { code: 'ta-IN', gttsCode: 'ta', name: 'Tamil' }
};

let nativeVoiceSupport = {};

// ═══════════════════════════════════════════════════════
// TEXT TO SPEECH
// ═══════════════════════════════════════════════════════

function hasNativeVoice(langCode) {
    if (!speechSynth) return false;
    const voices = speechSynth.getVoices();
    const config = langVoiceMap[langCode];
    return voices.some(v =>
        v.lang === config.code ||
        v.lang.startsWith(config.code.split('-')[0])
    );
}

function cleanTextForSpeech(text) {
    return text.replace(/[^\p{L}\p{N}\s.,!?₹]/gu, '').trim();
}

function splitTextForTTS(text, maxLen = 180) {
    if (text.length <= maxLen) return [text];
    const chunks = [];
    while (text.length > maxLen) {
        chunks.push(text.substring(0, maxLen));
        text = text.substring(maxLen);
    }
    chunks.push(text);
    return chunks;
}

function playGoogleTTS(text, langCode) {
    return new Promise((resolve) => {
        const config = langVoiceMap[langCode] || langVoiceMap.en;
        const chunks = splitTextForTTS(text);
        let index = 0;

        function playNext() {
            if (index >= chunks.length) {
                setSpeakingState(false);
                resolve();
                return;
            }

            const encoded = encodeURIComponent(chunks[index]);
            const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encoded}&tl=${config.gttsCode}&client=tw-ob`;

            if (audioPlayer) audioPlayer.pause();

            audioPlayer = new Audio(url);
            audioPlayer.onended = () => {
                index++;
                playNext();
            };
            audioPlayer.onerror = () => {
                index++;
                playNext();
            };

            setSpeakingState(true);
            audioPlayer.play().catch(() => resolve());
        }

        playNext();
    });
}

function tryNativeSpeech(text, langCode) {
    if (!speechSynth) return;
    speechSynth.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    const config = langVoiceMap[langCode] || langVoiceMap.en;
    utterance.lang = config.code;
    utterance.rate = 0.9;

    const voices = speechSynth.getVoices();
    const voice = voices.find(v =>
        v.lang === config.code ||
        v.lang.startsWith(config.code.split('-')[0])
    );
    if (voice) utterance.voice = voice;

    utterance.onstart = () => setSpeakingState(true);
    utterance.onend = () => setSpeakingState(false);
    utterance.onerror = () => setSpeakingState(false);

    speechSynth.speak(utterance);
}

function speakText(text, lang = 'en') {
    if (!isVoiceEnabled) return;
    stopSpeech();

    const clean = cleanTextForSpeech(text);
    if (!clean) return;

    if (hasNativeVoice(lang)) {
        tryNativeSpeech(clean, lang);
    } else {
        playGoogleTTS(clean, lang).catch(() =>
            tryNativeSpeech(clean, lang)
        );
    }
}

function stopSpeech() {
    if (speechSynth) speechSynth.cancel();
    if (audioPlayer) {
        audioPlayer.pause();
        audioPlayer = null;
    }
    setSpeakingState(false);
}

function setSpeakingState(state) {
    document.querySelectorAll('.voice-btn')
        .forEach(btn => btn.classList.toggle('speaking', state));
}

// ═══════════════════════════════════════════════════════
// SPEECH TO TEXT (ROBUST FALLBACK VERSION)
// ═══════════════════════════════════════════════════════

let recognition = null;
let recognitionTimeout = null;

const recognitionFallback = {
    en: ['en-IN', 'en-US'],
    hi: ['hi-IN', 'en-IN'],
    kn: ['kn-IN', 'hi-IN', 'en-IN'],
    te: ['te-IN', 'hi-IN', 'en-IN'],
    ta: ['ta-IN', 'hi-IN', 'en-IN']
};

function startVoiceInput(lang = 'en', onResult) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
        console.warn('Speech recognition not supported.');
        return false;
    }

    const fallbackChain = recognitionFallback[lang] || ['en-IN'];
    let attemptIndex = 0;

    function attempt() {
        if (attemptIndex >= fallbackChain.length) {
            console.warn('All recognition attempts failed.');
            return;
        }

        const attemptLang = fallbackChain[attemptIndex++];
        console.log(`Trying recognition: ${attemptLang}`);

        recognition = new SpeechRecognition();
        recognition.lang = attemptLang;
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;
        recognition.continuous = false;

        let received = false;

        recognition.onstart = () => {
            document.querySelectorAll('.mic-btn, .btn-mic')
                .forEach(btn => btn.classList.add('recording'));
        };

        recognition.onresult = (event) => {
            received = true;
            clearTimeout(recognitionTimeout);

            const transcript = event.results[0][0].transcript;
            const confidence = event.results[0][0].confidence;

            console.log(`SUCCESS (${attemptLang}): ${transcript}`);

            if (onResult) onResult(transcript, confidence);
        };

        recognition.onerror = () => {
            recognition.stop();
            attempt();
        };

        recognition.onend = () => {
            document.querySelectorAll('.mic-btn, .btn-mic')
                .forEach(btn => btn.classList.remove('recording', 'listening'));

            if (!received) attempt();
        };

        recognition.start();

        recognitionTimeout = setTimeout(() => {
            if (!received) recognition.stop();
        }, 6000);
    }

    attempt();
    return true;
}

function stopVoiceInput() {
    if (recognition) {
        recognition.stop();
        recognition = null;
    }
    if (recognitionTimeout) {
        clearTimeout(recognitionTimeout);
        recognitionTimeout = null;
    }
}

// ═══════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════

if (speechSynth) {
    speechSynth.getVoices();
    speechSynth.onvoiceschanged = () => {
        const voices = speechSynth.getVoices();
        console.log(`Loaded ${voices.length} voices`);
    };
}

console.log('Jan Suvidha Voice Assistant Ready — Multilingual Mode Active');