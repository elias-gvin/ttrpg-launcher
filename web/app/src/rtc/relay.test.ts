import { expect, it } from 'vitest';
import { CameraRelay, endpoints, relayConfig } from './relay';

it('rejects credentials, insecure transport and non-path placeholders', () => {
  const good = 'https://media.example/whip/{stream}';
  expect(endpoints({whip:good,whep:good})).toBeDefined();
  for (const whip of ['http://example.org/{stream}',good+'?token=bad','https://{stream}.example/',
    'https://user:pass@example.org/{stream}',good+'/{stream}'])
    expect(endpoints({whip,whep:good})).toBeUndefined();
});

it('does not open a client on a default deployment',async () => {
  const r = new CameraRelay(() => { throw Error('unexpected network request'); });
  expect(relayConfig).toBeUndefined();
  await r.connect('a'.repeat(32),'');
  expect(r.pc).toBeUndefined();
});
