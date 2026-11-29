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
const emergency = load('src/nova/cloud/emergency.ts', { '../model': model });
const { localReply, prompts } = load('src/nova/assistant.ts', { './model': model });

test('welcome navigation waits for the root and session, then preserves both onboarding routes', () => {
  let state;
  let root;
  const Link = Symbol('Link');
  const signIn = Symbol('Button');
  const pushed = [];
  const { default: Welcome } = load('src/app/index.tsx', {
    '../../assets/images/nova-icon.png': 1,
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': { Link, useRootNavigationState: () => root, useRouter: () => ({ push: href => pushed.push(href) }) },
    'expo-status-bar': { StatusBar: 'StatusBar' },
    'react-native': { Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View', StyleSheet: { create: styles => styles } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) },
    '@/nova/design': { Icon: 'Icon' },
    '@/nova/store': { useNova: () => state },
    '@/nova/ui': { Button: signIn, color: {} },
  });
  function controls() {
    const scroll = Welcome().props.children[1];
    return scroll.props.children.slice(-3, -1);
  }
  state = { ready: true, data: {}, cloud: { configured: true, status: 'local' } };
  let [primary, secondary] = controls();
  assert.equal(primary.props.disabled, true);
  assert.equal(primary.props.onPress, undefined);
  assert.equal(secondary, false);
  root = { key: 'root' };
  state.cloud.status = 'restoring';
  [primary, secondary] = controls();
  assert.equal(primary.props.disabled, true);
  assert.equal(secondary, false);
  state.cloud.status = 'local';
  [primary, secondary] = controls();
  assert.equal(primary.type, Link);
  assert.equal(primary.props.asChild, true);
  assert.equal(primary.props.href, '/onboarding');
  assert.equal(secondary.type, signIn);
  secondary.props.onPress();
  assert.deepEqual(pushed, ['/email-sign-in']);
  state.data.profile = {};
  assert.equal(controls()[0].props.href, '/modes');
  state.data.profile = undefined;
  state.cloud.userId = 'existing-account';
  assert.equal(controls()[0].props.href, '/modes');
});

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

test('email sign-in waits for navigation and keeps its auth and guest destinations', async () => {
  let root;
  let signedIn = true;
  let authCalls = 0;
  const destinations = [];
  const cloud = {
    configured: true, status: 'local', emailClient: {},
    async authenticateAccount(action) {
      authCalls++;
      await action({ signInWithEmail: (email, password) => {
        assert.equal(email, 'demo@example.com');
        assert.equal(password, 'password');
      } });
      return signedIn;
    },
  };
  const Button = Symbol('button');
  const Notice = Symbol('notice');
  const { default: EmailSignIn } = load('src/app/email-sign-in.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': {
      useRootNavigationState: () => root,
      useLocalSearchParams: () => ({}),
      useRouter: () => ({ push: href => destinations.push(href), dismissTo: href => destinations.push(href) }),
    },
    'react': { useState: initial => {
      const values = ['login', 'demo@example.com', 'password', false, ''];
      const index = hook++;
      return [index === 4 ? message : values[index] ?? initial, value => { if (index === 4) message = value; }];
    } },
    '@/nova/cloud/email': {},
    '@/nova/store': { useNova: () => ({ cloud }) },
    '@/nova/ui': { Button, Notice },
  });
  let hook = 0;
  let message = '';
  function find(label) {
    hook = 0;
    function walk(node) {
      if (Array.isArray(node)) return node.flatMap(walk);
      if (!node?.props) return [];
      return [node, ...walk(node.props.children)];
    }
    return walk(EmailSignIn()).find(node => node.type === Button && node.props.label === label).props;
  }
  const profile = { pathname: '/modes', params: { tab: 'profile' } };
  for (const label of ['Continue as guest', 'Use phone SMS instead', 'Sign in with email']) {
    const button = find(label);
    assert.equal(button.disabled, true);
    await button.onPress();
  }
  assert.equal(authCalls, 0);
  assert.deepEqual(destinations, []);
  root = { key: 'root' };
  find('Continue as guest').onPress();
  find('Use phone SMS instead').onPress();
  await find('Sign in with email').onPress();
  assert.deepEqual(destinations, [profile, '/phone-sign-in', profile]);
  signedIn = false;
  await find('Sign in with email').onPress();
  assert.equal(destinations.length, 3);
  assert.match(message, /confirmation link/);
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
  assert.deepEqual(prompts.map(prompt => localReply(prompt).action), ['sos', 'journey', 'sos', 'contacts', 'trips', 'checklist', 'journey', 'journey']);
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
    const device = load('src/nova/device.web.ts', { './phone-handoff': phoneHandoff });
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
    './audio-recorder': { AudioRecorder: 'AudioRecorder' },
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
    '@/nova/cloud/emergency': emergency,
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
    'expo-router': { router: { push: router.push }, useNavigation: () => router },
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
    '../../assets/images/nova-icon.png': 1,
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: { useState: initial => [initial, () => {}] },
    'expo-router': { useRouter: () => ({}), useNavigation: () => ({ setParams: value => { last = value; } }), useLocalSearchParams: () => params },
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
  assert.deepEqual(bodies[0], { phone: '+919876543210', create_user: false, channel: 'sms' });
  await client.sendCode('98765 43210', false);
  await client.sendCode('91-98765-43210', false);
  assert.deepEqual(bodies.slice(0, 3), Array(3).fill(bodies[0]));
  await assert.rejects(client.sendCode('+91 12345 67890'), /10-digit Indian mobile/);
  await assert.rejects(client.verifyCode('+919876543210', '123456'), /incorrect or expired/);
  await assert.rejects(client.sendCode('+919876543210', true), /Check your connection/);
  assert.equal(client.userId, undefined);
});

