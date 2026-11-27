const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function load(file, imports = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', output)(name => {
    assert.ok(name in imports, 'Unexpected import: ' + name);
    return imports[name];
  }, exports);
  return exports;
}

const model = load('src/nova/model.ts');
const { localReply, prompts } = load('src/nova/assistant.ts');

test('phone, calendar date and journey timing validation', () => {
  assert.equal(model.phoneNumber('+91 (98765) 43210'), '+919876543210');
  assert.equal(model.validPhone('tel:123456789'), false);
  assert.equal(model.validPhone('000'), false);
  assert.equal(model.validDate('2028-02-29'), true);
  assert.equal(model.validDate('2027-02-29'), false);
  assert.equal(model.validJourneyTiming(30, 15), true);
  assert.equal(model.validJourneyTiming(0, 15), false);
  assert.equal(model.validJourneyTiming(30, 2.5), false);
});

const active = () => ({
  id: 'journey', origin: 'Home', destination: 'Station', startedAt: 0,
  eta: 20 * 60_000, interval: 5, contactIds: [], checkIns: [], status: 'active', note: '',
});

test('journey check-ins, overdue transition, extension and completion', () => {
  const journey = active();
  assert.equal(model.nextCheckIn(journey), 5 * 60_000);
  const checked = model.recordCheckIn(journey, 6 * 60_000);
  assert.deepEqual(journey.checkIns, []);
  assert.equal(model.nextCheckIn(checked), 11 * 60_000);
  assert.equal(model.journeyStatus(checked, journey.eta), 'overdue');
  const extended = model.extendJourney(checked, 25 * 60_000);
  assert.equal(extended.eta, 40 * 60_000);
  const ended = model.endJourney(extended, 'completed', 30 * 60_000);
  assert.equal(ended.endedAt, 30 * 60_000);
  assert.equal(model.journeyStatus(ended, Infinity), 'completed');
  assert.equal(model.recordCheckIn(ended, 41 * 60_000), ended);
  assert.equal(model.endJourney(checked, 'cancelled', 14 * 60_000).status, 'cancelled');
});

test('SOS draft includes details only when supplied', () => {
  assert.doesNotMatch(model.emergencyMessage(), /Station|Location|maps/);
  const draft = model.emergencyMessage({ latitude: 1, longitude: 2 }, active());
  assert.match(draft, /Home → Station/);
  assert.match(draft, /https:\/\/www\.google\.com\/maps\/search/);
  assert.equal(new URL(model.mapSearch('police & hospitals')).searchParams.get('query'), 'police & hospitals');
});

test('assistant quick actions provide local navigation destinations', () => {
  assert.deepEqual(prompts.map(prompt => localReply(prompt).action), ['sos', 'journey', 'sos', 'contacts', 'trips', 'checklist']);
  assert.equal(localReply('pharmacies nearby').action, 'places');
  assert.equal(localReply('hello').action, undefined);
});

test('writes survive a fresh native adapter and interrupted replacement', async () => {
  const files = new Map();
  let interrupt = false;
  class Directory {
    constructor(parent, name) { this.uri = parent.uri + '/' + name; }
    get exists() { return [...files.keys()].some(key => key.startsWith(this.uri + '/')); }
    create() {}
    delete() { for (const key of files.keys()) if (key.startsWith(this.uri + '/')) files.delete(key); }
  }
  class File {
    constructor(parent, name) { this.uri = name ? parent.uri + '/' + name : parent; }
    get exists() { return files.has(this.uri); }
    async text() { return files.get(this.uri); }
    create() { files.set(this.uri, ''); }
    async write(value) { await Promise.resolve(); files.set(this.uri, value); }
    delete() { files.delete(this.uri); }
    async move(target) {
      await Promise.resolve();
      if (interrupt && target.uri.endsWith('/state.json')) throw new Error('write interrupted');
      files.set(target.uri, files.get(this.uri));
      files.delete(this.uri);
      this.uri = target.uri;
    }
    async copy(target) { await Promise.resolve(); files.set(target.uri, files.get(this.uri)); }
  }
  const imports = { 'expo-file-system': { Directory, File, Paths: { document: { uri: 'file:///app' } } } };
  const storage = () => load('src/nova/storage.ts', imports);
  const original = model.emptyData();
  original.contacts.push({ id: 'contact', name: 'Local Test', phone: '9876543210', primary: true });
  original.journeys.push(active());
  await storage().writeData(JSON.stringify(original));
  assert.deepEqual(JSON.parse(await storage().readData()), original);
  interrupt = true;
  await assert.rejects(storage().writeData(JSON.stringify(model.emptyData())), /interrupted/);
  assert.deepEqual(JSON.parse(await storage().readData()), original);
  files.set('file:///cache/photo.jpg', 'capture');
  await storage().saveMedia('file:///cache/photo.jpg', 'sample.jpg');
  assert.equal(await storage().mediaUri('sample.jpg'), 'file:///app/nova-private/sample.jpg');
  await storage().removeMedia('sample.jpg');
  await assert.rejects(storage().mediaUri('sample.jpg'), /unavailable/);
  await storage().clearStorage();
  assert.equal(await storage().readData(), null);
});

