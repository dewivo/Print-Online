import { useEffect, useMemo, useState } from 'react';
import { auth, invitesClient } from '@appdeploy/client';
import { api } from '@appdeploy/client';
import {
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileText,
  Home,
  LogOut,
  MapPin,
  Menu,
  Package,
  Plus,
  Printer,
  Settings,
  ShieldCheck,
  UploadCloud,
  User,
  X,
} from 'lucide-react';

type User = { userId: string; name?: string; email?: string };
type Order = {
  id: string;
  reference: string;
  userId: string;
  customerName: string;
  institution: string;
  location: string;
  printMode: string;
  copies: number;
  pages: string;
  paperSize: string;
  sides: string;
  notes: string;
  fileName: string;
  filePath: string;
  fileExpired?: boolean;
  fileDeletedAt?: string;
  fileUrl?: string | null;
  customerPhotoUrl?: string | null;
  phone?: string;
  customerEmail?: string;
  status: string;
  createdAt: string;
};
const institutions = [
  'Njala University - Torwama',
  'Njala University Bo Campus',
  'Every Nation College',
  'Other',
];
const statuses = [
  'Received',
  'Reviewing File',
  'Printing',
  'Ready',
  'Out for Delivery',
  'Completed',
];

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<any>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [staff, setStaff] = useState(false);
  const [role, setRole] = useState<string | null>(null);
  const [page, setPage] = useState('home');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [menu, setMenu] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [uploadLabel, setUploadLabel] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadPhase, setUploadPhase] = useState<'reading' | 'sending' | null>(null);
  const [institution, setInstitution] = useState(institutions[0]);
  const [customLocation, setCustomLocation] = useState('');
  const [mode, setMode] = useState('Black & white');
  const [copies, setCopies] = useState(1);
  const [pages, setPages] = useState('All pages');
  const [paperSize, setPaperSize] = useState('A4');
  const [sides, setSides] = useState('Single-sided');
  const [notes, setNotes] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [emailInvite, setEmailInvite] = useState('');
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);
  const [profilePhoto, setProfilePhoto] = useState<File | null>(null);
  const [profilePhotoPreview, setProfilePhotoPreview] = useState('');
  const [alertsEnabled, setAlertsEnabled] = useState(false);

  async function load(userNow: User) {
    try {
      const [p, o, r] = await Promise.all([
        api.get('/api/profile'),
        api.get('/api/orders'),
        api.get('/api/my-role'),
      ]);
      setProfile(p.data.profile || null);
      setProfilePhotoPreview(p.data.profilePhotoUrl || '');
      setName(p.data.profile?.name || userNow.name || '');
      setPhone(p.data.profile?.phone || '');
      if (p.data.profile?.institution) setInstitution(p.data.profile.institution);
      if (p.data.profile?.location) setCustomLocation(p.data.profile.location);
      setOrders(o.data.orders || []);
      setStaff(Boolean(r.data.isStaff));
      setRole(r.data.role || null);
    } catch (e: any) {
      setNotice(e?.message || 'Could not load your account. Please refresh.');
    }
  }

  useEffect(() => {
    let alive = true;
    auth
      .getUser()
      .then(async u => {
        if (!alive) return;
        setUser(u);
        if (u) {
          await load(u);
          const inviteCode = invitesClient.getPendingCode();
          if (inviteCode) {
            try {
              await api.post('/api/admin/join', { code: inviteCode });
              invitesClient.clearPendingCode();
              setNotice('The dedicated Good Choice Admin account is now active.');
              await load(u);
            } catch (inviteError: any) {
              setNotice(inviteError?.message || 'Admin invitation could not be accepted.');
            }
          }
        }
        setLoading(false);
      })
      .catch(() => {
        if (alive) {
          setNotice('Sign-in could not be restored. Please try again.');
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  const myOrders = useMemo(() => (staff ? orders : orders), [orders, staff]);
  async function refresh() {
    if (user) await load(user);
  }

  async function signIn() {
    setBusy(true);
    try {
      await auth.signInWithRedirect();
    } catch (e: any) {
      setNotice(e?.message || 'Sign-in could not start. Please try again.');
      setBusy(false);
    }
  }
  async function signOut() {
    await auth.signOut();
    setUser(null);
    setProfile(null);
    setOrders([]);
    setPage('home');
  }

  function readFileWithProgress(currentFile: File, onProgress: (percent: number) => void) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onprogress = event => { if (event.lengthComputable) onProgress(Math.min(100, Math.round(event.loaded / event.total * 100))); };
      reader.onload = () => { onProgress(100); resolve(String(reader.result)); };
      reader.onerror = () => reject(new Error('File could not be read: ' + currentFile.name));
      reader.readAsDataURL(currentFile);
    });
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setUploadLabel(profilePhoto ? 'Preparing profile photo…' : 'Saving your profile…');
    setUploadProgress(0);
    setUploadPhase(profilePhoto ? 'reading' : null);
    try {
      let photoData: string | undefined;
      if (profilePhoto) {
        photoData = await readFileWithProgress(profilePhoto, setUploadProgress);
        setUploadPhase('sending');
        setUploadLabel('Sending profile photo securely…');
      }
      const saved = await api.put('/api/profile', {
        name, phone, institution, location: customLocation,
        photoData, photoType: profilePhoto?.type,
      });
      setProfilePhoto(null);
      setProfilePhotoPreview(saved.data.profilePhotoUrl || '');
      setUploadLabel('');
      setNotice('Your profile has been saved.');
      await refresh();
    } catch (e: any) {
      setNotice(e?.message || 'Could not save profile.');
    } finally {
      setBusy(false);
      setUploadLabel('');
      setUploadProgress(0);
      setUploadPhase(null);
    }
  }

  async function submitOrder(e: React.FormEvent) {
    e.preventDefault();
    if (files.length === 0) {
      setNotice('Please attach at least one document you want printed.');
      return;
    }
    if (!profile?.userId || !profile?.name?.trim() || !profile?.phone?.trim()) {
      setNotice('Please complete and save your profile once before placing your first order.');
      setPage('profile');
      return;
    }
    setBusy(true);
    const completedReferences: string[] = [];
    try {
      for (let index = 0; index < files.length; index += 1) {
        const currentFile = files[index];
        setUploadLabel('Preparing document ' + (index + 1) + ' of ' + files.length + ': ' + currentFile.name);
        setUploadProgress(0);
        setUploadPhase('reading');
        const dataUrl = await readFileWithProgress(currentFile, setUploadProgress);
        setUploadPhase('sending');
        setUploadLabel('Sending document ' + (index + 1) + ' of ' + files.length + ' to Good Choice…');
        const result = await api.post('/api/orders', {
          fileName: currentFile.name,
          fileData: dataUrl,
          fileType: currentFile.type || 'application/octet-stream',
          institution,
          location: customLocation || institution,
          printMode: mode,
          copies,
          pages,
          paperSize,
          sides,
          notes,
        });
        completedReferences.push(result.data.order.reference);
      }
      setNotice(completedReferences.length + ' document' + (completedReferences.length === 1 ? '' : 's') + ' submitted successfully. Order reference' + (completedReferences.length === 1 ? ': ' : 's: ') + completedReferences.join(', '));
      setFiles([]);
      setNotes('');
      setPage('orders');
      await refresh();
    } catch (e: any) {
      setNotice(
        e?.message || 'Order could not be submitted. Please try again.'
      );
    } finally {
      setBusy(false);
      setUploadLabel('');
      setUploadProgress(0);
      setUploadPhase(null);
    }
  }

  async function updateStatus(order: Order, status: string) {
    setBusy(true);
    try {
      await api.put('/api/admin/orders/' + order.id, { status });
      setNotice('Order status updated.');
      await refresh();
    } catch (e: any) {
      setNotice(e?.message || 'Status could not be updated.');
    } finally {
      setBusy(false);
    }
  }
  async function enableStaffAlerts() {
    setBusy(true);
    try {
      const { notifications } = await import('@appdeploy/client');
      await notifications.subscribe();
      await api.post('/api/admin/notifications/subscribe', {});
      setAlertsEnabled(true);
      setNotice('New-order push notifications are enabled on this device.');
    } catch (e: any) {
      setNotice(e?.message || 'Could not enable order notifications.');
    } finally {
      setBusy(false);
    }
  }

  async function inviteAdminAccount() {
    setBusy(true);
    try {
      const r = await api.post('/api/admin/invite', {});
      setNotice(
        r.data.emailed
          ? 'Admin invitation sent to ' + r.data.email + '. Ask the admin to open the invitation and sign in with that exact email.'
          : 'Invitation created for ' + r.data.email + ': ' + r.data.joinUrl
      );
    } catch (e: any) {
      setNotice(e?.message || 'Admin invitation could not be sent.');
    } finally {
      setBusy(false);
    }
  }

  async function notifyCustomer(order: Order) {
    setBusy(true);
    try {
      await api.post('/api/admin/orders/' + order.id + '/notify', {});
      setNotice('Progress update sent to the customer account where email or push delivery is available.');
    } catch (e: any) {
      setNotice(e?.message || 'Customer could not be notified.');
    } finally {
      setBusy(false);
    }
  }

  if (loading)
    return (
      <div className="loading">
        <div className="spinner" />
        <p>Loading Good Choice Stationery…</p>
      </div>
    );
  if (!user)
    return (
      <main className="auth-shell">
        <div className="auth-card">
          <img className="brand-logo auth-logo" src="/resources/good-choice-logo.png" alt="Good Choice Printing and Stationery" />
          <p className="eyebrow">GOOD CHOICE STATIONERY</p>
          <h1>Your printing, made simple.</h1>
          <p className="muted">
            Upload your documents, choose your printing preferences and follow
            every order from your phone.
          </p>
          <button className="primary wide" onClick={signIn} disabled={busy}>
            Sign in or create account <ChevronRight size={18} />
          </button>
          <div className="auth-note">
            <ShieldCheck size={16} /> Secure account access
          </div>
          <p className="small muted">
            By continuing, you agree to use this service responsibly and only
            upload documents you are authorised to print.
          </p>
        </div>
      </main>
    );

  const nav = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'new', label: 'New order', icon: Plus },
    { id: 'orders', label: 'My orders', icon: Package },
    { id: 'profile', label: 'My profile', icon: User },
  ];
  const isDedicatedAdmin = role === 'admin' && (user.email || '').toLowerCase() === 'dewivo.org@gmail.com';
  if (isDedicatedAdmin) nav.push({ id: 'admin', label: 'Admin Desk', icon: ShieldCheck });
  return (
    <div className="app-layout">
      <header className="topbar">
        <button className="icon-btn mobile-menu" onClick={() => setMenu(!menu)}>
          <Menu />
        </button>
        <div className="brand">
          <img className="brand-logo header-logo" src="/resources/good-choice-logo.png" alt="Good Choice Printing and Stationery" />
          <div>
            <strong>Good Choice Stationery</strong>
            <small>Print Online</small>
          </div>
        </div>
        <div className="top-actions">
          <span className="user-chip">
            <User size={15} />
            {user.name || user.email || 'Student'}
          </span>
          <button className="icon-btn" title="Sign out" onClick={signOut}>
            <LogOut size={18} />
          </button>
        </div>
      </header>
      <div className="body-layout">
        <aside className={menu ? 'sidebar open' : 'sidebar'}>
          <div className="side-label">MENU</div>
          {nav.map(n => (
            <button
              key={n.id}
              className={page === n.id ? 'nav-item active' : 'nav-item'}
              onClick={() => {
                setPage(n.id);
                setMenu(false);
                setNotice('');
              }}
            >
              <n.icon size={18} />
              {n.label}
            </button>
          ))}
          <div className="sidebar-help">
            <strong>Need help?</strong>
            <p>Talk to our team about your print order.</p>
            <a
              href="https://wa.me/23278464619"
              target="_blank"
              rel="noreferrer"
            >
              WhatsApp support ↗
            </a>
          </div>
        </aside>
        <nav className="mobile-bottom-nav" aria-label="Main navigation">
          {nav.filter(item => item.id !== 'admin').map(item => (
            <button
              key={item.id}
              type="button"
              className={page === item.id ? 'mobile-nav-item active' : 'mobile-nav-item'}
              onClick={() => {
                setPage(item.id);
                setMenu(false);
                setNotice('');
              }}
              aria-current={page === item.id ? 'page' : undefined}
            >
              <item.icon size={19} strokeWidth={page === item.id ? 2.5 : 2} />
              <span>{item.id === 'new' ? 'New order' : item.id === 'orders' ? 'My orders' : item.id === 'profile' ? 'Profile' : 'Home'}</span>
            </button>
          ))}
        </nav>
        <main className="content">
          {notice && (
            <div className="notice">
              <CheckCircle2 size={17} />
              <span>{notice}</span>
              <button onClick={() => setNotice('')}>
                <X size={16} />
              </button>
            </div>
          )}
          {page === 'home' && (
            <>
              <div className="welcome">
                <div>
                  <p className="eyebrow">WELCOME BACK</p>
                  <h1>
                    Hello
                    {profile?.name ? ', ' + profile.name.split(' ')[0] : ''} 👋
                  </h1>
                  <p className="muted">Ready to get your documents printed?</p>
                </div>
                <button className="primary" onClick={() => setPage('new')}>
                  <Plus size={18} /> Place an order
                </button>
              </div>
              <div className="hero">
                <div>
                  <span className="hero-tag">PRINT WITHOUT THE QUEUE</span>
                  <h2>
                    Your printing,
                    <br />
                    just a few taps away.
                  </h2>
                  <p>
                    Upload your file, choose your preferences and track your
                    order progress.
                  </p>
                  <button className="light-btn" onClick={() => setPage('new')}>
                    Start a print order <ChevronRight size={17} />
                  </button>
                </div>
                <div className="hero-art">
                  <div className="paper">
                    <FileText size={56} />
                    <span>DOCUMENT.pdf</span>
                    <i />
                  </div>
                  <div className="print-bubble">
                    <Printer size={22} />
                    <span>Ready to print</span>
                  </div>
                </div>
              </div>
              <section className="service-overview" aria-label="Our services">
                <div className="service-overview-heading">
                  <span className="eyebrow">MADE FOR STUDENTS</span>
                  <h2>Everything you need, in one place</h2>
                </div>
                <div className="service-overview-grid">
                  <div className="service-tile">
                    <span className="service-tile-icon"><FileText size={19} /></span>
                    <strong>Document printing</strong>
                    <small>Upload PDFs, Word files and images.</small>
                  </div>
                  <div className="service-tile">
                    <span className="service-tile-icon"><Printer size={19} /></span>
                    <strong>B/W and colour</strong>
                    <small>Choose the print style you need.</small>
                  </div>
                  <div className="service-tile">
                    <span className="service-tile-icon"><Package size={19} /></span>
                    <strong>Campus delivery</strong>
                    <small>Arrange delivery or collection.</small>
                  </div>
                </div>
                <div className="delivery-schedule">
                  <div>
                    <strong>Campus delivery shifts</strong>
                    <span>Choose a convenient time when arranging your order.</span>
                  </div>
                  <div className="delivery-times">
                    <span>10:00 AM</span>
                    <span>12:00 PM</span>
                    <span>2:00 PM</span>
                  </div>
                </div>
              </section>
              <div className="section-heading">
                <div>
                  <h2>Recent orders</h2>
                  <p className="muted">
                    Keep an eye on your latest print jobs.
                  </p>
                </div>
                <button className="text-btn" onClick={() => setPage('orders')}>
                  View all <ChevronRight size={16} />
                </button>
              </div>
              <div className="order-list">
                {myOrders.slice(0, 3).map(o => (
                  <OrderCard
                    key={o.id}
                    order={o}
                    onOpen={() => {
                      setActiveOrder(o);
                      setPage('orders');
                    }}
                  />
                ))}
                {myOrders.length === 0 && (
                  <div className="empty">
                    <Package size={28} />
                    <strong>No orders yet</strong>
                    <p>Your submitted print orders will appear here.</p>
                    <button className="text-btn" onClick={() => setPage('new')}>
                      Create your first order
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
          {page === 'new' && (
            <>
              <div className="page-head">
                <p className="eyebrow">PRINT REQUEST</p>
                <h1>Place a new order</h1>
                <p className="muted">
                  Tell us how you want your document printed.
                </p>
              </div>
              <form className="form-card" onSubmit={submitOrder}>
                <div className="form-section">
                  <h3>01 · Where should we send it?</h3>
                  <label>
                    College or university
                    <select
                      value={institution}
                      onChange={e => setInstitution(e.target.value)}
                    >
                      {institutions.map(x => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Delivery or collection location
                    <input
                      value={customLocation}
                      onChange={e => setCustomLocation(e.target.value)}
                      placeholder={
                        institution === 'Other'
                          ? 'Enter your full address'
                          : 'Campus, department, landmark or another address'
                      }
                    />
                  </label>
                  <p className="hint">
                    <MapPin size={14} /> Choose your campus or enter a different
                    delivery location.
                  </p>
                </div>
                <div className="form-section">
                  <h3>02 · Printing preferences</h3>
                  <div className="choice-grid">
                    <button
                      type="button"
                      className={
                        mode === 'Black & white' ? 'choice selected' : 'choice'
                      }
                      onClick={() => setMode('Black & white')}
                    >
                      <span className="choice-icon mono">B/W</span>
                      <strong>Black & white</strong>
                      <small>Standard document printing</small>
                    </button>
                    <button
                      type="button"
                      className={
                        mode === 'Colour' ? 'choice selected' : 'choice'
                      }
                      onClick={() => setMode('Colour')}
                    >
                      <span className="choice-icon colour">CMYK</span>
                      <strong>Colour</strong>
                      <small>Full-colour printing</small>
                    </button>
                  </div>
                  <div className="field-grid">
                    <label>
                      Number of copies
                      <input
                        type="number"
                        min="1"
                        max="500"
                        value={copies}
                        onChange={e =>
                          setCopies(Math.max(1, Number(e.target.value)))
                        }
                      />
                    </label>
                    <label>
                      Pages to print
                      <select
                        value={pages}
                        onChange={e => setPages(e.target.value)}
                      >
                        <option>All pages</option>
                        <option>Specify page range (add in notes)</option>
                      </select>
                    </label>
                    <label>
                      Paper size
                      <select
                        value={paperSize}
                        onChange={e => setPaperSize(e.target.value)}
                      >
                        <option>A4</option>
                        <option>A3</option>
                        <option>Letter</option>
                      </select>
                    </label>
                    <label>
                      Print sides
                      <select
                        value={sides}
                        onChange={e => setSides(e.target.value)}
                      >
                        <option>Single-sided</option>
                        <option>Double-sided</option>
                      </select>
                    </label>
                  </div>
                </div>
                <div className="form-section">
                  <h3>03 · Upload your document</h3>
                  <label className="upload-box">
                    <UploadCloud size={28} />
                    <strong>Add one or more documents</strong>
                    <span>PDF, Word or image files · maximum 8 MB per file</span>
                    <span className="upload-add-hint">Choose files, then add more documents whenever needed.</span>
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                      onChange={e => {
                        const selected = Array.from(e.target.files || []);
                        const valid = selected.filter(f => f.size <= 8 * 1024 * 1024);
                        if (valid.length !== selected.length) setNotice('Each document must be 8 MB or smaller. Oversized files were not added.');
                        setFiles(previous => [...previous, ...valid.filter(f => !previous.some(p => p.name === f.name && p.size === f.size && p.lastModified === f.lastModified))]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {files.length > 0 && <div className="selected-files">
                    <div className="selected-files-heading"><strong>{files.length} document{files.length === 1 ? '' : 's'} selected</strong><button type="button" className="text-btn" onClick={() => setFiles([])} disabled={busy}>Remove all</button></div>
                    {files.map((selected, index) => <div className="selected-file" key={selected.name + selected.size + selected.lastModified}>
                      <FileText size={17} />
                      <span><strong>{selected.name}</strong><small>{(selected.size / 1024 / 1024).toFixed(2)} MB</small></span>
                      <button type="button" className="remove-file" aria-label={'Remove ' + selected.name} onClick={() => setFiles(previous => previous.filter((_, i) => i !== index))} disabled={busy}><X size={16} /></button>
                    </div>)}
                  </div>}
                  {busy && uploadLabel && <div className="upload-progress" role="status" aria-live="polite"><div className="upload-progress-copy"><span>{uploadLabel}</span>{uploadPhase === 'reading' && <strong>{uploadProgress}%</strong>}</div><div className={'upload-progress-track ' + (uploadPhase === 'sending' ? 'is-indeterminate' : '')}><i style={uploadPhase === 'reading' ? { width: uploadProgress + '%' } : undefined} /></div><small>{uploadPhase === 'reading' ? 'File preparation progress' : uploadPhase === 'sending' ? 'Transferring and saving the file. Please keep this page open.' : 'Please wait…'}</small></div>}
                  <label>
                    Special instructions{' '}
                    <textarea
                      value={notes}
                      onChange={e => setNotes(e.target.value)}
                      placeholder="Stapling, page range, binding or other instructions…"
                    />
                  </label>
                </div>
                <div className="form-footer">
                  <p className="hint">
                    Our team will review your file and confirm the price before
                    printing. Price will be confirmed by our team.
                  </p>
                  <button className="primary" disabled={busy}>
                    {busy ? 'Submitting…' : 'Submit print order'}{' '}
                    <ChevronRight size={18} />
                  </button>
                </div>
              </form>
            </>
          )}
          {page === 'orders' && (
            <>
              <div className="page-head">
                <p className="eyebrow">ORDER HISTORY</p>
                <h1>My orders</h1>
                <p className="muted">
                  Track the progress of your print requests.
                </p>
              </div>
              {activeOrder && (
                <div className="detail-card">
                  <button
                    className="close-detail"
                    onClick={() => setActiveOrder(null)}
                  >
                    <X size={17} />
                  </button>
                  <p className="eyebrow">ORDER {activeOrder.reference}</p>
                  <h2>{activeOrder.fileName}</h2>
                  <p>
                    {activeOrder.printMode} · {activeOrder.copies} copies ·{' '}
                    {activeOrder.paperSize}
                  </p>
                  <div className="progress">
                    {statuses.map((s, i) => (
                      <div
                        className={
                          statuses.indexOf(activeOrder.status) >= i
                            ? 'step done'
                            : 'step'
                        }
                        key={s}
                      >
                        <span />
                        {s}
                      </div>
                    ))}
                  </div>
                  <p className="muted small">
                    Location: {activeOrder.location}
                  </p>
                </div>
              )}
              <div className="order-list">
                {myOrders.map(o => (
                  <OrderCard
                    key={o.id}
                    order={o}
                    onOpen={() => setActiveOrder(o)}
                  />
                ))}
                {myOrders.length === 0 && (
                  <div className="empty">
                    <Package size={28} />
                    <strong>No orders to show</strong>
                    <p>Your orders will be listed here once submitted.</p>
                  </div>
                )}
              </div>
            </>
          )}
          {page === 'profile' && (
            <>
              <div className="page-head">
                <p className="eyebrow">YOUR DETAILS</p>
                <h1>My profile</h1>
                <p className="muted">
                  Keep your contact and delivery details up to date.
                </p>
              </div>
              <form className="form-card narrow" onSubmit={saveProfile}>
                <div className="profile-photo-editor">
                  <div className="profile-photo large">
                    {profilePhotoPreview ? <img src={profilePhotoPreview} alt="Your profile" /> : <User size={28} />}
                  </div>
                  <label className="photo-picker">
                    Profile photograph (optional)
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
                      const selected = e.target.files?.[0] || null;
                      if (selected && selected.size > 4 * 1024 * 1024) {
                        setNotice('Please choose a profile photo smaller than 4 MB.');
                        e.target.value = '';
                        return;
                      }
                      setProfilePhoto(selected);
                      if (selected) setProfilePhotoPreview(URL.createObjectURL(selected));
                    }} />
                    <small>JPG, PNG or WebP · maximum 4 MB</small>
                  </label>
                </div>
                <label>
                  Full name
                  <input
                    required
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="Your full name"
                  />
                </label>
                <label>
                  Account email
                  <input disabled value={user.email || ''} />
                </label>
                <label>
                  WhatsApp number
                  <input
                    required
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    placeholder="+232…"
                  />
                </label>
                <label>
                  College or university
                  <select
                    value={institution}
                    onChange={e => setInstitution(e.target.value)}
                  >
                    {institutions.map(x => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Delivery location or personal address
                  <input
                    value={customLocation}
                    onChange={e => setCustomLocation(e.target.value)}
                    placeholder="Campus, department, landmark or address"
                  />
                </label>
                {busy && uploadLabel && <div className="upload-progress" role="status" aria-live="polite"><div className="upload-progress-copy"><span>{uploadLabel}</span>{uploadPhase === 'reading' && <strong>{uploadProgress}%</strong>}</div><div className={'upload-progress-track ' + (uploadPhase === 'sending' ? 'is-indeterminate' : '')}><i style={uploadPhase === 'reading' ? { width: uploadProgress + '%' } : undefined} /></div><small>{uploadPhase === 'reading' ? 'File preparation progress' : uploadPhase === 'sending' ? 'Transferring and saving the file. Please keep this page open.' : 'Please wait…'}</small></div>}
                <button className="primary" disabled={busy}>
                  {busy ? 'Saving profile…' : 'Save profile'}
                </button>
              </form>

            </>
          )}
          {page === 'admin' && isDedicatedAdmin && (
            <>
              <div className="page-head">
                <p className="eyebrow">GOOD CHOICE ADMINISTRATION</p>
                <h1>Admin Desk</h1>
                <p className="muted">
                  Review received documents, customer details, submission times and send progress updates.
                </p>
              </div>
              <div className="stats">
                <div>
                  <span>Total orders</span>
                  <strong>{orders.length}</strong>
                </div>
                <div>
                  <span>In progress</span>
                  <strong>
                    {
                      orders.filter(
                        o => !['Completed', 'Ready'].includes(o.status)
                      ).length
                    }
                  </strong>
                </div>
                <div>
                  <span>Ready</span>
                  <strong>
                    {orders.filter(o => o.status === 'Ready').length}
                  </strong>
                </div>
              </div>
              <div className="admin-toolbar">
                <div>
                  <strong>New-order alerts</strong>
                  <p className="muted small">Receive a push alert when a customer submits a print job.</p>
                </div>
                <button type="button" className="secondary" onClick={enableStaffAlerts} disabled={busy || alertsEnabled}>
                  {alertsEnabled ? 'Alerts enabled' : 'Enable alerts'}
                </button>
              </div>
              <div className="order-list">
                {orders.map(o => (
                  <div className="admin-order" key={o.id}>
                    <div className="admin-order-main">
                      <div className="admin-customer">
                        <div className="profile-photo">
                          {o.customerPhotoUrl ? <img src={o.customerPhotoUrl} alt={o.customerName + ' profile'} /> : <User size={18} />}
                        </div>
                        <div>
                          <strong>{o.customerName}</strong>
                          <p>{o.phone} · {o.institution}</p>
                        </div>
                      </div>
                      <strong>{o.reference} · {o.fileName}</strong>
                      <p>{o.location} · {o.customerEmail}</p>
                      <small>{o.printMode} · {o.copies} copies · {o.paperSize} · {o.sides} · {o.pages}</small>
                      <small>Received: {new Date(o.createdAt).toLocaleString('en-GB', { timeZone: 'Africa/Freetown', dateStyle: 'medium', timeStyle: 'short' })} (Sierra Leone time)</small>
                      {o.notes && <p className="admin-notes">Instructions: {o.notes}</p>}
                      {o.fileExpired ? <p className="admin-notes">Document file deleted after the 7-day retention period. Order details are retained.</p> : o.fileUrl ? <a href={o.fileUrl} target="_blank" rel="noreferrer">Preview / download uploaded document ↗</a> : <span className="muted small">Document download link unavailable</span>}
                      {o.phone && <a className="whatsapp-link" href={'https://wa.me/' + o.phone.replace(/\D/g, '') + '?text=' + encodeURIComponent('Hello ' + o.customerName + ', regarding print order ' + o.reference + ' (' + o.fileName + '). Good Choice Stationery.') } target="_blank" rel="noreferrer">Message customer on WhatsApp ↗</a>}
                    </div>
                    <div className="admin-status-actions">
                      <label>
                        Order progress
                        <select
                          value={o.status}
                          onChange={e => updateStatus(o, e.target.value)}
                        >
                          {statuses.map(s => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </label>
                      {isDedicatedAdmin && <button type="button" className="secondary" onClick={() => notifyCustomer(o)} disabled={busy}>
                        Notify customer
                      </button>}
                    </div>
                  </div>
                ))}
              </div>
<div className="admin-account-note">
                <div className="admin-account-icon"><ShieldCheck size={19} /></div>
                <div><strong>Dedicated administrator account</strong><span>Restricted access · dewivo.org@gmail.com</span></div>
                <span className="admin-account-state">Authorised</span>
              </div>
            </>
          )}
          <footer>
            <strong>Good Choice Stationery</strong>
            <span>Iftoni Garage, Freetown Highway, Bo City</span>
            <span>WhatsApp: +232 78 464 619 · abubakarmdaboh0@gmail.com</span>
          </footer>
        </main>
      </div>
    </div>
  );
}

function OrderCard({ order, onOpen }: { order: Order; onOpen: () => void }) {
  return (
    <button className="order-card" onClick={onOpen}>
      <div className="file-icon">
        <FileText size={22} />
      </div>
      <div className="order-info">
        <strong>{order.fileName}</strong>
        <span>
          {order.reference} · {new Date(order.createdAt).toLocaleDateString()}
        </span>
      </div>
      <span
        className={
          'status status-' + order.status.toLowerCase().replaceAll(' ', '-')
        }
      >
        {order.status}
      </span>
      <ChevronRight size={17} />
    </button>
  );
}
export default App;