test('phone OTP retains safe Supabase diagnostics for signup failures', async () => {
  const { SupabaseClient } = load('src/nova/cloud/client.ts');
  for (const [status, body, expected] of [
    [422, { code: 422, error_code: 'phone_provider_disabled', msg: 'Phone signups are disabled' }, 'phone_provider_disabled'],
    [500, { code: 500, msg: 'Unsupported SMS provider' }, 'sms_provider_not_configured'],
    [500, { msg: 'Error sending confirmation SMS to +919876543210' }, 'sms_send_failed'],
    [429, 'Service limit reached', undefined],
  ]) {
    const client = new SupabaseClient('https://example.supabase.co', 'sb_publishable_fixture',
      async (url, init) => {
        assert.match(url, /\/auth\/v1\/otp$/);
        assert.deepEqual(JSON.parse(init.body), { phone: '+919876543210', create_user: true, channel: 'sms' });
        return new Response(typeof body === 'string' ? body : JSON.stringify(body),
          { status, headers: { 'sb-request-id': 'safe-request-id' } });
      });
    await assert.rejects(client.sendCode('9876543210', true), error => {
      assert.equal(error.status, status);
      assert.equal(error.code, expected);
      assert.equal(error.requestId, 'safe-request-id');
      assert.doesNotMatch(error.message, /9876543210/);
      return true;
    });
  }
});

test('email confirmation and password reset use PKCE without switching the saved account', async () => {
  const { SupabaseClient } = load('src/nova/cloud/client.ts');
  const owner = '11111111-1111-1111-1111-111111111111';
  const other = '22222222-2222-2222-2222-222222222222';
  const email = 'tester@example.com';
  let saved;
  const calls = [];
  const session = (id, name) => ({ access_token: name, refresh_token: name + '-refresh', expires_in: 3600, user: { id } });
  const client = new SupabaseClient('https://example.supabase.co', 'sb_publishable_fixture', async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    const body = JSON.parse(options.body);
    calls.push({ pathname, searchParams, body, method: options.method, bearer: options.headers.Authorization });
    if (pathname.endsWith('/signup')) return Response.json({ id: owner });
    if (searchParams.get('grant_type') === 'password') {
      return body.password === 'wrong' ? Response.json({ code: 'invalid_credentials' }, { status: 400 }) :
        Response.json(session(owner, 'owner-token'));
    }
    if (searchParams.get('grant_type') === 'pkce') return Response.json(session(other, 'recovery-token'));
    return Response.json({});
  }, { read: async () => saved ?? null, write: async value => { saved = value; }, clear: async () => { saved = undefined; } });

  assert.equal(await client.registerEmail(email, 'registration-password', 'nova://confirm-email', 'challenge'), undefined);
  assert.equal(client.userId, undefined);
  assert.equal(saved, undefined);
  assert.equal(calls[0].searchParams.get('redirect_to'), 'nova://confirm-email');
  assert.equal(calls[0].body.code_challenge_method, 's256');
  await assert.rejects(client.signInWithEmail(email, 'wrong'), /Check your email and password/);
  assert.equal(await client.signInWithEmail(email, 'registration-password'), owner);
  await client.requestPasswordReset(email, 'nova://reset-password', 'reset-challenge');
  assert.equal(calls.at(-1).searchParams.get('redirect_to'), 'nova://reset-password');
  assert.deepEqual(calls.at(-1).body, { email, code_challenge: 'reset-challenge', code_challenge_method: 's256' });
  const recovery = await client.exchangeEmailCode('auth-code', 'verifier');
  assert.deepEqual(calls.at(-1).body, { auth_code: 'auth-code', code_verifier: 'verifier' });
  await client.updateRecoveredPassword(recovery, 'new-password');
  assert.deepEqual(calls.at(-2).body, { password: 'new-password' });
  assert.equal(calls.at(-2).method, 'PUT');
  assert.equal(calls.at(-2).bearer, 'Bearer recovery-token');
  assert.equal(calls.at(-1).bearer, 'Bearer recovery-token');
  assert.deepEqual(JSON.parse(saved), { userId: owner, refresh: 'owner-token-refresh' });
  await client.pull();
  assert.equal(calls.at(-1).bearer, 'Bearer owner-token');
  await client.signOut();
  assert.equal(saved, undefined);
});

test('email links use separate verifier storage and SHA-256 challenges', async () => {
  const { createHash } = require('node:crypto');
  const values = new Map();
  let seed = 0;
  const constants = { executionEnvironment: 'standalone' };
  const api = load('src/nova/cloud/email.ts', {
    'expo-crypto': {
      getRandomBytesAsync: async length => new Uint8Array(length).fill(++seed),
      digestStringAsync: async (algorithm, value) => createHash(algorithm).update(value).digest('base64'),
      CryptoDigestAlgorithm: { SHA256: 'sha256' },
      CryptoEncoding: { BASE64: 'base64' },
    },
    'react-native': { Platform: { OS: 'ios' } },
    'expo-constants': { __esModule: true, default: constants, ExecutionEnvironment: { StoreClient: 'storeClient' } },
    './session-vault': { sessionVault: key => ({
      read: async () => values.get(key), write: async value => { values.set(key, value); },
      clear: async () => { values.delete(key); },
    }) },
  });
  const confirmation = await api.prepareEmailLink('confirm-email');
  assert.equal(confirmation.redirect, 'nova://confirm-email');
  const reset = await api.prepareEmailLink('reset-password');
  const verifier = await api.readEmailVerifier('reset-password');
  assert.equal(reset.redirect, 'nova://reset-password');
  assert.equal(reset.challenge, createHash('sha256').update(verifier).digest('base64url'));
  assert.notEqual(reset.challenge, confirmation.challenge);
  await api.clearEmailVerifier('reset-password');
  await assert.rejects(api.readEmailVerifier('reset-password'), /latest email link/);
  assert.ok(await api.readEmailVerifier('confirm-email'));
  constants.executionEnvironment = 'storeClient';
  await assert.rejects(api.prepareEmailLink('reset-password'), /installed NOVA build or NOVA web/);
  assert.equal(seed, 2);
  assert.deepEqual(api.emailCallbackParams({ code: 'fixture-code' }), { code: 'fixture-code' });
  assert.match(api.emailCallbackParams({ '#': 'error=access_denied&error_code=otp_expired' }).problem, /expired/);
  assert.match(api.emailCallbackParams({ error: 'sensitive-provider-text' }).problem, /could not verify/);
  assert.match(api.emailCallbackParams({ '#': 'access_token=private' }).problem, /missing its verification code/);
});