test('web metadata persists across adapter instances', async () => {
  const values = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
  } });
  try {
    const state = JSON.stringify({ ...model.emptyData(), journeys: [active()] });
    await load('src/nova/storage.web.ts').writeData(state);
    assert.equal(await load('src/nova/storage.web.ts').readData(), state);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});

test('browser location permission denial is actionable and does not disclose a location', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    geolocation: { getCurrentPosition: (_success, failure) => failure({ code: 1 }) },
  } });
  try {
    const device = load('src/nova/device.web.ts');
    await assert.rejects(device.currentLocation(), /permission was denied/);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else delete globalThis.navigator;
  }
});

function* elements(node) {
  if (Array.isArray(node)) {
    for (const item of node) yield* elements(item);
  } else if (node && typeof node === 'object' && node.props) {
    yield node;
    yield* elements(node.props.children);
  }
}

test('native recorder handles denial, camera readiness, and photo and video drafts', async () => {
  let permission = { granted: false };
  let requested = 0;
  let state = [];
  let values = [];
  const drafts = [];
  const camera = {
    takePictureAsync: async () => ({ uri: 'file:///cache/snapshot.jpg' }),
    recordAsync: async () => ({ uri: 'file:///cache/video.mov' }),
  };
  const { Recorder } = load('src/features/recorder.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': { AppState: {} },
    react: {
      useEffect: () => {},
      useRef: () => ({ current: camera }),
      useState: initial => {
        const index = state.length;
        const value = values[index] ?? initial;
        state.push(value);
        return [value, next => { state[index] = next; }];
      },
    },
    'expo-camera': {
      CameraView: 'CameraView',
      useCameraPermissions: () => [permission, async () => { requested++; return permission; }],
      useMicrophonePermissions: () => [{ granted: false }, async () => ({ granted: false })],
    },
    'expo-router': { useIsFocused: () => true },
    '@/nova/reminders': { useClock: () => Date.now() },
    '@/nova/ui': { Button: 'Button', Card: 'Card', Copy: 'Copy', Notice: 'Notice', Row: 'Row' },
  });
  const render = input => {
    values = input;
    state = [];
    return [...elements(Recorder({ onCapture: draft => drafts.push(draft), openLibrary: () => {} }))];
  };
  function button(tree, label) {
    const node = tree.find(node => node.type === 'Button' && node.props.label === label);
    assert.ok(node, label);
    return node.props;
  }
  const denied = render([]);
  assert.equal(denied.some(node => node.type === 'CameraView'), false);
  await button(denied, 'Allow camera').onPress();
  assert.equal(requested, 1);
  assert.match(state[5], /permission denied/);
  permission = { granted: true };
  assert.equal(button(render([]), 'Take photo').disabled, true);
  const photo = render(['photo', 'back', true]);
  assert.equal(photo.find(node => node.type === 'CameraView').props.mode, 'picture');
  await button(photo, 'Take photo').onPress();
  const video = render(['video', 'front', true]);
  assert.equal(video.find(node => node.type === 'CameraView').props.facing, 'front');
  assert.equal(video.find(node => node.type === 'CameraView').props.mute, true);
  await button(video, 'Record video').onPress();
  assert.deepEqual(drafts.map(({ kind, extension }) => [kind, extension]), [['photo', 'jpg'], ['video', 'mov']]);
});

