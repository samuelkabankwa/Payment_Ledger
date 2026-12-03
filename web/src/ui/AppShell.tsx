// The app around the screens: bottom tabs on the phone, a sidebar on PC,
// first-run setup, the app lock, and share files opened from other apps.

import { useEffect, useState } from 'react';
import { Icon, type IconName } from './Icon';
import { Logo } from './Logo';
import { NavProvider, isTab, useNav, type Route, type Tab } from './nav';
import { ToastProvider } from './kit';
import { usePrefs, setPrefs, shownTheme } from './prefs';
import { useDevice } from '../state/DeviceContext';
import { isDeviceSetUp } from '../data/device';
import { onIncomingFile } from '../native/sharedFiles';
import { consumeOpenOnStart, setIncoming } from './incoming';
import { Home } from './screens/Home';
import { Workers } from './screens/Workers';
import { WorkerPage } from './screens/WorkerPage';
import { WorkerDetails } from './screens/WorkerDetails';
import { RecordPayment } from './screens/RecordPayment';
import { AddDebt } from './screens/AddDebt';
import { PaySalary } from './screens/PaySalary';
import { AddWorker } from './screens/AddWorker';
import { Weekly } from './screens/Weekly';
import { Files } from './screens/Files';
import { ImportFile } from './screens/ImportFile';
import { Settings } from './screens/Settings';
import { SmsPatterns } from './screens/SmsPatterns';
import { Welcome } from './screens/Welcome';
import { Lock } from './screens/Lock';

const TAB_ITEMS: { tab: Tab; icon: IconName; label: string; pc: string }[] = [
  { tab: 'home', icon: 'home', label: 'Home', pc: 'Overview' },
  { tab: 'workers', icon: 'users', label: 'Workers', pc: 'Workers' },
  { tab: 'files', icon: 'files', label: 'Files', pc: 'Files' },
  { tab: 'settings', icon: 'sliders', label: 'Settings', pc: 'Settings' },
];

/** Which tab a screen belongs to, for highlighting. */
function tabOf(r: Route): Tab {
  if (isTab(r)) return r.name;
  if (r.name === 'import') return 'files';
  if (r.name === 'sms') return 'settings';
  if (r.name === 'weekly' || r.name === 'record') return 'home';
  return 'workers';
}

function CurrentScreen({ route }: { route: Route }) {
  switch (route.name) {
    case 'home':
      return <Home />;
    case 'workers':
      return <Workers />;
    case 'files':
      return <Files />;
    case 'settings':
      return <Settings />;
    case 'worker':
      return <WorkerPage id={route.id} />;
    case 'details':
      return <WorkerDetails id={route.id} />;
    case 'record':
      return <RecordPayment workerId={route.workerId} sms={route.sms} />;
    case 'debt':
      return <AddDebt id={route.id} />;
    case 'salary':
      return <PaySalary id={route.id} />;
    case 'addWorker':
      return <AddWorker />;
    case 'weekly':
      return <Weekly />;
    case 'import':
      return <ImportFile />;
    case 'sms':
      return <SmsPatterns />;
  }
}

function Frame() {
  const nav = useNav();
  const { device } = useDevice();
  const prefs = usePrefs();
  const route = nav.route;
  const showTabs = isTab(route);
  const current = tabOf(route);

  // A file chosen on the first-start screen.
  useEffect(() => {
    if (consumeOpenOnStart()) nav.go({ name: 'import' });
  }, [nav]);

  // Share files opened with, or shared to, the phone app go to their preview.
  useEffect(
    () =>
      onIncomingFile((incoming) => {
        setIncoming(incoming);
        nav.go({ name: 'import' });
      }),
    [nav]
  );

  // The toast sits above the tab bar when there is one (it lives outside .shell).
  useEffect(() => {
    document.documentElement.style.setProperty('--tabs-h', showTabs ? '72px' : '0px');
  }, [showTabs]);

  const dark = shownTheme(prefs) === 'dark';
  return (
    <div className="shell">
      <aside className="side" aria-label="Main">
        <div className="brand">
          <Logo size={36} />
          <div style={{ minWidth: 0 }}>
            <div>Payment Ledger</div>
            {device && (
              <div className="muted ellipsis" style={{ fontSize: 12, fontWeight: 400, fontFamily: 'inherit', marginTop: 2 }}>
                {device.device_name || 'This device'} · {device.role === 'recorder' ? 'Recorder' : 'Viewer'}
              </div>
            )}
          </div>
        </div>
        {TAB_ITEMS.slice(0, 3).map((t) => (
          <button key={t.tab} type="button" className={`nav${current === t.tab ? ' on' : ''}`} aria-current={current === t.tab ? 'page' : undefined} onClick={() => nav.tab(t.tab)}>
            <Icon name={t.icon} size="s" />
            {t.pc}
          </button>
        ))}
        <button type="button" className={`nav${route.name === 'sms' ? ' on' : ''}`} onClick={() => (route.name === 'sms' ? undefined : nav.go({ name: 'sms' }))}>
          <Icon name="sms" size="s" />
          SMS patterns
        </button>
        <button type="button" className={`nav${route.name === 'settings' ? ' on' : ''}`} aria-current={route.name === 'settings' ? 'page' : undefined} onClick={() => nav.tab('settings')}>
          <Icon name="sliders" size="s" />
          Settings
        </button>
        <div className="spacer" />
        <div className="seg" role="group" aria-label="Theme" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', margin: '0 4px' }}>
          <button type="button" aria-pressed={!dark} onClick={() => setPrefs({ theme: 'light' })}>
            <Icon name="sun" size="s" />
            Light
          </button>
          <button type="button" aria-pressed={dark} onClick={() => setPrefs({ theme: 'dark' })}>
            <Icon name="moon" size="s" />
            Dark
          </button>
        </div>
      </aside>

      <div className="main">
        <CurrentScreen key={JSON.stringify(route)} route={route} />
      </div>

      {showTabs && (
        <nav className="tabs" aria-label="Main">
          {TAB_ITEMS.map((t) => (
            <button
              key={t.tab}
              type="button"
              className={`tab${current === t.tab ? ' on' : ''}`}
              aria-current={current === t.tab ? 'page' : undefined}
              onClick={() => nav.tab(t.tab)}
            >
              <span className="tp">
                <Icon name={t.icon} />
              </span>
              {t.label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

export default function AppShell() {
  const prefs = usePrefs();
  const [setUp, setSetUp] = useState<boolean | null>(null);
  const [unlocked, setUnlocked] = useState(!prefs.lockHash);

  useEffect(() => {
    void isDeviceSetUp().then(setSetUp);
  }, []);

  // Lock again when the app comes back after being away for a minute.
  useEffect(() => {
    if (!prefs.lockHash) return;
    let hiddenAt = 0;
    const onVis = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 60_000) setUnlocked(false);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [prefs.lockHash]);

  if (setUp === null) return <div className="shell" />;
  if (!setUp) return <Welcome onDone={() => setSetUp(true)} />;
  if (prefs.lockHash && !unlocked) return <Lock onUnlock={() => setUnlocked(true)} />;
  return (
    <NavProvider>
      <ToastProvider>
        <Frame />
      </ToastProvider>
    </NavProvider>
  );
}
