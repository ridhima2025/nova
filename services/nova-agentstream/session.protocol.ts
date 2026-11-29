import assert from 'node:assert/strict';
import { attachSession } from './session.ts';

type Packet = { event: string; mark?: { name: string }; media?: { payload: string } };
function setup(transcripts: (string | Error)[], purpose: 'owner' | 'contact' = 'owner') {
  const packets: Packet[] = [];
  const logged: string[] = [];
  const spoken: string[] = [];
  const recognized: Uint8Array[] = [];
  let optedIn = true;
  const socket = {
    readyState: WebSocket.OPEN,
    onmessage: null as WebSocket['onmessage'],
    onclose: null as WebSocket['onclose'],
    onerror: null as WebSocket['onerror'],
    send(data: string) { packets.push(JSON.parse(data)); },
    close() { this.readyState = WebSocket.CLOSED; },
  };
  attachSession(socket, {
    account: 'demo-account',
    contactAllowed: () => Promise.resolve(optedIn),
    authorize: providerId => Promise.resolve(providerId === 'provider-1' ? purpose : null),
    speech(text) {
      spoken.push(text);
      return Promise.resolve(new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(2517));
          controller.enqueue(new Uint8Array(1001));
          controller.close();
        },
      }));
    },
    recognize(wav) {
      recognized.push(wav);
      const transcript = transcripts.shift();
      return transcript instanceof Error ? Promise.reject(transcript) : Promise.resolve(transcript ?? '');
    },
    outcome(value) { logged.push(value); return Promise.resolve(); },
  }, { deadlineMs: 1000, turnMs: 40, silenceMs: 15 });
  const receive = (event: object) => socket.onmessage!.call(socket as unknown as WebSocket, new MessageEvent('message', {
    data: JSON.stringify({ stream_sid: 'stream-1', ...event }),
  }));
  const start = (account = 'demo-account') => receive({ event: 'start', start: {
    account_sid: account, call_sid: 'provider-1', stream_sid: 'stream-1',
    media_format: { encoding: 'audio/x-raw', sample_rate: '8000', bit_rate: '16' },
  } });
  const acknowledge = () => receive({ event: 'mark', mark: packets.at(-1)?.mark });
  async function voice() {
    // Little-endian sample value 2048, repeated for two 200 ms frames.
    const payload = btoa('\x00\x08'.repeat(1600));
    for (let i = 0; i < 2; i++) await receive({ event: 'media', media: { payload } });
  }
  return { socket, packets, logged, spoken, recognized, receive, start, acknowledge, voice, withdraw: () => { optedIn = false; } };
}

async function until(check: () => boolean) {
  for (let i = 0; i < 40; i++) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail('Expected callback did not arrive');
}

Deno.test('AgentStream re-frames PCM, waits for the matching playback mark, and handles two-way safety confirmation', async () => {
  const call = setup(['I arrived safely', 'I arrived safely']);
  try {
    await call.start();
    assert.deepEqual(call.packets.map(packet => packet.event), ['media', 'media', 'mark']);
    for (const packet of call.packets.filter(message => message.media)) {
      assert.equal(atob(packet.media!.payload).length, 3200);
    }
    await call.receive({ event: 'mark', mark: { name: 'wrong' } });
    await call.voice();
    assert.equal(call.recognized.length, 0);
    await call.acknowledge();
    await call.voice();
    await until(() => call.packets.filter(packet => packet.event === 'mark').length === 2);
    assert.match(call.spoken[1], /repeat/);
    assert.equal(new TextDecoder().decode(call.recognized[0].subarray(0, 4)), 'RIFF');
    assert.equal(new DataView(call.recognized[0].buffer).getUint32(24, true), 8000);
    await call.acknowledge();
    await call.voice();
    await until(() => call.packets.filter(packet => packet.event === 'mark').length === 3);
    assert.deepEqual(call.logged, ['reported_safe']);
    await call.acknowledge();
    assert.equal(call.socket.readyState, WebSocket.CLOSED);
  } finally { await call.receive({ event: 'stop' }); }
});

Deno.test('silent turns never invoke Finch and end as unresolved', async () => {
  const call = setup([]);
  try {
    await call.start();
    for (let i = 0; i < 3; i++) {
      await call.acknowledge();
      await call.receive({ event: 'media', media: { payload: btoa('\x00'.repeat(3200)) } });
      await until(() => call.packets.filter(packet => packet.event === 'mark').length === i + 2);
    }
    assert.equal(call.recognized.length, 0);
    assert.deepEqual(call.logged, ['unresolved']);
  } finally { await call.receive({ event: 'stop' }); }
});

Deno.test('contact notice is logged after playback and the contact can ask follow-up questions', async () => {
  const call = setup(['repeat', 'Where is their location?'], 'contact');
  try {
    await call.start();
    assert.deepEqual(call.logged, []);
    await call.acknowledge();
    assert.deepEqual(call.logged, ['notice_played']);
    await call.voice();
    await until(() => call.packets.filter(packet => packet.event === 'mark').length === 2);
    assert.match(call.spoken[1], /private details/);
    await call.acknowledge();
    await call.voice();
    await until(() => call.packets.filter(packet => packet.event === 'mark').length === 3);
    assert.match(call.spoken[2], /NOVA has not verified their safety/);
    await call.acknowledge();
    assert.equal(call.socket.readyState, WebSocket.CLOSED);
    assert.equal(call.recognized.length, 2);
    assert.deepEqual(call.logged, ['notice_played']);
  } finally { await call.receive({ event: 'stop' }); }
});

Deno.test('an unexpected account closes before speech generation', async () => {
  const call = setup([]);
  await call.start('different-account');
  assert.deepEqual(call.spoken, []);
  assert.equal(call.socket.readyState, WebSocket.CLOSED);
});

for (const [label, transcript, expected] of [
  ['Hindi safety confirmation', ['मैं सुरक्षित पहुँच गई हूँ', 'मैं सुरक्षित पहुँच गई हूँ'], 'reported_safe'],
  ['Hinglish help request', ['mujhe help chahiye, main safe nahin hoon'], 'help'],
  ['ambiguous quote', ['she said I arrived safely', 'maybe', 'I arrived safely'], 'unresolved'],
  ['Finch failure', [new Error('provider unavailable')], 'unresolved'],
] as const) {
  Deno.test(label, async () => {
    const call = setup([...transcript]);
    try {
      await call.start();
      for (let turn = 0; turn < transcript.length; turn++) {
        await call.acknowledge();
        await call.voice();
        await until(() => call.packets.filter(packet => packet.event === 'mark').length >= turn + 2 ||
          call.socket.readyState === WebSocket.CLOSED);
      }
      assert.deepEqual(call.logged, [expected]);
      if (label.startsWith('Hindi') || label.startsWith('Hinglish')) assert.match(call.spoken[1], /\p{Script=Devanagari}/u);
    } finally { await call.receive({ event: 'stop' }); }
  });
}

Deno.test('withdrawn contact consent ends the call before another speech recognition request', async () => {
  const call = setup(['repeat'], 'contact');
  try {
    await call.start();
    await call.acknowledge();
    call.withdraw();
    await call.voice();
    await until(() => call.socket.readyState === WebSocket.CLOSED);
    assert.equal(call.recognized.length, 0);
    assert.equal(call.spoken.length, 1);
  } finally { await call.receive({ event: 'stop' }); }
});