test('signup email can be confirmed by code without opening a browser or persisting a session', async () => {
  const { SupabaseClient } = load('src/nova/cloud/client.ts');
  const calls = [];
  const client = new SupabaseClient('https://example.supabase.co', 'sb_publishable_fixture', async (url, options) => {
    const path = new URL(url).pathname;
    calls.push({ path, body: JSON.parse(options.body), auth: options.headers.Authorization });
    if (path.endsWith('/verify')) return Response.json({ access_token: 'confirmation-grant' });
    return Response.json({});
  });
  await assert.rejects(client.confirmEmailWithCode('demo@example.com', 'bad'), /numeric code/);
  await client.confirmEmailWithCode('demo@example.com', '123456');
  assert.deepEqual(calls[0], { path: '/auth/v1/verify', body: { email: 'demo@example.com', token: '123456', type: 'email' }, auth: undefined });
  assert.equal(calls[1].auth, 'Bearer confirmation-grant');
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

test('shared JPEG preparation strips metadata and rejects malformed input', () => {
  const { prepareJpeg } = load('src/nova/jpeg.ts');
  const source = Uint8Array.from([255,216,255,225,0,5,71,80,83,255,218,0,2,11,255,0,22,255,217,99]);
  const encoded = prepareJpeg(source);
  assert.match(encoded, /^data:image\/jpeg;base64,/);
  assert.deepEqual([...Buffer.from(encoded.split(',')[1], 'base64')], [255,216,255,218,0,2,11,255,0,22,255,217]);
  assert.throws(() => prepareJpeg(source.slice(0, -4)), /valid JPEG/);
});

test('Edge Function rejects retired provider actions and protects account deletion', async () => {
  const vm = require('node:vm');
  const actor = '11111111-1111-1111-1111-111111111111';
  let serve;
  const outbound = [];
  const env = {
    SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'server-only-fixture',
    SUPABASE_ANON_KEY: 'anon-fixture',
  };
  async function fakeFetch(raw, options) {
    const url = new URL(raw);
    outbound.push(url.pathname);
    if (url.pathname === '/auth/v1/user') {
      return options.headers.Authorization === 'Bearer valid' ? Response.json({ id: actor }) : Response.json({}, { status: 401 });
    }
    if (url.pathname === '/auth/v1/admin/users/' + actor) {
      assert.equal(options.method, 'DELETE');
      assert.equal(options.headers.apikey, 'server-only-fixture');
      return Response.json({});
    }
    throw new Error('Unexpected request');
  }
  const source = fs.readFileSync(path.join(__dirname, '../supabase/functions/nova-services/index.js'), 'utf8');
  vm.runInNewContext(source, {
    Deno: { env: { get: key => env[key] }, serve: handler => { serve = handler; } },
    fetch: fakeFetch, Response, URLSearchParams, AbortSignal, TextDecoder,
  });
  const request = (payload, token = 'valid') => serve(new Request('https://edge.example', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify(payload),
  }));
  assert.equal((await request({ action: 'alert' }, 'invalid')).status, 401);
  const retired = ['alert', 'alert-status', 'speech', 'assistant', 'transcribe', 'route', 'places'];
  for (const action of retired) {
    const result = await request({ action, consent: true });
    assert.equal(result.status, 400);
    assert.deepEqual(await result.json(), { code: 'invalid_request' });
  }
  assert.equal(outbound.length, retired.length + 1);
  assert.ok(outbound.every(pathname => pathname === '/auth/v1/user'));
  assert.equal((await request({ action: 'delete-account' })).status, 400);
  assert.deepEqual(await (await request({ action: 'delete-account', confirm: 'DELETE', userId: 'other' })).json(),
    { deleted: true });
  assert.equal(outbound.at(-1), '/auth/v1/admin/users/' + actor);
});

test('native voice input only starts on-device recognition after permission', async () => {
  let supported = false;
  let granted = false;
  let options;
  const Platform = { OS: 'android', Version: 32 };
  const listeners = new Map();
  const voice = load('src/nova/voice.ts', {
    expo: { requireOptionalNativeModule: () => ({
      supportsOnDeviceRecognition: () => supported,
      requestMicrophonePermissionsAsync: async () => ({ granted }),
      addListener: (event, listener) => {
        listeners.set(event, listener);
        return { remove: () => listeners.delete(event) };
      },
      start: value => { options = value; },
      abort: () => {},
    }) },
    'expo-speech': {},
    'react-native': { Platform },
  });
  assert.equal(voice.canListen(), false);
  const rejected = [];
  const received = [];
  const receive = value => received.push(value);
  const fail = message => rejected.push(message);
  voice.listen(receive, fail);
  supported = true;
  assert.equal(voice.canListen(), false);
  Platform.Version = 33;
  voice.listen(receive, fail);
  await Promise.resolve();
  assert.equal(options, undefined);
  assert.equal(rejected.length, 2);
  granted = true;
  voice.listen(receive, fail, 'hi-IN');
  await Promise.resolve();
  assert.equal(options.requiresOnDeviceRecognition, true);
  assert.equal(options.lang, 'hi-IN');
  listeners.get('result')({ results: [{ transcript: ' check in ' }], isFinal: true });
  assert.deepEqual(received, ['check in']);
  assert.equal(listeners.size, 0);
});

const phoneHandoff = load('src/nova/phone-handoff.ts', { './model': model });

test('emergency handoff safely encodes the draft and preserves short dialler numbers', async () => {
  const { callUri, smsUri } = phoneHandoff;
  const draft = 'Please check in. Location: https://example.invalid/?a=1&b=2';
  assert.equal(callUri('112'), 'tel:112');
  assert.equal(smsUri('+91 (98765) 43210', draft), 'sms:+919876543210?body=' + encodeURIComponent(draft));
  assert.throws(() => callUri('112#123'), /invalid/);
  assert.throws(() => smsUri('123?body=other', draft), /invalid/);
  for (const [OS, separator] of [['ios', '&'], ['android', '?']]) {
    const urls = [];
    const { composeSms } = load('src/nova/device.ts', {
      'expo-location': {}, './notifications': {}, './phone-handoff': phoneHandoff,
      'react-native': { Linking: { openURL: async url => { urls.push(url); } }, Platform: { OS } },
    });
    assert.match(await composeSms('+919876543210', draft), /cannot verify sending or delivery/);
    assert.deepEqual(urls, ['sms:+919876543210' + separator + 'body=' + encodeURIComponent(draft)]);
  }
});

test('native foreground GPS requests permission before obtaining a location', async () => {
  let granted = false;
  let samples = 0;
  const { currentLocation } = load('src/nova/device.ts', {
    'expo-location': {
      Accuracy: { Balanced: 3 },
      requestForegroundPermissionsAsync: async () => ({ granted }),
      getCurrentPositionAsync: async () => {
        samples++;
        return { coords: { latitude: 28.6, longitude: 77.2, extra: 'ignored' } };
      },
    },
    './notifications': {},
    './phone-handoff': phoneHandoff,
    'react-native': { Linking: {}, Platform: {} },
  });
  await assert.rejects(currentLocation(), /permission was denied/);
  assert.equal(samples, 0);
  granted = true;
  assert.deepEqual(await currentLocation(), { latitude: 28.6, longitude: 77.2 });
  assert.equal(samples, 1);
});

test('background location only stores the latest sample after explicit grant and stops after cancellation', async () => {
  const files = new Map();
  class Directory {
    constructor(_parent, name) { this.name = name; }
    create() {}
  }
  class File {
    constructor(_directory, name) { this.name = name; }
    get exists() { return files.has(this.name); }
    create() { files.set(this.name, ''); }
    writeSync(value) { files.set(this.name, value); }
    textSync() { return files.get(this.name); }
    delete() { files.delete(this.name); }
  }
  let handler;
  let granted = false;
  let started = false;
  const tracking = load('src/nova/background-location.ts', {
    'expo-file-system': { Directory, File, Paths: { document: {} } },
    'expo-task-manager': {
      defineTask: (_name, callback) => { handler = callback; },
      isAvailableAsync: async () => true,
    },
    'expo-location': {
      Accuracy: { Balanced: 3 },
      requestForegroundPermissionsAsync: async () => ({ granted: true }),
      requestBackgroundPermissionsAsync: async () => ({ granted }),
      startLocationUpdatesAsync: async (_task, options) => {
        assert.equal(options.showsBackgroundLocationIndicator, true);
        started = true;
      },
      hasStartedLocationUpdatesAsync: async () => started,
      stopLocationUpdatesAsync: async () => { started = false; },
    },
  });
  const eta = Date.now() + 60_000;
  await assert.rejects(tracking.startBackgroundLocation('guest', 'trip', eta), /not allowed/);
  assert.equal(files.size, 0);
  granted = true;
  await tracking.startBackgroundLocation('guest', 'trip', eta);
  await handler({ data: { locations: [
    { coords: { latitude: 1, longitude: 2 } }, { coords: { latitude: 3, longitude: 4, altitude: 5 } },
  ] } });
  assert.deepEqual(tracking.backgroundLocation('guest', 'trip'), { active: true, point: { latitude: 3, longitude: 4 } });
  assert.deepEqual(tracking.backgroundLocation('different-account', 'trip'), { active: false });
  await tracking.reconcileBackgroundLocation('guest', []);
  assert.equal(started, false);
  assert.equal(files.size, 0);
  await handler({ data: { locations: [{ coords: { latitude: 5, longitude: 6 } }] } });
  assert.equal(files.size, 0);
});

test('guest SOS only hands off a trusted contact SMS after explicit confirmation', async () => {
  const data = model.emptyData();
  data.contacts = [{ id: 'fixture', name: 'Test contact', phone: '+919876543210', primary: true }];
  const state = [];
  const handoffs = [];
  let index = 0;
  const { EmergencyOptions: SOS } = load('src/app/sos.tsx', {
    '@/nova/design': { ListAction: 'ListAction', typeStyle: {} },
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: { useEffect: () => {}, useRef: value => ({ current: value }), useState: initial => {
      const slot = index++;
      if (!(slot in state)) state[slot] = initial;
      return [state[slot], value => { state[slot] = value; }];
    } },
    'expo-router': { useRouter: () => ({}), useLocalSearchParams: () => ({}) },
    'react-native': { StyleSheet: { create: value => value }, Linking: {}, Modal: 'Modal', ScrollView: 'ScrollView', Text: 'Text', View: 'View' },
    '@/nova/device': { composeSms: async (...args) => { handoffs.push(args); return 'Handoff requested'; } },
    '@/nova/model': model,
    '@/nova/phone-handoff': phoneHandoff,
    '@/nova/background-location': {},
    '@/nova/store': { useNova: () => ({ data }) },
    '@/nova/ui': { color: {}, ...Object.fromEntries(['Button', 'Card', 'Copy', 'Heading', 'Notice', 'Row', 'Screen'].map(name => [name, name])) },
  });
  const button = label => {
    index = 0;
    return [...elements(SOS())].find(node => node.type === 'Button' && node.props.label === label)?.props.onPress;
  };
  button('Review SOS alert')();
  button('Review SMS')();
  assert.equal(handoffs.length, 0);
  button('Cancel')();
  assert.equal(button('Open messaging app'), undefined);
  button('Review SMS')();
  await button('Open messaging app')();
  assert.deepEqual(handoffs, [['+919876543210', model.emergencyMessage()]]);
});

function scheduledArrivalFixture(pending = new Map(), permission = { granted: true, exact: true }) {
  const scheduled = [];
  const cancelled = [];
  const { scheduleJourneyReminders } = load('src/nova/notifications.ts', {
    './model': model,
    'react-native': { Platform: { OS: 'android' } },
    'expo-notifications': {
      AndroidImportance: { DEFAULT: 3 },
      SchedulableTriggerInputTypes: { DATE: 'date' },
      setNotificationHandler() {},
      getPermissionsAsync: async () => ({ granted: permission.granted }),
      getExactAlarmPermissionsAsync: async () => ({ granted: permission.exact }),
      setNotificationChannelAsync: async () => {},
      setNotificationCategoryAsync: async () => {},
      getAllScheduledNotificationsAsync: async () => [...pending.values()],
      scheduleNotificationAsync: async request => { pending.set(request.identifier, request); scheduled.push(request); },
      cancelScheduledNotificationAsync: async id => { pending.delete(id); cancelled.push(id); },
    },
  });
  const now = Date.now();
  const journey = { id: 'test-arrival', origin: 'Home', destination: 'Station', status: 'active',
    startedAt: now, eta: now + 10 * 60_000, interval: 3, graceMinutes: 7, contactIds: [], checkIns: [] };
  return { now, journey, pending, scheduled, cancelled,
    reconcile: item => scheduleJourneyReminders([item], true, 'guest') };
}

test('arrival confirmed before the deadline clears all pending alerts', async () => {
  const { now, journey, pending, reconcile } = scheduledArrivalFixture();
  await reconcile(journey);
  assert.equal(pending.size, 3);
  const arrived = model.endJourney(journey, 'completed', now + 60_000);
  assert.equal(model.journeyStatus(arrived, model.arrivalDeadline(journey)), 'completed');
  assert.equal(arrived.arrivalResponse, 'confirmed');
  await reconcile(arrived);
  assert.equal(pending.size, 0);
});

test('missed arrival starts at the grace deadline and false alarm records a response', () => {
  const { journey } = scheduledArrivalFixture();
  const deadline = model.arrivalDeadline(journey);
  assert.equal(model.arrivalDeadline({ ...journey, graceMinutes: undefined }), journey.eta + 300_000);
  assert.equal(model.journeyStatus(journey, deadline - 1), 'overdue');
  const missed = model.markMissed(journey, deadline);
  assert.equal(missed.missedAt, deadline);
  assert.equal(model.journeyStatus(JSON.parse(JSON.stringify(missed)), deadline), 'missed');
  const resolved = model.endJourney(missed, 'completed', deadline + 1, undefined, 'false-alarm');
  assert.equal(resolved.arrivalResponse, 'false-alarm');
  assert.equal(model.journeyStatus(resolved, deadline + 1), 'completed');
});

test('journey cancellation cancels both arrival alerts and the check-in', async () => {
  const { now, journey, cancelled, pending, reconcile } = scheduledArrivalFixture();
  await reconcile(journey);
  await reconcile(model.endJourney(journey, 'cancelled', now));
  assert.equal(pending.size, 0);
  assert.equal(cancelled.length, 3);
});

test('pause suspends alerts and resume restores them only for a future ETA', async () => {
  const { now, journey, pending, reconcile } = scheduledArrivalFixture();
  await reconcile(journey);
  const paused = model.setArrivalPaused(journey, true, now);
  assert.equal(model.journeyStatus(paused, model.arrivalDeadline(journey)), 'paused');
  await reconcile(paused);
  assert.equal(pending.size, 0);
  assert.equal(model.setArrivalPaused(paused, false, journey.eta), paused);
  await reconcile(model.setArrivalPaused(paused, false, now));
  assert.equal(pending.size, 3);
});

test('arrival changes replace old schedules and repeated reconciliation creates no duplicates', async () => {
  const { journey, pending, scheduled, cancelled, reconcile } = scheduledArrivalFixture();
  await Promise.all([reconcile(journey), reconcile(journey)]);
  assert.equal(scheduled.length, 3);
  const revised = { ...journey, eta: journey.eta + 180_000, graceMinutes: 5 };
  await Promise.all([reconcile(revised), reconcile(revised)]);
  assert.equal(pending.size, 3);
  assert.equal(scheduled.length, 5);
  assert.equal(cancelled.length, 2);
  const arrival = [...pending.values()].find(item => item.trigger.date === revised.eta);
  assert.equal(arrival.content.body, 'Have you reached safely? Confirm your arrival.');
  assert.deepEqual(arrival.content.data, { scope: 'guest', journeyId: journey.id });
  const missed = [...pending.values()].find(item => item.trigger.date === model.arrivalDeadline(revised));
  assert.match(missed.content.body, /Arrival still unconfirmed/);
});

test('missing GPS permission leaves missed-arrival status and SMS review usable', async () => {
  const { journey } = scheduledArrivalFixture();
  const { currentLocation } = load('src/nova/device.ts', {
    'expo-location': { requestForegroundPermissionsAsync: async () => ({ granted: false }) },
    'react-native': {}, './notifications': {}, './phone-handoff': {},
  });
  await assert.rejects(currentLocation(), /permission was denied/);
  const missed = model.markMissed(journey, model.arrivalDeadline(journey));
  const noLocation = model.missedArrivalMessage(missed, 'NOVA Tester');
  assert.match(noLocation, /NOVA Tester.*\nMissed arrival/);
  assert.match(noLocation, /Home → Station/);
  assert.match(noLocation, /Expected arrival:/);
  assert.match(noLocation, /Last known location unavailable/);
  const point = { latitude: 28.6, longitude: 77.2, recordedAt: journey.startedAt };
  const withLocation = model.missedArrivalMessage(missed, undefined, point);
  assert.match(withLocation, /google\.com\/maps\/search\/\?api=1&query=28\.6%2C77\.2/);
  assert.ok(withLocation.includes(new Date(point.recordedAt).toLocaleString()));
});

test('arrival reconciliation reuses OS schedules across app restarts and responds to permissions', async () => {
  const first = scheduledArrivalFixture();
  await first.reconcile(first.journey);
  const permissions = { granted: true, exact: true };
  const restarted = scheduledArrivalFixture(first.pending, permissions);
  await restarted.reconcile(first.journey);
  assert.equal(restarted.scheduled.length, 0);
  permissions.exact = false;
  assert.match(await restarted.reconcile(first.journey), /Android may delay alerts/);
  assert.equal(restarted.cancelled.length, 3);
  assert.equal(restarted.scheduled.length, 3);
  permissions.granted = false;
  assert.match(await restarted.reconcile(first.journey), /Allow device notifications/);
  assert.equal(first.pending.size, 0);
  permissions.granted = true;
  await restarted.reconcile(first.journey);
  assert.equal(first.pending.size, 3);
});

test('resolved addresses enrich the same sample without entering the cloud projection', () => {
  const { journey } = scheduledArrivalFixture();
  const sample = { latitude: 28.6, longitude: 77.2, recordedAt: 100 };
  const resolved = model.latestJourneyPoint(sample, { ...sample, address: 'Example Road' });
  assert.equal(model.latestJourneyPoint(resolved, sample), resolved);
  assert.match(model.missedArrivalMessage(journey, 'Tester', resolved), /Example Road/);
  const data = model.emptyData();
  data.journeys = [{ ...journey, location: resolved }];
  assert.doesNotMatch(JSON.stringify(cloudRecords.project(data)), /Example Road|recordedAt|latitude/);
});

test('English and Hindi assistant rules reflect an existing missed journey', () => {
  const { journey } = scheduledArrivalFixture();
  const now = model.arrivalDeadline(journey);
  assert.match(localReply('Journey status', journey, now).text, /Missed arrival/);
  assert.equal(localReply('यात्रा की स्थिति', journey, now).action, 'journey-status');
  assert.equal(localReply('मैं असुरक्षित हूँ').action, 'sos');
});

test('missed-arrival review prefills selected Android recipients, remembers handoffs and rejects resolved journeys', async () => {
  const data = model.emptyData();
  const fixture = scheduledArrivalFixture().journey;
  const journey = { ...fixture, eta: Date.now() - 600_000, contactIds: ['a', 'b'] };
  data.journeys = [journey];
  data.contacts = [
    { id: 'a', name: 'Test A', phone: '+919876543210', primary: true },
    { id: 'b', name: 'Test B', phone: '+919876543211', primary: false },
  ];
  const out = [];
  let state = [];
  let refs = [];
  let index = 0;
  let refIndex = 0;
  const { EmergencyOptions } = load('src/app/sos.tsx', {
    '@/nova/design': { ListAction: 'ListAction', typeStyle: {} },
    'react/jsx-runtime': require('react/jsx-runtime'),
    react: {
      useEffect: () => {},
      useRef: value => (refs[refIndex++] ??= { current: value }),
      useState: initial => {
        const slot = index++;
        if (!(slot in state)) state[slot] = initial;
        return [state[slot], value => { state[slot] = value; }];
      },
    },
    'expo-router': { useRouter: () => ({}), useLocalSearchParams: () => ({ journey: journey.id, arrival: 'missed' }) },
    'react-native': { Platform: { OS: 'android' }, StyleSheet: { create: value => value },
      Linking: { openURL: async uri => { out.push(uri); } }, Modal: 'Modal', ScrollView: 'ScrollView', Text: 'Text', View: 'View' },
    '@/nova/device': { composeGroupSms: async (phones, body) => { out.push({ phones, body }); return 'Composer opened'; } },
    '@/nova/background-location': { lastBackgroundPoint: () => undefined },
    '@/nova/model': model,
    '@/nova/phone-handoff': phoneHandoff,
    '@/nova/store': { useNova: () => ({ data, dataScope: 'guest', update: async change => { Object.assign(data, change(data)); return true; } }) },
    '@/nova/ui': { color: {}, ...Object.fromEntries(['Button', 'Card', 'Copy', 'Heading', 'Notice', 'Row', 'Screen'].map(name => [name, name])) },
  });
  function button(label) {
    index = 0; refIndex = 0;
    return [...elements(EmergencyOptions())].find(node => node.type === 'Button' && node.props.label === label)?.props.onPress;
  }
  button('Review SMS to selected contacts')();
  assert.deepEqual(out, []);
  const send = button('Open messaging app');
  await Promise.all([send(), send()]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].phones, data.contacts.map(contact => contact.phone));
  assert.match(out[0].body, /Missed arrival/);
  assert.equal(data.journeys[0].escalationHandoffs.keys.length, 2);
  assert.doesNotMatch(JSON.stringify(cloudRecords.project(data).journeys), /escalationHandoffs/);

  data.journeys = JSON.parse(JSON.stringify(data.journeys));
  state = []; refs = [];
  button('Review SMS to selected contacts')();
  assert.equal(button('Open messaging app'), undefined);
  assert.equal(typeof button('Reopen messaging app'), 'function');
  button('Cancel')();
  button('Review call')();
  const call = button('Open dialler');
  data.journeys = [model.endJourney(data.journeys[0], 'completed', Date.now())];
  await call();
  assert.equal(out.length, 1);
});