test('legacy Local and Global links point to the dashboard mode', () => {
  for (const mode of ['local', 'global']) {
    const Route = load('src/app/' + mode + '.tsx', {
      'react/jsx-runtime': require('react/jsx-runtime'),
      'expo-router': { Redirect: 'Redirect' },
    }).default;
    assert.deepEqual(Route().props.href, { pathname: '/modes', params: { mode } });
  }
});

test('journey form rejects invalid timing and starts a valid journey with selected contacts', async () => {
  let data = model.emptyData();
  data.contacts = [{ id: 'primary', name: 'Test contact', phone: '+919876543210', primary: true }];
  let state;
  let input;
  let destination;
  const { JourneyForm } = load('src/features/journeys.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: { useState: initial => {
      const index = state.length;
      const value = input[index] ?? initial;
      state.push(value);
      return [value, next => { state[index] = next; }];
    } },
    'expo-router': { router: { replace: target => { destination = target; } } },
    'react-native': { StyleSheet: { create: value => value } },
    '@/nova/design': {},
    '@/nova/device': {},
    '@/nova/model': model,
    '@/nova/reminders': {},
    '@/nova/store': { useNova: () => ({ data, update: async edit => { data = edit(data); return true; } }) },
    '@/nova/ui': Object.fromEntries(['Button', 'Card', 'Copy', 'Field', 'Heading', 'Notice', 'Row'].map(name => [name, name]).concat([['color', {}]])),
  });
  function submit(minutes) {
    state = [];
    input = ['Home', 'Station', 'Meeting', minutes, '10'];
    const tree = [...elements(JourneyForm({}))];
    return tree.find(node => node.type === 'Button' && node.props.label === 'Start journey').props.onPress();
  }
  await submit('0');
  assert.equal(data.journeys.length, 0);
  assert.match(state[7], /arrival/);
  await submit('30');
  assert.equal(data.journeys.length, 1);
  const journey = data.journeys[0];
  assert.equal(journey.destination, 'Station');
  assert.equal(journey.eta - journey.startedAt, 30 * 60_000);
  assert.deepEqual(journey.contactIds, ['primary']);
  assert.deepEqual(destination, { pathname: '/journey', params: { id: journey.id } });
});

test('compact and wide dashboard shortcuts reach existing Local and Global routes', () => {
  let navigation;
  const router = {
    push: href => { navigation = ['push', href]; },
    setParams: params => { navigation = ['params', params]; },
  };
  const { HomeDashboard } = load('src/features/dashboard.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: { useState: () => ['  Central station  ', () => {}] },
    'react-native': {
      Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', TextInput: 'TextInput',
      View: 'View', StyleSheet: { create: styles => styles },
    },
    'expo-router': { router },
    '@/nova/design': Object.fromEntries(
      ['Grid', 'Icon', 'IconBox', 'ListAction', 'Sheet', 'Tile'].map(name => [name, name]).concat([['typeStyle', {}]]),
    ),
    '@/nova/model': model,
    '@/nova/reminders': {},
    '@/nova/store': { useNova: () => ({ data: model.emptyData() }) },
    '@/nova/ui': { color: {}, Copy: 'Copy' },
  });
  const expected = [
    {
      'Start journey': ['push', '/journey-edit'],
      'Trusted contacts': ['push', '/contacts'],
      'Safety check-ins': ['params', { tab: 'journeys' }],
      'Nearby safe places': ['push', '/places'],
      'Quick Capture': ['push', '/capture'],
      'Voice Assistant': ['params', { tab: 'assistant' }],
    },
    {
      'Plan a trip': ['push', '/trips'],
      'Destination insights': ['push', '/destination'],
      'Travel checklist': ['push', '/checklist'],
      'Saved accommodation': ['push', { pathname: '/travel-info', params: { kind: 'Hotel' } }],
      'Emergency resources': ['push', { pathname: '/destination', params: { category: 'emergency' } }],
      'Travel documents': ['push', { pathname: '/travel-info', params: { kind: 'Document reference' } }],
      'Quick Capture': ['push', '/capture'],
      'Find accommodation': ['push', { pathname: '/destination', params: { category: 'accommodation' } }],
    },
  ];
  for (const wide of [false, true]) {
    for (const isGlobal of [false, true]) {
      const tree = [...elements(HomeDashboard({ wide, isGlobal }))];
      assert.equal(tree.some(node => node.type === 'View' && node.props.style?.flexDirection === 'row' &&
        node.props.style.alignItems === 'flex-start'), wide);
      const tiles = tree.filter(node => node.type === 'Tile');
      const targets = expected[Number(isGlobal)];
      assert.deepEqual(tiles.map(node => node.props.title), Object.keys(targets));
      for (const tile of tiles) {
        tile.props.onPress();
        assert.deepEqual(navigation, targets[tile.props.title]);
      }
      if (!isGlobal) {
        tree.find(node => node.type === 'TextInput').props.onSubmitEditing();
        assert.deepEqual(navigation, ['push', { pathname: '/journey-edit', params: { destination: 'Central station' } }]);
      }
    }
  }
});

