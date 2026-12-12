import React, { FormEvent, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiRequest, formatDate, formatMoment, initials } from './api';
import { useAuth } from './auth';

const STATUSES = ['present', 'absent', 'late', 'excused'];
type AttendanceStatus = typeof STATUSES[number];
type Outcome = 'approved' | 'rejected';

interface Classroom { id: number; name: string; }
interface Student { id: number; name: string; rollNumber: string; }
interface Attendance {
  id: number;
  schoolId: number;
  classroomId: number;
  studentId: number;
  attendanceDate: string;
  status: AttendanceStatus;
  submitted: boolean;
  version: number;
  updatedAt: string;
  student?: Student;
  classroom?: Classroom;
}
interface Person { id: number; name: string; email?: string; role?: string; }
interface Decision { decidedAt: string; outcome: Outcome; decider: Person; }
interface CorrectionRow {
  id: number;
  schoolId: number;
  classroomId: number;
  attendanceId: number;
  requestedBy: number;
  requestedAt: string;
  originalStatus: AttendanceStatus;
  proposedStatus: AttendanceStatus;
  originalVersion: number;
  reason: string;
  state: 'pending' | Outcome;
  attendance: Attendance;
  student: Student;
  classroom: Classroom;
  requester: Person;
  decision: Decision | null;
}
interface TeacherDashboard {
  classes: Classroom[];
  rows: Array<{ attendance: Attendance; student: Student; classroom: Classroom; pendingId: number | null }>;
  total: number;
  pending: number;
  completed: number;
  history: CorrectionRow[];
}
interface PrincipalDashboard { queue: CorrectionRow[]; history: CorrectionRow[]; approved: number; rejected: number; }

function StatusBadge({ value }: { value: string }) {
  return <span className={`status status-${value}`}><i aria-hidden="true" />{value.charAt(0).toUpperCase() + value.slice(1)}</span>;
}

function Compare({ original, proposed }: { original: string; proposed: string }) {
  return <div className="compare"><StatusBadge value={original} /><span className="compare-arrow" aria-label="changes to">→</span><StatusBadge value={proposed} /></div>;
}

function Metric({ label, value, description, tone = '' }: { label: string; value: number; description: string; tone?: string }) {
  return <div className={`metric ${tone}`}><span>{label}</span><strong>{value}</strong><small>{description}</small></div>;
}

function Empty({ heading, text }: { heading: string; text: string }) {
  return <div className="empty"><span className="empty-icon" aria-hidden="true">✓</span><h3>{heading}</h3><p>{text}</p></div>;
}

function Brand({ light = false }: { light?: boolean }) {
  return <Link to="/" className={`brand ${light ? 'light' : ''}`} aria-label="Register home">
    <span className="brand-mark" aria-hidden="true">R<span>.</span></span>
    <span>register<span className="brand-dot">.</span><small>School attendance</small></span>
  </Link>;
}

function HistoryTable({ rows, principal = false }: { rows: CorrectionRow[]; principal?: boolean }) {
  if (!rows.length) return <Empty heading="No records yet" text="Correction requests and their outcomes will appear here." />;
  return <div className="table-wrap"><table className="data-table"><caption className="sr-only">Correction request history</caption>
    <thead><tr><th>Student / date</th><th>Requested change</th><th>Requested by</th><th>Outcome</th><th>Decision record</th>{principal && <th><span className="sr-only">Details</span></th>}</tr></thead>
    <tbody>{rows.map((row) => <tr key={row.id}>
      <td data-label="Student / date"><strong>{row.student.name}</strong><small>{row.classroom.name} · {formatDate(row.attendance.attendanceDate)}</small></td>
      <td data-label="Requested change"><Compare original={row.originalStatus} proposed={row.proposedStatus} /></td>
      <td data-label="Requested by">{row.requester.name}<small>{formatMoment(row.requestedAt)}</small></td>
      <td data-label="Outcome"><StatusBadge value={row.state} /></td>
      <td data-label="Decision record">{row.decision ? <>{row.decision.decider.name}<small>{formatMoment(row.decision.decidedAt)}</small></> : <small>Awaiting principal</small>}</td>
      {principal && <td data-label="Details"><Link className="text-link" to={`/principal/requests/${row.id}`}>View record <span aria-hidden="true">→</span></Link></td>}
    </tr>)}</tbody>
  </table></div>;
}