test('missed notification routes a user tap once with the original deadline', () => {
  let receive;
  let cleared = 0;
  const response = {
    actionIdentifier: 'nova-review-escalation',
    notification: { request: { identifier: 'nova-journey:guest:trip:missed:100:precise:escalate',
      content: { data: { scope: 'guest', journeyId: 'trip', missedDeadline: 100 } } } },
  };
  const { listenForJourneyReminder } = load('src/nova/notifications.ts', {
    './model': model, 'react-native': {},
    'expo-notifications': {
      setNotificationHandler() {},
      DEFAULT_ACTION_IDENTIFIER: 'default',
      addNotificationResponseReceivedListener: handler => { receive = handler; return { remove() {} }; },
      getLastNotificationResponse: () => response,
      clearLastNotificationResponse: () => { cleared++; },
    },
  });
  const routes = [];
  const remove = listenForJourneyReminder((...args) => routes.push(args));
  receive(response);
  remove();
  receive({ ...response, actionIdentifier: 'default' });
  assert.deepEqual(routes, [['guest', 'trip', 100]]);
  assert.equal(cleared, 1);
});

test('cloud monitoring revisions include deadline, consent, and resolution but exclude ordinary GPS', () => {
  const { journey } = scheduledArrivalFixture();
  const data = model.emptyData();
  data.journeys = [{ ...journey, cloudMonitor: emergency.newCloudMonitor() }];
  const updateJourney = change => emergency.emergencyRevision(data, { ...data, journeys: [change(data.journeys[0])] });
  const gps = { latitude: 12, longitude: 80, recordedAt: Date.now() };
  const localOnly = updateJourney(item => ({ ...item, location: gps }));
  assert.equal(localOnly.journeys[0].cloudMonitor.revision, 1);
  assert.equal(emergency.emergencyPayload(localOnly.journeys[0], localOnly).point, undefined);
  const sharing = updateJourney(item => ({ ...item, cloudMonitor: { ...item.cloudMonitor, shareLocation: true, point: gps } }));
  assert.equal(sharing.journeys[0].cloudMonitor.revision, 2);
  assert.equal(emergency.emergencyPayload(sharing.journeys[0], sharing).point.latitude, 12);
  assert.equal(updateJourney(item => model.endJourney(item, 'completed', Date.now())).journeys[0].cloudMonitor.revision, 2);
  assert.doesNotMatch(JSON.stringify(cloudRecords.project(sharing)), /cloudMonitor|latitude/);
  assert.equal(cloudRecords.restore(cloudRecords.project(sharing), sharing).journeys[0].cloudMonitor.revision, 2);
});