test('two-column shortcut grid keeps a balanced final row', () => {
  const { Grid } = load('src/nova/design.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-symbols': {},
    'react-native': {
      View: 'View', StyleSheet: { create: styles => styles },
    },
    'react-native-safe-area-context': {},
    './ui': { color: {} },
  });
  const grid = Grid({ children: ['One', 'Two', 'Three'] });
  assert.equal(grid.props.children.length, 2);
  for (const row of grid.props.children) {
    assert.equal(row.props.style.flexDirection, 'row');
    assert.equal(row.props.children.length, 2);
    assert.ok(row.props.children.every(cell => cell.props.style.flex === 1 && cell.props.style.minWidth === 0));
  }
});

test('dashboard navigation remains available at phone, tablet and desktop widths', () => {
  let width;
  let params;
  let last;
  const { default: Modes } = load('src/app/modes.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: { useState: initial => [initial, () => {}] },
    'expo-router': { router: { setParams: value => { last = value; } }, useLocalSearchParams: () => params },
    'expo-status-bar': {},
    'react-native': { View: 'View', ScrollView: 'ScrollView', Pressable: 'Pressable', Text: 'Text',
      StyleSheet: { create: styles => styles }, useWindowDimensions: () => ({ width }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ left: 0, right: 0, top: 44, bottom: 24 }) },
    '@/features/assistant': { Assistant: 'Assistant' },
    '@/features/circle': { Circle: 'Circle' },
    '@/features/dashboard': { HomeDashboard: 'Dashboard' },
    '@/features/journeys': { JourneyList: 'Journeys' },
    '@/features/profile-summary': { ProfileSummary: 'Profile' },
    '@/nova/design': { Icon: 'Icon', IconButton: 'IconButton', typeStyle: {} },
    '@/nova/store': { useNova: () => ({ ready: true, data: { profile: { name: 'Adarsh' } }, error: '' }) },
    '@/nova/ui': { color: {} },
  });
  const tabs = ['Home', 'Journeys', 'Circle', 'Assistant', 'Profile'];
  for (width of [320, 390, 768, 1280]) {
    const compact = width < 360;
    for (const active of tabs) {
      params = { tab: active.toLowerCase(), mode: 'global' };
      const tree = [...elements(Modes())];
      const controls = tree.filter(item => item.type === 'Pressable' && item.props.accessibilityRole === 'tab');
      assert.deepEqual(controls.map(item => item.props.accessibilityLabel), tabs);
      assert.equal(controls.filter(item => item.props.accessibilityState.selected).length, 1);
      assert.equal(controls.find(item => item.props.accessibilityState.selected).props.accessibilityLabel, active);
      for (const control of controls) {
        control.props.onPress();
        assert.deepEqual(last, { tab: control.props.accessibilityLabel.toLowerCase() });
      }
      assert.ok(tree.some(item => item.props.accessibilityLabel === 'Emergency SOS'));
      assert.equal(tree[0].props.style[1].paddingTop, 44);
      if (active === 'Home') {
        const dashboard = tree.find(item => item.type === 'Dashboard');
        assert.equal(dashboard.props.wide, width >= 760);
        assert.equal(dashboard.props.isGlobal, true);
        assert.equal(tree.find(item => item.type === 'ScrollView').props.contentContainerStyle[1].paddingHorizontal, compact ? 12 : 19);
        assert.ok(tree.some(item => item.props.children === 'Hi, Adarsh'));
      }
    }
  }
});

const cloudRecords = load('src/nova/cloud/records.ts', { '../model': model });

