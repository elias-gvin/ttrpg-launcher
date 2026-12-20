import { it, expect, vi } from 'vitest';
import { prepareAccess } from '../state/access';
import { newGame, newPlayer } from '../state/game';
import { SeatSwitch } from './seatSwitch';

it('requires the same seat and a fresh challenge on the requesting channel before releasing', async () => {
  const game = await prepareAccess({...newGame('Test'),players:[newPlayer('A'),newPlayer('B')]});
  const devices = game.access!.rules.map(proof => new SeatSwitch({proof, secret:game.access!.secrets[proof.id]}));
  const [phone, stranger] = devices;
  const release = vi.fn();
  const send = vi.fn<(d:object, id:string) => boolean>(() => true);
  const request = async (device: SeatSwitch) => {
    await phone.receive({move:'request'}, 'pc', send, release);
    return device.confirm(send.mock.calls.at(-1)![0]);
  };
  const submit = (data:unknown,id = 'pc') => phone.receive(data,id,send,release);
  await submit(await request(stranger));
  const replay = await request(phone);
  await request(phone);
  await submit(replay);
  const proof = await request(phone);
  await submit(proof, 'other');
  expect(release).not.toHaveBeenCalled();
  await submit(proof);
  await submit(proof);
  expect(release).toHaveBeenCalledOnce();
});