test('Expo pushes contain only an opaque link, and ticket or receipt outcomes never imply device delivery', async () => {
  const { expoPush } = load('supabase/functions/nova-escalation/push.ts');
  const send = [{ id: 1, token: 'fixture', event_id: 'opaque', kind: 'missed' }];
  const work = { send, receipts: [{ id: 2, provider_id: 'receipt' }, { id: 3, provider_id: 'expired' }] };
  const outcomes = await expoPush(work, 'fixture', async (url, options) => {
    if (url.endsWith('/send')) {
      const [body] = JSON.parse(options.body);
      assert.deepEqual(body.data, { novaAlert: 'opaque' });
      assert.doesNotMatch(JSON.stringify(body), /phone|location|recipient/);
      return Response.json({ data: [{ status: 'ok', id: 'ticket' }] });
    }
    return Response.json({ data: { receipt: { status: 'ok' },
      expired: { status: 'error', details: { error: 'DeviceNotRegistered' } } } });
  });
  assert.deepEqual(outcomes, [{ id: 1, state: 'ticket', providerId: 'ticket' }, { id: 2, state: 'provider_accepted' },
    { id: 3, state: 'failed', error: 'DeviceNotRegistered' }]);
  const lost = await expoPush({ send, receipts: [] }, 'fixture', async () => { throw new Error('Offline'); });
  assert.equal(lost[0].state, 'unknown');
});