test('cloud projection carries syncable records but no media, local messages or location samples', () => {
  const data = model.emptyData();
  data.profile = { name: 'NOVA', phone: '+919876543210', country: 'India', photo: 'profile.jpg' };
  data.media.push({ id: 'capture', kind: 'audio', file: 'recording.m4a', createdAt: 1 });
  data.saved.push({ id: 'doc', title: 'Ticket', kind: 'Document reference', value: '', file: 'ticket.pdf' });
  data.messages.push({ id: 'message', role: 'you', text: 'private conversation' });
  data.posts.push({ id: 'post', author: 'NOVA', text: 'Hello', support: false, createdAt: 1,
    photo: 'post.jpg', liked: true, reported: true, comments: [{ id: 'comment', text: 'Reply' }] });
  data.journeys.push({ id: 'journey', origin: 'Home', destination: 'Station', startedAt: 1, eta: 2,
    interval: 10, status: 'active', note: '', contactIds: [], checkIns: [2], location: { latitude: 1, longitude: 2 } });
  const records = cloudRecords.project(data);
  assert.doesNotMatch(JSON.stringify(records), /\.jpg|\.pdf|\.m4a|private conversation|latitude/);
  assert.equal(Object.values(records.check_ins)[0].parentId, 'journey');
  assert.equal(Object.values(records.circle_comments)[0].text, 'Reply');
  assert.ok(records.circle_reactions.post && records.circle_reports.post);
  const restored = cloudRecords.restore(records, data);
  assert.equal(restored.profile.photo, 'profile.jpg');
  assert.equal(restored.saved[0].file, 'ticket.pdf');
  assert.equal(restored.posts[0].photo, 'post.jpg');
  assert.deepEqual(restored.journeys[0].checkIns, [2]);
  assert.deepEqual(restored.journeys[0].location, { latitude: 1, longitude: 2 });
});

test('cloud merge preserves independent changes and deletions and detects conflicting edits', () => {
  const baseline = cloudRecords.emptyRecords();
  baseline.trusted_contacts.one = { id: 'one', name: 'Before' };
  const local = structuredClone(baseline);
  const remote = structuredClone(baseline);
  delete local.trusted_contacts.one;
  remote.trips.trip = { destination: 'Station' };
  const combined = cloudRecords.merge(baseline, local, remote);
  assert.equal(combined.trips.trip.destination, 'Station');
  assert.equal(cloudRecords.diff(remote, combined).trusted_contacts.one, null);
  remote.trusted_contacts.one.name = 'Remote edit';
  assert.throws(() => cloudRecords.merge(baseline, local, remote), cloudRecords.SyncConflict);
  assert.equal(remote.trusted_contacts.one.name, 'Remote edit');
  assert.equal(local.trusted_contacts.one, undefined);
  const child = cloudRecords.emptyRecords();
  child.check_ins.orphan = { parentId: 'missing', at: 1 };
  assert.throws(() => cloudRecords.merge(cloudRecords.emptyRecords(), child, cloudRecords.emptyRecords()), cloudRecords.SyncConflict);
});

test('Supabase client requires a publishable key and uses the verified user token for revision writes', async () => {
  const { SupabaseClient, CloudError } = load('src/nova/cloud/client.ts');
  const calls = [];
  const id = '11111111-1111-1111-1111-111111111111';
  const transport = async (url, options) => {
    const path = new URL(url).pathname;
    calls.push({ path, headers: options.headers, body: JSON.parse(options.body) });
    if (path.endsWith('/verify')) return new Response(JSON.stringify({
      access_token: 'user-jwt', refresh_token: 'refresh-token', expires_in: 3600, user: { id },
    }));
    if (path.endsWith('/nova_apply')) return new Response(JSON.stringify({ code: '40001' }), { status: 409 });
    return new Response('{}');
  };
  assert.throws(() => new SupabaseClient('https://example.supabase.co', 'sb_secret_bad', transport), /publishable/);
  const client = new SupabaseClient('https://example.supabase.co', 'sb_publishable_fixture', transport);
  await assert.rejects(client.pull(), error => error instanceof CloudError && error.status === 401);
  await client.sendCode('+91 98765 43210');
  assert.equal(await client.verifyCode('+919876543210', '123456'), id);
  await assert.rejects(client.apply(3, {}), error => error instanceof CloudError && error.code === '40001');
  assert.deepEqual(calls.map(item => item.path), ['/auth/v1/otp', '/auth/v1/verify', '/rest/v1/rpc/nova_apply']);
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.equal(calls[2].headers.Authorization, 'Bearer user-jwt');
  assert.equal(calls[2].body.expected_revision, 3);
  await client.signOut();
  assert.equal(client.userId, undefined);
});