function AppShell({ children, active }: { children: React.ReactNode; active: 'attendance' | 'queue' }) {
  const { user, school, logout } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const signOut = async () => {
    setSigningOut(true);
    try { await logout(); navigate('/login', { replace: true }); }
    catch { setSigningOut(false); }
  };
  if (!user || !school) return null;
  return <>
    <a href="#main" className="skip-link">Skip to content</a>
    <header className="topbar">
      <Brand />
      <div className="school-context"><span className="context-icon" aria-hidden="true">▦</span><span><strong>{school.name}</strong><small>School workspace</small></span></div>
      <div className="profile"><div className="avatar" aria-hidden="true">{initials(user.name)}</div><div className="profile-text"><strong>{user.name}</strong><small>{user.role.charAt(0).toUpperCase() + user.role.slice(1)}</small></div>
        <button className="button quiet small" type="button" onClick={signOut} disabled={signingOut}>{signingOut ? 'Signing out…' : 'Sign out'}</button>
      </div>
    </header>
    <div className="app-layout">
      <aside className="sidebar"><span className="nav-label">WORKSPACE</span><nav aria-label="Main navigation">
        {user.role === 'teacher' ? <>
          <Link className={`nav-item ${active === 'attendance' ? 'selected' : ''}`} to="/teacher"><span aria-hidden="true">▤</span> Attendance register</Link>
          <Link className="nav-item" to="/teacher#my-requests"><span aria-hidden="true">↺</span> My requests</Link>
        </> : <>
          <Link className={`nav-item ${active === 'queue' ? 'selected' : ''}`} to="/principal"><span aria-hidden="true">▤</span> Review queue</Link>
          <Link className="nav-item" to="/principal#decision-history"><span aria-hidden="true">↺</span> Decision history</Link>
        </>}
      </nav>
      <div className="sidebar-note"><span className="note-symbol" aria-hidden="true">◇</span><strong>Private workspace</strong><p>Records are restricted to your school and assigned permissions.</p></div>
      <div className="sidebar-bottom">REGISTER / DEMO ERP</div></aside>
      <main id="main" className="main-content">{children}<footer className="footer">Register · Attendance correction workspace <span>Fictional assessment data</span></footer></main>
    </div>
  </>;
}

function AuthGate({ role, children }: { role?: 'teacher' | 'principal'; children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="loading-screen">Loading your workspace…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (role && user.role !== role) return <Navigate to={user.role === 'teacher' ? '/teacher' : '/principal'} replace />;
  return <>{children}</>;
}

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <div className="loading-screen">Loading your workspace…</div>;
  return <Navigate to={user ? (user.role === 'teacher' ? '/teacher' : '/principal') : '/login'} replace />;
}

function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  if (user) return <Navigate to={user.role === 'teacher' ? '/teacher' : '/principal'} replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(''); setSubmitting(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally { setSubmitting(false); }
  };

  return <main className="public-main" id="main"><a href="#main" className="skip-link">Skip to content</a><div className="login-layout">
    <section className="login-story"><Brand light /><div className="login-story-content"><span className="eyebrow light-eyebrow">THE SCHOOL WORKSPACE</span><h1>Every record.<br />Made right.</h1><p>A clear, accountable way to correct attendance. Teachers request changes. Principals review them. Every decision is recorded.</p><div className="story-flow"><span>01 <b>Request</b></span><span>02 <b>Review</b></span><span>03 <b>Resolve</b></span></div></div><span className="login-story-footer">Multi-school ERP · Attendance corrections</span></section>
    <section className="login-panel"><div className="login-card"><span className="eyebrow">SECURE WORKSPACE</span><h2>Welcome back.</h2><p className="muted">Sign in to your school account to continue.</p>
      {error && <div className="alert danger" role="alert">{error}</div>}
      <form className="form-stack" onSubmit={submit}>
        <label htmlFor="email">Email address</label><input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@school.example" autoComplete="username" maxLength={254} required />
        <label htmlFor="password">Password</label><input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" maxLength={1024} required placeholder="Enter your password" />
        <button className="button primary full" type="submit" disabled={submitting}>{submitting ? 'Signing in…' : <>Sign in <span aria-hidden="true">→</span></>}</button>
      </form>
      <details className="demo-box" open><summary>Demo accounts <span>Fictional data</span></summary><p>All six accounts use the password <code>DemoSchool2026!</code></p>
        <div className="demo-school"><strong>Willowbrook Academy</strong><small>Teacher · Year 7A</small><code>teacher@willow.example</code><small>Teacher · Year 7B</small><code>teacher2@willow.example</code><small>Principal</small><code>principal@willow.example</code></div>
        <div className="demo-school"><strong>Cedar Grove School</strong><small>Teacher · Year 7A</small><code>teacher@cedar.example</code><small>Teacher · Year 7B</small><code>teacher2@cedar.example</code><small>Principal</small><code>principal@cedar.example</code></div>
      </details><p className="login-caption">Your school. Your records. Your permissions.</p>
    </div></section>
  </div></main>;
}