test('voice arrival requires two explicit consecutive replies, and ambiguity never resolves an alert', () => {
  const voice = load('src/nova/voice-agent.ts');
  const start = { attempts: 0, awaitingConfirmation: false };
  const one = voice.assessVoiceTurn('I arrived safely.', start);
  assert.equal(one.outcome, 'safe_candidate');
  assert.equal(voice.assessVoiceTurn('I arrived safely!', one).outcome, 'safe_confirmed');
  assert.equal(voice.assessVoiceTurn('I am not sure I arrived safely', one).outcome, 'unverified');
  assert.equal(voice.assessVoiceTurn('I need help', one).outcome, 'needs_help');
  const silent = voice.assessVoiceTurn('', one);
  assert.equal(silent.awaitingConfirmation, false);
  assert.equal(voice.assessVoiceTurn('I arrived safely', silent).outcome, 'safe_candidate');
  assert.equal(voice.assessVoiceTurn('मैं सुरक्षित पहुँच गई हूँ', start).outcome, 'safe_candidate');
  assert.equal(voice.assessVoiceTurn('main safe nahi hoon, madad', start).outcome, 'needs_help');
  assert.match(voice.voiceCheckReply('en', one), /repeat/);
});

test('Finch accepts bounded microphone WAV and Falcon uses the documented model and voice', async () => {
  const voice = load('src/nova/voice-agent.ts');
  const murf = load('supabase/functions/nova-voice/murf.ts');
  const wav = voice.pcmWav([new Uint8Array(16000 * 2)], 16000);
  assert.deepEqual(murf.wavInfo(wav), { seconds: 1 });
  assert.equal(voice.voiceBase64(wav), Buffer.from(wav).toString('base64'));
  assert.equal(murf.wavInfo(voice.pcmWav([new Uint8Array(16000 * 2 * 9)], 16000)), undefined);
  assert.equal(murf.wavInfo(wav.slice(0, 60)), undefined);
  const generated = [];
  const mock = async (url, options) => { generated.push({ url, options }); return Response.json({}); };
  await murf.murfRequest('speech', 'This is NOVA.', 'mixed', 'fixture', mock);
  const body = JSON.parse(generated[0].options.body);
  assert.equal(body.model, 'falcon-2.1');
  assert.equal(body.voiceId, 'Pooja');
  assert.equal(body.locale, undefined);
  await murf.murfRequest('recognition', wav, 'mixed', 'fixture', mock);
  assert.equal(generated[1].options.body.get('model'), 'finch_indic_1.0');
  assert.equal(generated[1].options.body.get('language_code'), 'auto');
  assert.equal(generated[1].options.body.get('file').type, 'audio/wav');
  await murf.murfRequest('recognition', wav, 'hi', 'fixture', mock);
  await murf.murfRequest('recognition', wav, 'en', 'fixture', mock);
  assert.equal(generated[2].options.body.get('language_code'), 'hi');
  assert.equal(generated[3].options.body.get('language_code'), 'en_IN');
});