test('guest and account files use distinct web storage keys', async () => {
  const values = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    setItem: (key, value) => values.set(key, value), getItem: key => values.get(key) ?? null,
  } });
  try {
    const store = load('src/nova/storage.web.ts');
    await store.writeData('guest');
    await store.writeData('account', 'account-11111111-1111-1111-1111-111111111111');
    assert.equal(await store.readData(), 'guest');
    assert.equal(await store.readData('account-11111111-1111-1111-1111-111111111111'), 'account');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});

test('saved Supabase session restores after restart, rotates refresh tokens and clears on sign-out', async () => {
  const { SupabaseClient } = load('src/nova/cloud/client.ts');
  const userId = '11111111-1111-1111-1111-111111111111';
  let disk;
  let offline = false;
  let sequence = 0;
  const calls = [];
  const vault = {
    read: async () => disk ?? null, write: async next => { disk = next; }, clear: async () => { disk = undefined; },
  };
  const transport = async (url, options) => {
    if (offline) throw new Error('Network unavailable');
    const path = new URL(url).pathname;
    const body = JSON.parse(options.body);
    calls.push({ path, body });
    if (path.endsWith('/verify') || path.endsWith('/token')) {
      return new Response(JSON.stringify({
        access_token: 'access-not-for-disk', refresh_token: 'refresh-' + ++sequence,
        expires_in: 3600, user: { id: userId },
      }));
    }
    return new Response(null, { status: 204 });
  };
  const newClient = () => new SupabaseClient('https://example.supabase.co', 'sb_publishable_fixture', transport, vault);
  const first = newClient();
  await first.verifyCode('+919876543210', '123456');
  assert.deepEqual(JSON.parse(disk), { userId, refresh: 'refresh-1' });
  assert.doesNotMatch(disk, /access-not-for-disk/);
  offline = true;
  const restartedOffline = newClient();
  assert.equal(await restartedOffline.restoreSession(), 'offline');
  assert.equal(restartedOffline.userId, userId);
  assert.match(disk, /refresh-1/);
  offline = false;
  const restarted = newClient();
  assert.equal(await restarted.restoreSession(), 'signed-in');
  assert.equal(restarted.userId, userId);
  assert.equal(calls.at(-1).body.refresh_token, 'refresh-1');
  assert.match(disk, /refresh-2/);
  await restarted.signOut();
  assert.equal(disk, undefined);
  assert.equal(await newClient().restoreSession(), 'local');
});

test('sign-in validates phone input and distinguishes bad OTP, registration and connection errors', async () => {
  const { SupabaseClient } = load('src/nova/cloud/client.ts');
  const bodies = [];
  const transport = async (url, options) => {
    bodies.push(JSON.parse(options.body));
    if (url.endsWith('/verify')) return new Response(JSON.stringify({ error_code: 'otp_expired' }), { status: 403 });
    if (bodies.at(-1).create_user) throw new Error('Network unavailable');
    return new Response('{}');
  };
  const client = new SupabaseClient('https://example.supabase.co', 'sb_publishable_fixture', transport);
  await assert.rejects(client.sendCode('98765'), /country calling code/);
  assert.equal(bodies.length, 0);
  await client.sendCode('+91 98765 43210', false);
  assert.deepEqual(bodies[0], { phone: '+919876543210', create_user: false });
  await assert.rejects(client.verifyCode('+919876543210', '123456'), /incorrect or expired/);
  await assert.rejects(client.sendCode('+919876543210', true), /Check your connection/);
  assert.equal(client.userId, undefined);
});

test('replaying an imported record produces no duplicate cloud write', () => {
  const data = model.emptyData();
  data.contacts.push({ id: 'existing-contact', name: 'NOVA', phone: '+919876543210', primary: true });
  const snapshot = cloudRecords.project(data);
  const retry = cloudRecords.merge(cloudRecords.emptyRecords(), snapshot, structuredClone(snapshot));
  assert.equal(Object.keys(retry.trusted_contacts).length, 1);
  assert.deepEqual(cloudRecords.diff(snapshot, retry), {});
});