function Flash({ message }: { message: string }) {
  if (!message) return null;
  return <div className="alert success" role="status"><span aria-hidden="true">✓</span><div><strong>Done.</strong> {message}</div></div>;
}

function TeacherPage() {
  const location = useLocation();
  const [data, setData] = useState<TeacherDashboard | null>(null);
  const [classroom, setClassroom] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const flash = (location.state as { flash?: string } | null)?.flash ?? '';

  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    const params = new URLSearchParams();
    if (classroom) params.set('classroom', classroom);
    if (status) params.set('status', status);
    apiRequest<TeacherDashboard>(`/teacher/dashboard${params.size ? `?${params.toString()}` : ''}`)
      .then((result) => { if (active) setData(result); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Unable to load attendance.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [classroom, status]);

  return <AppShell active="attendance"><>
    <Flash message={flash} />
    <div className="breadcrumb">Workspace <span>/</span> Teacher</div>
    <div className="page-heading"><div><span className="eyebrow">TEACHER WORKSPACE</span><h1>Attendance register</h1><p>Review submitted entries and request corrections for your assigned classes.</p></div>{data && <span className="workspace-tag"><i /> {data.classes.length} assigned {data.classes.length === 1 ? 'class' : 'classes'}</span>}</div>
    {data && <div className="metrics"><Metric label="Submitted entries" value={data.total} description="In your assigned classes" /><Metric label="My pending requests" value={data.pending} description="Waiting for a principal" tone="amber" /><Metric label="Decided requests" value={data.completed} description="Approved or rejected" tone="green" /></div>}
    <section className="panel" aria-labelledby="register-heading"><div className="panel-heading"><div><h2 id="register-heading">Submitted attendance</h2><p>Changes require a principal's approval.</p></div><span className="count">{data?.rows.length ?? 0} entries</span></div>
      <form className="filters" onSubmit={(e) => e.preventDefault()}><div><label htmlFor="classroom">Class</label><select id="classroom" value={classroom} onChange={(e) => setClassroom(e.target.value)}><option value="">All assigned classes</option>{data?.classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
        <div><label htmlFor="status">Attendance status</label><select id="status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{STATUSES.map((item) => <option key={item} value={item}>{item.charAt(0).toUpperCase() + item.slice(1)}</option>)}</select></div>
        <button className="button secondary" type="button" onClick={() => { setClassroom(''); setStatus(''); }}>Reset filters</button>
      </form>
      {error && <div className="alert danger" role="alert">{error}</div>}
      {loading ? <div className="empty">Loading attendance…</div> : data?.rows.length ? <div className="table-wrap"><table className="data-table"><caption className="sr-only">Submitted attendance entries</caption><thead><tr><th>Student</th><th>Class</th><th>Date</th><th>Current status</th><th>Correction</th></tr></thead><tbody>
        {data.rows.map((row) => <tr key={row.attendance.id}><td data-label="Student"><strong>{row.student.name}</strong><small>{row.student.rollNumber}</small></td><td data-label="Class">{row.classroom.name}</td><td data-label="Date">{formatDate(row.attendance.attendanceDate)}</td><td data-label="Current status"><StatusBadge value={row.attendance.status} /></td><td data-label="Correction">{row.pendingId ? <StatusBadge value="pending" /> : <Link to={`/teacher/attendance/${row.attendance.id}/correct`} className="text-link">Request correction <span aria-hidden="true">→</span></Link>}</td></tr>)}
      </tbody></table></div> : !error && <Empty heading="No submitted entries" text="Try changing the filters or check your assigned classes." />}
    </section>
    <section className="panel" id="my-requests" aria-labelledby="history-heading"><div className="panel-heading"><div><h2 id="history-heading">My requests</h2><p>Track the outcome and review the decision record.</p></div><span className="count">{data?.history.length ?? 0} requests</span></div>{data && <HistoryTable rows={data.history} />}</section>
  </></AppShell>;
}

function TeacherCorrectionPage() {
  const { attendanceId = '' } = useParams();
  const navigate = useNavigate();
  const { csrfToken } = useAuth();
  const [data, setData] = useState<{ entry: Attendance; student: Student; classroom: Classroom; pending: boolean } | null>(null);
  const [proposed, setProposed] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest<{ entry: Attendance; student: Student; classroom: Classroom; pending: boolean }>(`/teacher/attendance/${attendanceId}/correction`)
      .then((result) => { if (active) setData(result); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Unable to load attendance entry.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attendanceId]);

  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (!data) return;
    setError(''); setSubmitting(true);
    try {
      const result = await apiRequest<{ message: string }>(`/teacher/attendance/${attendanceId}/corrections`, {
        method: 'POST', body: JSON.stringify({ proposed, reason, version: data.entry.version, csrfToken })
      });
      navigate('/teacher', { state: { flash: result.message } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit correction.');
    } finally { setSubmitting(false); }
  };

  if (loading) return <AppShell active="attendance"><div className="empty">Loading attendance entry…</div></AppShell>;
  if (!data) return <AppShell active="attendance"><div className="panel error-box"><h2>Attendance entry unavailable</h2><p>{error}</p><Link className="button secondary" to="/teacher">Back to attendance</Link></div></AppShell>;

  return <AppShell active="attendance"><>
    <div className="breadcrumb"><Link to="/teacher">Attendance register</Link> <span>/</span> Request correction</div>
    <div className="page-heading"><div><span className="eyebrow">NEW CORRECTION</span><h1>Request a correction</h1><p>Tell the principal what needs to change and why.</p></div></div>
    <div className="detail-grid"><section className="panel detail-panel"><h2>Attendance entry</h2><p className="muted">Original submitted record</p><dl className="detail-list"><div><dt>Student</dt><dd>{data.student.name}</dd></div><div><dt>Roll number</dt><dd>{data.student.rollNumber}</dd></div><div><dt>Class</dt><dd>{data.classroom.name}</dd></div><div><dt>Attendance date</dt><dd>{formatDate(data.entry.attendanceDate)}</dd></div><div><dt>Current status</dt><dd><StatusBadge value={data.entry.status} /></dd></div></dl></section>
      <section className="panel detail-panel"><h2>Proposed change</h2><p className="muted">The attendance entry will stay unchanged until approval.</p>
        {error && <div className="alert danger" role="alert">{error}</div>}
        {data.pending ? <><div className="alert warning" role="status">A correction is already pending for this entry. Wait for the principal's decision.</div><Link to="/teacher#my-requests" className="button secondary">Back to requests</Link></> :
          <form className="form-stack" onSubmit={submit}>
            <div className="field-comparison"><div><span className="field-label">Current status</span><StatusBadge value={data.entry.status} /></div><span className="compare-arrow" aria-hidden="true">→</span><div><label htmlFor="proposed">Proposed status</label><select id="proposed" value={proposed} onChange={(e) => setProposed(e.target.value)} required><option value="">Select a status</option>{STATUSES.filter((s) => s !== data.entry.status).map((s) => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}</select></div></div>
            <label htmlFor="reason">Reason for correction</label><textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={5} minLength={5} maxLength={1000} required aria-describedby="reason-help" placeholder="Explain why the submitted status is incorrect…" />
            <small id="reason-help" className="muted">5–1,000 characters. The principal will see your reason.</small>
            <div className="form-actions"><Link className="button secondary" to="/teacher">Cancel</Link><button className="button primary" type="submit" disabled={submitting}>{submitting ? 'Submitting…' : <>Submit request <span aria-hidden="true">→</span></>}</button></div>
          </form>}
      </section></div>
  </></AppShell>;
}

function PrincipalPage() {
  const [data, setData] = useState<PrincipalDashboard | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    apiRequest<PrincipalDashboard>('/principal/dashboard').then((result) => { if (active) setData(result); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Unable to load review queue.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const { school } = useAuth();

  return <AppShell active="queue"><>
    <div className="breadcrumb">Workspace <span>/</span> Principal</div>
    <div className="page-heading"><div><span className="eyebrow">PRINCIPAL WORKSPACE</span><h1>Review corrections</h1><p>Review attendance correction requests from teachers in your school.</p></div>{school && <span className="workspace-tag"><i /> {school.code} workspace</span>}</div>
    {data && <div className="metrics"><Metric label="Awaiting review" value={data.queue.length} description="Requests needing a decision" tone="amber" /><Metric label="Approved" value={data.approved} description="Register updated" tone="green" /><Metric label="Rejected" value={data.rejected} description="Register left unchanged" /></div>}
    <section className="panel" aria-labelledby="queue-heading"><div className="panel-heading"><div><h2 id="queue-heading">Pending review</h2><p>Compare the original and proposed statuses before deciding.</p></div><span className="count">{data?.queue.length ?? 0} pending</span></div>
      {error && <div className="alert danger" role="alert">{error}</div>}
      {loading ? <div className="empty">Loading review queue…</div> : data?.queue.length ? <div className="queue-list">{data.queue.map((row) => <article className="queue-item" key={row.id}>
        <div className="queue-top"><div className="student-identity"><span className="student-avatar" aria-hidden="true">{initials(row.student.name)}</span><div><h3>{row.student.name}</h3><p>{row.classroom.name} · {formatDate(row.attendance.attendanceDate)}</p></div></div><StatusBadge value="pending" /></div>
        <div className="queue-meta"><div><span className="field-label">Requested by</span><strong>{row.requester.name}</strong><small>{formatMoment(row.requestedAt)}</small></div><div><span className="field-label">Original → proposed</span><Compare original={row.originalStatus} proposed={row.proposedStatus} /></div></div>
        <div className="reason-preview"><span className="field-label">Reason</span><p>{row.reason}</p></div>
        <div className="queue-bottom"><small>Request #{String(row.id).padStart(4, '0')}</small><Link to={`/principal/requests/${row.id}`} className="button primary">Review request <span aria-hidden="true">→</span></Link></div>
      </article>)}</div> : !error && <Empty heading="You’re all caught up" text="New correction requests from your school will appear here." />}
    </section>
    <section className="panel" id="decision-history" aria-labelledby="decision-heading"><div className="panel-heading"><div><h2 id="decision-heading">Decision history</h2><p>Every final outcome has a timestamp and decision-maker.</p></div><span className="count">{data?.history.length ?? 0} records</span></div>{data && <HistoryTable rows={data.history} principal />}</section>
  </></AppShell>;
}

function PrincipalReviewPage() {
  const { correctionId = '' } = useParams();
  const { csrfToken } = useAuth();
  const navigate = useNavigate();
  const [row, setRow] = useState<CorrectionRow | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<Outcome | null>(null);

  const refresh = async () => {
    const result = await apiRequest<CorrectionRow>(`/principal/requests/${correctionId}`);
    setRow(result);
  };
  useEffect(() => {
    let active = true;
    apiRequest<CorrectionRow>(`/principal/requests/${correctionId}`).then((result) => { if (active) setRow(result); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Unable to load correction request.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [correctionId]);

  const decide = async (outcome: Outcome) => {
    setWorking(outcome); setError('');
    try {
      await apiRequest(`/principal/requests/${correctionId}/decision`, {
        method: 'POST', body: JSON.stringify({ outcome, csrfToken })
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record decision.');
      try { await refresh(); } catch { /* Keep current review visible when refresh also fails. */ }
    } finally { setWorking(null); }
  };

  if (loading) return <AppShell active="queue"><div className="empty">Loading correction request…</div></AppShell>;
  if (!row) return <AppShell active="queue"><div className="panel error-box"><h2>Correction request unavailable</h2><p>{error}</p><Link to="/principal" className="button secondary">Back to review queue</Link></div></AppShell>;

  const stale = row.attendance.version !== row.originalVersion || row.attendance.status !== row.originalStatus || !row.attendance.submitted;
  return <AppShell active="queue"><>
    <div className="breadcrumb"><Link to="/principal">Review corrections</Link> <span>/</span> Request #{String(row.id).padStart(4, '0')}</div>
    <div className="page-heading"><div><span className="eyebrow">CORRECTION REQUEST</span><h1>Review {row.student.name}’s attendance</h1><p>{row.classroom.name} · {formatDate(row.attendance.attendanceDate)} · Request #{String(row.id).padStart(4, '0')}</p></div><StatusBadge value={row.state} /></div>
    {error && <div className="alert danger" role="alert">{error}</div>}
    <div className="detail-grid"><section className="panel detail-panel"><h2>Request details</h2><p className="muted">Submitted by the teacher</p><dl className="detail-list"><div><dt>Student</dt><dd>{row.student.name}</dd></div><div><dt>Roll number</dt><dd>{row.student.rollNumber}</dd></div><div><dt>Class</dt><dd>{row.classroom.name}</dd></div><div><dt>Attendance date</dt><dd>{formatDate(row.attendance.attendanceDate)}</dd></div><div><dt>Requested by</dt><dd>{row.requester.name}<small>{formatMoment(row.requestedAt)}</small></dd></div></dl><div className="reason-preview"><span className="field-label">Teacher's reason</span><p>{row.reason}</p></div></section>
      <section className="panel detail-panel"><h2>Attendance change</h2><p className="muted">Review the submitted snapshot and proposed status.</p><div className="review-compare"><div><span className="field-label">Original</span><StatusBadge value={row.originalStatus} /></div><span className="compare-arrow" aria-hidden="true">→</span><div><span className="field-label">Proposed</span><StatusBadge value={row.proposedStatus} /></div></div>
        <dl className="detail-list"><div><dt>Live register status</dt><dd><StatusBadge value={row.attendance.status} /></dd></div></dl>
        {row.state === 'pending' ? <>
          {stale && <div className="alert warning" role="alert">The original entry has changed. Reject this stale request and ask the teacher to submit a new one.</div>}
          <div className="decision-option"><div><h3>Approve correction</h3><p>Updates attendance to {row.proposedStatus} and records your decision permanently.</p></div><button className="button approve full" type="button" disabled={stale || working !== null} onClick={() => void decide('approved')}>{working === 'approved' ? 'Approving…' : 'Approve request'}</button></div>
          <div className="decision-option reject-option"><div><h3>Reject correction</h3><p>Keeps attendance unchanged and records your decision permanently.</p></div><button className="button reject full" type="button" disabled={working !== null} onClick={() => void decide('rejected')}>{working === 'rejected' ? 'Rejecting…' : 'Reject request'}</button></div>
        </> : <>
          <div className={`alert ${row.state === 'approved' ? 'success' : 'neutral'}`} role="status"><div><strong>Final outcome: {row.state.charAt(0).toUpperCase() + row.state.slice(1)}</strong><p>{row.state === 'approved' ? 'Attendance was updated when approved.' : 'Attendance was not changed by this decision.'}</p></div></div>
          {row.decision && <dl className="detail-list"><div><dt>Decided by</dt><dd>{row.decision.decider.name}</dd></div><div><dt>Decision time</dt><dd>{formatMoment(row.decision.decidedAt)}</dd></div></dl>}
          <p className="muted">This request is closed and cannot be decided again.</p>
        </>}
        <Link to="/principal" className="text-link back-link">← Back to review queue</Link>
      </section></div>
  </></AppShell>;
}

function NotFound() {
  return <div className="standalone-error"><div className="panel error-box"><h2>Page not found</h2><p>The page you requested does not exist.</p><Link to="/" className="button primary">Go to workspace</Link></div></div>;
}

export default function App() {
  return <Routes>
    <Route path="/" element={<HomeRedirect />} />
    <Route path="/login" element={<LoginPage />} />
    <Route path="/teacher" element={<AuthGate role="teacher"><TeacherPage /></AuthGate>} />
    <Route path="/teacher/attendance/:attendanceId/correct" element={<AuthGate role="teacher"><TeacherCorrectionPage /></AuthGate>} />
    <Route path="/principal" element={<AuthGate role="principal"><PrincipalPage /></AuthGate>} />
    <Route path="/principal/requests/:correctionId" element={<AuthGate role="principal"><PrincipalReviewPage /></AuthGate>} />
    <Route path="*" element={<NotFound />} />
  </Routes>;
}