test('Murf Edge proxy requires Auth, demo allowlisting, consent and quota before provider use', async () => {
  const vm = require('node:vm');
  const fixture = '11111111-1111-1111-1111-111111111111';
  let handler;
  let providerCalls = 0;
  let quota = false;
  const env = {
    SUPABASE_URL: 'https://supabase.example', SUPABASE_ANON_KEY: 'anon-fixture',
    SUPABASE_SERVICE_ROLE_KEY: 'role-fixture', MURF_API_KEY: 'key-fixture',
    NOVA_VOICE_DEMO_USERS: fixture, NOVA_MURF_FREE_TRIAL_CONFIRMED: 'true',
  };
  const source = fs.readFileSync(path.join(__dirname, '../supabase/functions/nova-voice/index.ts'), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(output, {
    require: () => ({
      murfRequest: async () => { providerCalls++; return new Response(new Uint8Array(32)); },
      wavInfo: () => undefined,
    }),
    exports: {}, Response, TextDecoder, Uint8Array, AbortSignal, btoa, atob,
    Deno: { env: { get: value => env[value] }, serve: work => { handler = work; } },
    fetch: async (url, options) => {
      if (url.endsWith('/auth/v1/user')) return Response.json({ id: options.headers.Authorization === 'Bearer demo' ? fixture : 'another' });
      assert.ok(url.endsWith('/nova_claim_voice'));
      assert.deepEqual(JSON.parse(options.body), { channel: 'speech', units: 13 });
      return Response.json(quota);
    },
  });
  const call = (payload, auth) => handler(new Request('https://edge.invalid', {
    method: 'POST', headers: auth ? { Authorization: 'Bearer ' + auth } : {}, body: JSON.stringify(payload),
  }));
  const request = { action: 'speech', text: 'This is NOVA.', language: 'en', consent: true };
  assert.equal((await call(request)).status, 401);
  assert.equal((await call(request, 'other')).status, 403);
  assert.equal((await call({ ...request, consent: false }, 'demo')).status, 400);
  assert.deepEqual(await (await call({ action: 'status' }, 'demo')).json(), {
    speech: true, recognition: false, recognitionReason: 'entitlement_unconfirmed',
  });
  assert.deepEqual(await (await call({ action: 'test-call-status' }, 'demo')).json(), {
    enabled: false, reason: 'test_disabled',
  });
  assert.equal((await call({ action: 'recognition', audio: 'ignored', language: 'en', consent: true }, 'demo')).status, 403);
  assert.equal((await call(request, 'demo')).status, 429);
  assert.equal(providerCalls, 0);
  quota = true;
  assert.equal((await call(request, 'demo')).status, 200);
  assert.equal(providerCalls, 1);
});

test('Exotel Connect formats a call request for the verified destination and supplied WSS service', () => {
  const { connectRequest } = load('supabase/functions/_shared/exotel.ts');
  const config = { base: 'https://api.in.exotel.com/v1/Accounts/fixture', caller: '08012345678',
    endpoint: new URL('wss://agent.example/media'), auth: 'unused' };
  const job = { phone: '+919876543210', id: 'attempt', capability: 'fixture-capability' };
  const request = connectRequest(config, job);
  assert.equal(request.url, 'https://api.in.exotel.com/v1/Accounts/fixture/Calls/connect');
  assert.equal(request.body.get('From'), job.phone);
  assert.equal(request.body.get('CallerId'), config.caller);
  assert.equal(request.body.get('Record'), 'false');
  assert.equal(request.body.get('StreamType'), 'bidirectional');
  assert.equal(new URL(request.body.get('StreamUrl')).searchParams.get('token'), job.capability);
  assert.throws(() => connectRequest(config, { ...job, phone: '112' }), /Invalid verified destination/);
});
