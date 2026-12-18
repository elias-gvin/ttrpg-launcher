// Microphone sensitivity ("noise gate"), run by the browser's audio thread.
//
// Why here and not on a timer in the page: timers slow down to once a second in a tab
// that is not in front, and the GM is often in another tab while talking.
// Sound below the threshold is not passed on; once it opens it stays open for a moment,
// so the quiet ends of words are not cut off.

class Gate extends AudioWorkletProcessor {
  constructor() {
    super();
    this.threshold = 0;
    this.gain = 0;
    this.hold = 0;
    this.port.onmessage = (e) => {
      if (typeof e.data?.threshold === 'number') this.threshold = e.data.threshold;
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0) return true;
    let peak = 0;
    for (const channel of input) for (let i = 0; i < channel.length; i++) {
      const v = channel[i] < 0 ? -channel[i] : channel[i];
      if (v > peak) peak = v;
    }
    const frames = input[0].length;
    if (peak >= this.threshold) this.hold = sampleRate * 0.4;
    else this.hold = Math.max(0, this.hold - frames);
    const target = this.hold > 0 ? 1 : 0;
    // Open fast (about 5 ms), close gently (about 60 ms): no clicks.
    const d = 1 / (sampleRate * (target > this.gain ? 0.005 : 0.06));
    for (let i = 0; i < frames; i++) {
      this.gain += Math.max(-d, Math.min(d, target - this.gain));
      for (let c = 0; c < output.length; c++) output[c][i] = (input[c] ?? input[0])[i] * this.gain;
    }
    return true;
  }
}

registerProcessor('table-gate', Gate);
