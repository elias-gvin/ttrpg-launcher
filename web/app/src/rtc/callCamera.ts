import { BACKGROUND_OFF, processCamera, type CameraBackground } from './cameraBackground';
import { openTrack } from './media';
import type { Room } from './room';

type Feed = { source: MediaStreamTrack; effect?: Awaited<ReturnType<typeof processCamera>> };
type Change = {
  background?: CameraBackground;
  device?: { id?: string; start: boolean };
  blocked: () => boolean;
};

function release(feed?: Feed) {
  feed?.effect?.close();
  feed?.source.stop();
}

/** One owner for the device and the optional derived track. Only the derived
 * track is published when an effect is active. The SDK stops replaced tracks. */
export class CallCamera {
  private state: 'ready' | 'suspended' | 'closed';
  private active?: Feed;
  private enabled: boolean;
  private pending?: { controller: AbortController; starting: boolean };
  private publishing?: { done: Promise<void>; feed: Feed };
  private selected = BACKGROUND_OFF;
  joined: Promise<void> = Promise.resolve();

  constructor(
    private room: Room, private stream: MediaStream, initial: boolean, saveData: boolean,
    private changed: () => void, private failed: (message: string) => void,
  ) {
    this.state = saveData ? 'suspended' : 'ready';
    this.enabled = initial;
    const source = stream.getVideoTracks()[0];
    if (source) this.active = { source };
  }

  get raw() { return this.active?.source; }
  get background() { return this.selected; }

  setEnabled(requested: boolean) {
    const on = requested && this.state === 'ready';
    this.enabled = on;
    this.active?.effect?.setEnabled(on);
    if (this.active) this.active.source.enabled = on;
    return on;
  }

  cancelPending() { this.pending?.controller.abort(); }
  cancelStart() { if (this.pending?.starting) this.cancelPending(); }

  private stop() {
    this.cancelPending();
    release(this.publishing?.feed);
    release(this.active);
    this.active = undefined;
    this.enabled = false;
  }

  async suspend() {
    if (this.state === 'closed') return;
    this.state = 'suspended';
    this.stop();
    // A permission prompt can stay open. Only an SDK publication must finish
    // before the room removes all senders.
    await this.publishing?.done.catch(() => undefined);
  }

  resume() { if (this.state === 'suspended') this.state = 'ready'; }
  close() {
    this.state = 'closed';
    this.stop();
  }

  async replace(change: Change): Promise<boolean> {
    if (this.state !== 'ready') return false;
    this.cancelPending();
    const run = { controller: new AbortController(), starting: !!change.device?.start };
    this.pending = run;
    const { signal } = run.controller;
    const cancelled = () => signal.aborted || this.state !== 'ready' || change.blocked();
    let feed: Feed | undefined;
    try {
      // Only a swap already in the SDK is irreversible. A superseded
      // permission prompt or effect startup must not block a new request.
      await this.joined;
      await this.publishing?.done.catch(() => undefined);
      if (cancelled()) return false;
      const choice = change.background ?? this.selected;
      if (!change.device && !this.active) {
        this.selected = choice;
        this.changed();
        return true;
      }
      const source = change.device ? await openTrack('video', change.device.id) : this.active!.source.clone();
      feed = { source };
      if (cancelled()) return false;
      if (choice.mode !== 'off') {
        source.enabled = true;
        feed.effect = await processCamera(source, choice, signal, message => {
          if (this.active === feed) this.failed(message);
        });
      }
      if (cancelled()) return false;
      return await this.publish(feed, choice) && !cancelled();
    } catch (error) {
      if (cancelled()) return false;
      throw error;
    } finally {
      if (this.active !== feed) release(feed);
      if (this.pending === run) this.pending = undefined;
    }
  }

  private async publish(feed: Feed, choice: CameraBackground) {
    const output = feed.effect?.track ?? feed.source;
    feed.effect?.setEnabled(false);
    output.enabled = false;
    const done = this.room.replaceTrack(this.stream.getVideoTracks()[0], output);
    this.publishing = { done, feed };
    try { await done; }
    finally { this.publishing = undefined; }
    if (this.state !== 'ready') return false;

    // Once the SDK has committed, follow its track even if a newer request
    // arrived. Apply the current mute state, never the state at swap start.
    release(this.active);
    this.active = feed;
    this.selected = choice;
    this.setEnabled(this.enabled);
    this.changed();
    if (output.readyState === 'live') return true;
    this.failed('The camera stopped before it could switch. Check the camera device.');
    return false;
  }
}
