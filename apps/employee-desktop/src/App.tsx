import type {
  ActiveDesktopState,
  CorrectionRequest,
  CorrectionRequestType,
  DesktopAuthSession,
  DesktopMonitoringStatus,
  DesktopTaskSummary,
  DesktopTimelineItem,
  DesktopWebcamStatus,
  DisplaySourceInfo,
  EvidenceRecord,
  TaskPriority,
  TimesheetApproval,
  WorkMode,
} from '@wfm/shared-types';
import { formatDurationHms } from '@wfm/time-engine';
import { Alert, Button, Card, RoleBadge, StatusPill, TextField } from '@wfm/ui';
import { SignInCredentialsSchema } from '@wfm/validation';
import React, { useEffect, useState } from 'react';
import {
  captureSingleWebcamStillFrame,
  requestOsCameraPermissionPrompt,
} from './lib/webcamSnapshot.js';

interface AppInfo {
  appName: string;
  appVersion: string;
  platform: string;
  osVersion: string;
  hostname: string;
}

type DesktopTab = 'dashboard' | 'tasks' | 'timeline' | 'timesheets' | 'monitoring';

export function App() {
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [session, setSession] = useState<DesktopAuthSession | null>(null);
  const [activeState, setActiveState] = useState<ActiveDesktopState | null>(null);
  const [monitoringStatus, setMonitoringStatus] = useState<DesktopMonitoringStatus | null>(null);
  const [webcamStatus, setWebcamStatus] = useState<DesktopWebcamStatus | null>(null);
  const [displays, setDisplays] = useState<DisplaySourceInfo[]>([]);
  const [myEvidence, setMyEvidence] = useState<EvidenceRecord[]>([]);
  const [timesheets, setTimesheets] = useState<TimesheetApproval[]>([]);
  const [corrections, setCorrections] = useState<CorrectionRequest[]>([]);
  const [periodStart, setPeriodStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [periodEnd, setPeriodEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [corrType, setCorrType] = useState<CorrectionRequestType>('missed_clock_out');
  const [corrReason, setCorrReason] = useState('');
  const [corrProposedTime, setCorrProposedTime] = useState('');
  const [tasks, setTasks] = useState<DesktopTaskSummary[]>([]);
  const [timeline, setTimeline] = useState<DesktopTimelineItem[]>([]);
  const [tab, setTab] = useState<DesktopTab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [workMode, setWorkMode] = useState<WorkMode>('office');
  const [breakType, setBreakType] = useState('short_rest');
  const [clockOutNote, setClockOutNote] = useState('');
  const [showClockOutModal, setShowClockOutModal] = useState(false);
  const [showSensitiveModal, setShowSensitiveModal] = useState(false);
  const [pauseMinutes, setPauseMinutes] = useState<5 | 10 | 15>(5);
  const [pauseReason, setPauseReason] = useState('');

  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('normal');
  const [newTaskEstimate, setNewTaskEstimate] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const api = window.wfmApi;

  async function refreshWorkspace() {
    if (!api) return;
    const [state, taskRows, timelineRows, monStatus, camStatus, displayList, evRows, tsRows, corrRows] =
      await Promise.all([
        api.getActiveState(),
        api.listTasks(),
        api.getDailyTimeline(),
        api.getMonitoringStatus(),
        api.getWebcamStatus(),
        api.listDisplays(),
        api.listMyEvidenceStatus(),
        api.listMyTimesheets(),
        api.listMyCorrectionRequests(),
      ]);
    setActiveState(state);
    setTasks(taskRows);
    setTimeline(timelineRows);
    setMonitoringStatus(monStatus);
    setWebcamStatus(camStatus);
    setDisplays(displayList);
    setMyEvidence(evRows);
    setTimesheets(tsRows);
    setCorrections(corrRows);
  }

  useEffect(() => {
    if (!api) return;
    const unsub = api.onWebcamCaptureRequested(() => {
      void captureSingleWebcamStillFrame()
        .then((b64) => api.uploadWebcamSnapshot(b64))
        .then(setWebcamStatus)
        .catch((err) =>
          api
            .recordWebcamUnavailable(err instanceof Error ? err.message : 'camera_unavailable')
            .then(setWebcamStatus)
        );
    });
    return unsub;
  }, [api]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    async function init() {
      if (!api) {
        setLoading(false);
        return;
      }
      try {
        const [info, existing] = await Promise.all([api.getAppInfo(), api.getSession()]);
        setAppInfo(info);
        setSession(existing);
        if (existing && existing.gateState === 'ready') {
          await refreshWorkspace();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to initialize desktop bridge');
      } finally {
        setLoading(false);
      }
    }
    void init();
  }, [api]);

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (!api) return;
    setError(null);
    const parsed = SignInCredentialsSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid credentials');
      return;
    }
    setSubmitting(true);
    try {
      const nextSession = await api.signIn(parsed.data);
      setSession(nextSession);
      setPassword('');
      if (nextSession.gateState === 'ready') {
        await refreshWorkspace();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignOut() {
    if (!api) return;
    await api.signOut();
    setSession(null);
    setActiveState(null);
  }

  async function handleClockIn() {
    if (!api) return;
    setError(null);
    try {
      const state = await api.clockIn(workMode);
      setActiveState(state);
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Clock in failed');
    }
  }

  async function handleClockOut() {
    if (!api) return;
    setError(null);
    try {
      const state = await api.clockOut(clockOutNote || undefined);
      setActiveState(state);
      setShowClockOutModal(false);
      setClockOutNote('');
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Clock out failed');
    }
  }

  async function handleStartBreak() {
    if (!api) return;
    setError(null);
    const state = await api.startBreak(breakType);
    setActiveState(state);
    await refreshWorkspace();
  }

  async function handleEndBreak() {
    if (!api) return;
    setError(null);
    const state = await api.endBreak();
    setActiveState(state);
    await refreshWorkspace();
  }

  async function handleStartTaskTimer(taskId: string) {
    if (!api) return;
    setError(null);
    try {
      const state = await api.startTaskTimer(taskId, false);
      setActiveState(state);
      await refreshWorkspace();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.startsWith('TASK_TIMER_CONFLICT:')) {
        const runningTitle = msg.replace('TASK_TIMER_CONFLICT:', '');
        if (window.confirm(`Task "${runningTitle}" is running. Pause it and start this task?`)) {
          const state = await api.startTaskTimer(taskId, true);
          setActiveState(state);
          await refreshWorkspace();
        }
      } else {
        setError(msg || 'Failed to start task timer');
      }
    }
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    if (!api || !newTaskTitle.trim()) return;
    setError(null);
    try {
      await api.createTask({
        title: newTaskTitle.trim(),
        priority: newTaskPriority,
        estimate_minutes: newTaskEstimate ? Number.parseInt(newTaskEstimate, 10) : null,
      });
      setNewTaskTitle('');
      setNewTaskEstimate('');
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create task');
    }
  }

  if (loading) {
    return (
      <main style={{ padding: '48px', textAlign: 'center', color: '#64748b' }}>
        Initializing Workforce Tracker...
      </main>
    );
  }

  if (!api) {
    return (
      <main style={{ padding: '48px', maxWidth: '480px', margin: '0 auto' }}>
        <Alert tone="danger" title="Preload Bridge Unavailable">
          This interface must run inside the secured Electron desktop shell.
        </Alert>
      </main>
    );
  }

  if (!session) {
    return (
      <main
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
        }}
      >
        <div style={{ width: '100%', maxWidth: '430px' }}>
          <Card
            title={`${appInfo?.appName ?? 'Workforce Tracker'} (v${appInfo?.appVersion ?? '0.1.0'})`}
            subtitle="Sign in with your company credentials. No monitoring runs before Sign In and Clock In."
          >
            {error && (
              <div style={{ marginBottom: '12px' }}>
                <Alert tone="danger">{error}</Alert>
              </div>
            )}
            <form
              onSubmit={handleSignIn}
              style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              <TextField
                id="emp-email"
                label="Work Email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <TextField
                id="emp-password"
                label="Password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Signing in...' : 'Sign In'}
              </Button>
            </form>
            <p style={{ margin: '14px 0 0', fontSize: '12px', color: '#64748b' }}>
              Device: <strong>{appInfo?.hostname ?? 'Windows PC'}</strong> ({appInfo?.platform})
            </p>
          </Card>
        </div>
      </main>
    );
  }

  if (session.gateState !== 'ready') {
    const gateMessage =
      session.gateState === 'device_revoked'
        ? 'This Windows device has been revoked by an administrator. Contact your manager or IT.'
        : session.gateState === 'update_required'
          ? `Desktop version ${session.currentAppVersion} is below the minimum supported version (${session.minSupportedVersion}).`
          : 'Your account is currently inactive. Contact an administrator.';

    return (
      <main style={{ padding: '48px', maxWidth: '520px', margin: '0 auto' }}>
        <Card title="Access Gate">
          <Alert tone="danger" title="Action Required">
            {gateMessage}
          </Alert>
          <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
            <Button onClick={() => void api.recheckDevice().then(setSession)}>Recheck</Button>
            <Button variant="secondary" onClick={() => void handleSignOut()}>
              Sign Out
            </Button>
          </div>
        </Card>
      </main>
    );
  }

  const openSession = activeState?.session ?? null;
  const sessionElapsedSeconds = openSession
    ? Math.max(0, Math.floor((nowMs - Date.parse(openSession.clock_in_at)) / 1000))
    : 0;
  const breakElapsedSeconds = activeState?.activeBreak
    ? Math.max(0, Math.floor((nowMs - Date.parse(activeState.activeBreak.started_at)) / 1000))
    : 0;
  const taskElapsedSeconds = activeState?.activeTaskEntry
    ? Math.max(0, Math.floor((nowMs - Date.parse(activeState.activeTaskEntry.started_at)) / 1000))
    : 0;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header
        style={{
          backgroundColor: '#0f172a',
          color: '#f8fafc',
          padding: '12px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <strong>{appInfo?.appName ?? 'Workforce Tracker'}</strong>
          {!openSession && <StatusPill label="Clocked Out" tone="neutral" />}
          {openSession?.status === 'active' && (
            <StatusPill
              label={`Clocked In (${openSession.work_mode}) • ${formatDurationHms(sessionElapsedSeconds)}`}
              tone="success"
            />
          )}
          {openSession?.status === 'on_break' && (
            <StatusPill
              label={`On Break • ${formatDurationHms(breakElapsedSeconds)}`}
              tone="warning"
            />
          )}
          <StatusPill
            label={
              activeState?.pendingSyncCount
                ? `Offline Queue: ${activeState.pendingSyncCount} pending`
                : activeState?.isOnline === false
                  ? 'Offline'
                  : 'Synced'
            }
            tone={activeState?.pendingSyncCount ? 'warning' : 'info'}
          />
          {monitoringStatus && (
            <StatusPill
              label={monitoringStatus.indicatorLabel}
              tone={
                monitoringStatus.isCaptureEligible
                  ? 'success'
                  : monitoringStatus.sensitivePauseUntil
                    ? 'warning'
                    : 'neutral'
              }
            />
          )}
          {webcamStatus?.policyEnabled && (
            <StatusPill
              label={webcamStatus.indicatorLabel}
              tone={
                webcamStatus.isCameraActive
                  ? 'danger'
                  : webcamStatus.isCaptureEligible
                    ? 'success'
                    : 'warning'
              }
            />
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {openSession?.status === 'active' && !monitoringStatus?.sensitivePauseUntil && (
            <Button variant="secondary" onClick={() => setShowSensitiveModal(true)}>
              Sensitive Pause
            </Button>
          )}
          {monitoringStatus?.sensitivePauseUntil && (
            <Button
              variant="secondary"
              onClick={() => void api.endSensitivePause().then(refreshWorkspace)}
            >
              Resume Monitoring
            </Button>
          )}
          <span style={{ fontSize: '13px' }}>{session.profile.full_name}</span>
          <RoleBadge role={session.profile.role} />
          <Button variant="secondary" onClick={() => void api.syncNow().then(refreshWorkspace)}>
            Sync Now
          </Button>
          <Button
            variant="secondary"
            disabled={Boolean(openSession)}
            title={openSession ? 'Clock out before signing out' : undefined}
            onClick={() => void handleSignOut()}
          >
            Sign Out
          </Button>
        </div>
      </header>

      <div style={{ display: 'flex', flex: 1 }}>
        <aside
          style={{
            width: '190px',
            backgroundColor: '#ffffff',
            borderRight: '1px solid #e2e8f0',
            padding: '16px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          {(
            [
              ['dashboard', "Today's Dashboard"],
              ['tasks', 'My Tasks'],
              ['timeline', 'Activity Timeline'],
              ['timesheets', 'Timesheets & Corrections'],
              ['monitoring', 'Policy & Evidence'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              style={{
                textAlign: 'left',
                padding: '9px 12px',
                borderRadius: '7px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '13px',
                fontWeight: tab === key ? 700 : 500,
                backgroundColor: tab === key ? '#eff6ff' : 'transparent',
                color: tab === key ? '#1d4ed8' : '#334155',
              }}
            >
              {label}
            </button>
          ))}
        </aside>

        <main style={{ flex: 1, padding: '22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {error && <Alert tone="danger">{error}</Alert>}

          {tab === 'dashboard' && (
            <>
              {!openSession ? (
                <Card
                  title="Start Your Flexible Work Session"
                  subtitle={`Timezone: ${session.timezone} • Select your hybrid work mode to Clock In.`}
                >
                  <div style={{ display: 'flex', gap: '14px', marginBottom: '16px' }}>
                    {(['office', 'remote', 'other'] as const).map((mode) => (
                      <label
                        key={mode}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          fontSize: '13px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="radio"
                          name="work-mode"
                          checked={workMode === mode}
                          onChange={() => setWorkMode(mode)}
                        />
                        {mode.charAt(0).toUpperCase() + mode.slice(1)}
                      </label>
                    ))}
                  </div>
                  <Button onClick={() => void handleClockIn()}>Clock In Now</Button>
                </Card>
              ) : openSession.status === 'on_break' ? (
                <Card
                  title="On Break"
                  subtitle={`Started at ${activeState?.activeBreak?.started_at ?? ''} • Active task timers paused.`}
                >
                  <p style={{ margin: '0 0 14px', fontSize: '26px', fontWeight: 700 }}>
                    {formatDurationHms(breakElapsedSeconds)}
                  </p>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <Button onClick={() => void handleEndBreak()}>End Break &amp; Resume</Button>
                    <Button variant="danger" onClick={() => setShowClockOutModal(true)}>
                      Clock Out
                    </Button>
                  </div>
                </Card>
              ) : (
                <Card
                  title={`Active Work Session (${openSession.work_mode})`}
                  subtitle={`Authoritative Server Clock-In: ${openSession.clock_in_at}`}
                >
                  <p style={{ margin: '0 0 14px', fontSize: '28px', fontWeight: 700 }}>
                    {formatDurationHms(sessionElapsedSeconds)}
                  </p>

                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <select
                      value={breakType}
                      onChange={(e) => setBreakType(e.target.value)}
                      style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
                    >
                      <option value="short_rest">Short Rest</option>
                      <option value="meal">Meal Break</option>
                      <option value="prayer">Prayer Break</option>
                      <option value="personal">Personal</option>
                    </select>
                    <Button variant="secondary" onClick={() => void handleStartBreak()}>
                      Start Break
                    </Button>
                    <Button
                      variant="danger"
                      onClick={() => {
                        if (activeState?.activeTaskEntry) {
                          setShowClockOutModal(true);
                        } else {
                          void handleClockOut();
                        }
                      }}
                    >
                      Clock Out
                    </Button>
                  </div>

                  {activeState?.activeTaskEntry && (
                    <div
                      style={{
                        marginTop: '16px',
                        padding: '12px',
                        borderRadius: '8px',
                        backgroundColor: '#eff6ff',
                        border: '1px solid #bfdbfe',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '12px', color: '#1e40af', fontWeight: 700 }}>
                          ACTIVE TASK TIMER
                        </div>
                        <div style={{ fontSize: '14px', fontWeight: 600 }}>
                          {activeState.activeTaskEntry.task_title} —{' '}
                          {formatDurationHms(taskElapsedSeconds)}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <Button
                          variant="secondary"
                          onClick={() => void api.pauseTaskTimer().then(refreshWorkspace)}
                        >
                          Pause
                        </Button>
                        <Button
                          onClick={() => void api.stopTaskTimer(true).then(refreshWorkspace)}
                        >
                          Complete
                        </Button>
                      </div>
                    </div>
                  )}
                </Card>
              )}

              {showSensitiveModal && (
                <Card
                  title="Temporary Sensitive-Content Pause"
                  subtitle="Screenshot capture pauses immediately and records only the pause duration and reason."
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', gap: '12px', fontSize: '13px' }}>
                      {([5, 10, 15] as const).map((m) => (
                        <label key={m}>
                          <input
                            type="radio"
                            name="pause-mins"
                            checked={pauseMinutes === m}
                            onChange={() => setPauseMinutes(m)}
                          />{' '}
                          {m} minutes
                        </label>
                      ))}
                    </div>
                    <TextField
                      id="sensitive-reason"
                      label="Reason (required)"
                      value={pauseReason}
                      onChange={(e) => setPauseReason(e.target.value)}
                      placeholder="Credentials / Banking / Personal matter"
                    />
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <Button
                        onClick={async () => {
                          if (!pauseReason.trim()) return;
                          await api.startSensitivePause(pauseMinutes, pauseReason.trim());
                          setShowSensitiveModal(false);
                          setPauseReason('');
                          await refreshWorkspace();
                        }}
                      >
                        Pause Capture
                      </Button>
                      <Button variant="secondary" onClick={() => setShowSensitiveModal(false)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                </Card>
              )}

              {showClockOutModal && (
                <Card
                  title="Clock Out Confirmation"
                  subtitle="An active task is running (or you are on break). Add a brief reason/note before closing your session."
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <TextField
                      id="clock-out-note"
                      label="Clock-Out Note"
                      value={clockOutNote}
                      onChange={(e) => setClockOutNote(e.target.value)}
                      placeholder="Paused for end of day / awaiting review"
                    />
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <Button variant="danger" onClick={() => void handleClockOut()}>
                        Confirm Clock Out
                      </Button>
                      <Button variant="secondary" onClick={() => setShowClockOutModal(false)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                </Card>
              )}
            </>
          )}

          {tab === 'tasks' && (
            <>
              <Card title="Add Personal Task">
                <form
                  onSubmit={handleCreateTask}
                  style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap' }}
                >
                  <div style={{ flex: 2, minWidth: '200px' }}>
                    <TextField
                      id="new-task-title"
                      label="Task Title"
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      required
                    />
                  </div>
                  <select
                    value={newTaskPriority}
                    onChange={(e) => setNewTaskPriority(e.target.value as TaskPriority)}
                    style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
                  >
                    <option value="low">Low</option>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                  <div style={{ width: '110px' }}>
                    <TextField
                      id="new-task-est"
                      label="Est. Min"
                      type="number"
                      value={newTaskEstimate}
                      onChange={(e) => setNewTaskEstimate(e.target.value)}
                    />
                  </div>
                  <Button type="submit">Add Task</Button>
                </form>
              </Card>

              <Card title="My Tasks">
                {tasks.length === 0 ? (
                  <p style={{ margin: 0, color: '#64748b' }}>No tasks assigned or created yet.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {tasks.map((task) => {
                      const isRunning = activeState?.activeTaskEntry?.task_id === task.id;
                      return (
                        <div
                          key={task.id}
                          style={{
                            padding: '12px',
                            border: '1px solid #e2e8f0',
                            borderRadius: '8px',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <div>
                            <strong>{task.title}</strong>{' '}
                            <StatusPill
                              label={task.status}
                              tone={
                                task.status === 'completed'
                                  ? 'success'
                                  : task.status === 'blocked'
                                    ? 'danger'
                                    : 'info'
                              }
                            />
                            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
                              Priority: {task.priority} • Source: {task.source} • Tracked:{' '}
                              {formatDurationHms(task.tracked_seconds)}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '8px' }}>
                            {openSession?.status === 'active' &&
                              task.status !== 'completed' &&
                              !isRunning && (
                                <Button onClick={() => void handleStartTaskTimer(task.id)}>
                                  Start Timer
                                </Button>
                              )}
                            {isRunning && (
                              <Button
                                variant="secondary"
                                onClick={() => void api.pauseTaskTimer().then(refreshWorkspace)}
                              >
                                Pause
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </>
          )}

          {tab === 'timeline' && (
            <Card title="Today's Activity Timeline" subtitle={`Timezone: ${session.timezone}`}>
              {timeline.length === 0 ? (
                <p style={{ margin: 0, color: '#64748b' }}>No events recorded today.</p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px', lineHeight: 1.9 }}>
                  {timeline.map((item) => (
                    <li key={item.id}>
                      <strong>{item.label}</strong> — Client: <code>{item.occurred_at_client}</code>
                      {item.synced ? (
                        <>
                          {' '}
                          • Server: <code>{item.received_at_server}</code>
                        </>
                      ) : (
                        <> • [Pending Offline Sync]</>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {tab === 'timesheets' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <Card
                title="Submit Timesheet for Approval"
                subtitle={`Timezone: ${session.timezone} • Reconciled from immutable time_events`}
              >
                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                  <TextField id="ts-start" label="Period Start" type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
                  <TextField id="ts-end" label="Period End" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
                  <Button onClick={() => void api.submitTimesheet(periodStart, periodEnd).then(refreshWorkspace)}>
                    Submit Timesheet
                  </Button>
                </div>
                {timesheets.length > 0 && (
                  <ul style={{ margin: '14px 0 0', paddingLeft: '18px', fontSize: '12px', lineHeight: 1.8 }}>
                    {timesheets.map((ts) => (
                      <li key={ts.id}>
                        <strong>{ts.period_start} .. {ts.period_end}</strong> — Tracked:{' '}
                        {formatDurationHms(ts.recorded_work_seconds)} / Target:{' '}
                        {formatDurationHms(ts.target_work_seconds)} —{' '}
                        <StatusPill
                          label={ts.status}
                          tone={ts.status === 'approved' ? 'success' : ts.status === 'rejected' ? 'danger' : 'info'}
                        />
                        {ts.review_note ? ` (${ts.review_note})` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card
                title="Submit Correction Request"
                subtitle="Original time events are preserved; approved requests append an auditable adjustment event."
              >
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!corrReason.trim()) return;
                    await api.submitCorrectionRequest({
                      request_type: corrType,
                      requested_payload: { proposed_detail: corrProposedTime },
                      reason: corrReason.trim(),
                    });
                    setCorrReason('');
                    setCorrProposedTime('');
                    await refreshWorkspace();
                  }}
                  style={{ display: 'grid', gap: '10px' }}
                >
                  <select
                    value={corrType}
                    onChange={(e) => setCorrType(e.target.value as CorrectionRequestType)}
                    style={{ padding: '8px', borderRadius: '7px', border: '1px solid #cbd5e1' }}
                  >
                    <option value="missed_clock_out">Missed Clock Out</option>
                    <option value="missed_clock_in">Missed Clock In</option>
                    <option value="break_adjustment">Break Adjustment</option>
                    <option value="task_time_adjustment">Task Time Adjustment</option>
                    <option value="work_mode_correction">Work Mode Correction</option>
                  </select>
                  <TextField id="corr-prop" label="Proposed Timestamp / Value" value={corrProposedTime} onChange={(e) => setCorrProposedTime(e.target.value)} placeholder="e.g. 2026-12-04 18:15 PKT" />
                  <TextField id="corr-reason" label="Explanation (required)" value={corrReason} onChange={(e) => setCorrReason(e.target.value)} required />
                  <div>
                    <Button type="submit">Submit Correction Request</Button>
                  </div>
                </form>
                {corrections.length > 0 && (
                  <ul style={{ margin: '14px 0 0', paddingLeft: '18px', fontSize: '12px', lineHeight: 1.8 }}>
                    {corrections.map((c) => (
                      <li key={c.id}>
                        <strong>{c.request_type}</strong> — {c.reason} —{' '}
                        <StatusPill label={c.status} tone={c.status === 'approved' ? 'success' : c.status === 'rejected' ? 'danger' : 'warning'} />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}

          {tab === 'monitoring' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <Card
                title="Monitoring Policy & Display Selection"
                subtitle={
                  monitoringStatus?.policy
                    ? `Policy v${monitoringStatus.policy.version} (${monitoringStatus.policy.name}) • Notice ${monitoringStatus.policy.notice_version}`
                    : 'No active monitoring policy published yet.'
                }
              >
                {monitoringStatus?.policy ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px' }}>
                    <div>
                      <strong>Schedule:</strong>{' '}
                      {monitoringStatus.policy.screenshot_enabled
                        ? monitoringStatus.policy.screenshot_mode === 'fixed'
                          ? `Fixed every ${monitoringStatus.policy.screenshot_interval_minutes} minutes`
                          : `Randomized between ${monitoringStatus.policy.random_min_interval_minutes} and ${monitoringStatus.policy.random_max_interval_minutes} minutes`
                        : 'Screenshot capture disabled'}
                    </div>
                    <div>
                      <strong>Capture Rules:</strong> Active sessions only • Never during breaks,
                      clocked-out time, lock screen, or sensitive pause • Retention:{' '}
                      {monitoringStatus.policy.screenshot_retention_days} days.
                    </div>
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                      <label htmlFor="display-select" style={{ fontWeight: 600 }}>
                        Work Display:
                      </label>
                      <select
                        id="display-select"
                        value={monitoringStatus.selectedDisplayId ?? ''}
                        onChange={(e) =>
                          void api.selectDisplay(e.target.value).then(setMonitoringStatus)
                        }
                        style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1' }}
                      >
                        {displays.map((d) => (
                          <option key={d.display_id} value={d.display_id}>
                            {d.name} {d.is_primary ? '(Primary)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    {!monitoringStatus.noticeAcknowledged ? (
                      <div>
                        <Button
                          onClick={() =>
                            void api
                              .acknowledgeMonitoringNotice(
                                monitoringStatus.policy!.id,
                                monitoringStatus.policy!.notice_version
                              )
                              .then(setMonitoringStatus)
                          }
                        >
                          Acknowledge Monitoring Notice ({monitoringStatus.policy.notice_version})
                        </Button>
                      </div>
                    ) : (
                      <StatusPill label="Notice Acknowledged ✓" tone="success" />
                    )}
                  </div>
                ) : (
                  <p style={{ margin: 0, color: '#64748b' }}>
                    Monitoring remains inactive until a Super Admin publishes a policy.
                  </p>
                )}
              </Card>

              <Card
                title="Webcam Verification (Consent & OS-Permission Gated)"
                subtitle="Still image only • No continuous video • No microphone/audio • No face recognition."
              >
                {!monitoringStatus?.policy?.webcam_enabled ? (
                  <p style={{ margin: 0, color: '#64748b', fontSize: '13px' }}>
                    Webcam verification is currently disabled by company policy.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px' }}>
                    <div>
                      <strong>Cadence &amp; Retention:</strong> Still snapshot every{' '}
                      {monitoringStatus.policy.webcam_interval_minutes} min while Clocked In and not
                      on break. Stored in an isolated private bucket and auto-deleted after{' '}
                      {monitoringStatus.policy.webcam_retention_days} days. Manual human review only.
                    </div>
                    <div>
                      <strong>Consent Status:</strong>{' '}
                      <StatusPill
                        label={webcamStatus?.consentStatus ?? 'pending'}
                        tone={webcamStatus?.consentStatus === 'accepted' ? 'success' : 'warning'}
                      />{' '}
                      | <strong>Windows Camera Permission:</strong>{' '}
                      <StatusPill
                        label={webcamStatus?.osPermissionStatus ?? 'not-determined'}
                        tone={webcamStatus?.osPermissionStatus === 'granted' ? 'success' : 'warning'}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          void requestOsCameraPermissionPrompt()
                            .then((s) => api.reportOsCameraPermission(s))
                            .then(setWebcamStatus)
                        }
                      >
                        Check / Request Windows Camera Permission
                      </Button>
                      {webcamStatus?.consentStatus !== 'accepted' ? (
                        <>
                          <Button
                            onClick={() =>
                              void api
                                .respondWebcamConsent(
                                  'accept',
                                  monitoringStatus.policy!.id,
                                  monitoringStatus.policy!.notice_version
                                )
                                .then(setWebcamStatus)
                            }
                          >
                            I Understand &amp; Consent
                          </Button>
                          <Button
                            variant="secondary"
                            onClick={() =>
                              void api
                                .respondWebcamConsent(
                                  'decline',
                                  monitoringStatus.policy!.id,
                                  monitoringStatus.policy!.notice_version
                                )
                                .then(setWebcamStatus)
                            }
                          >
                            Decline (Record Not Granted)
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="danger"
                          onClick={() =>
                            void api
                              .respondWebcamConsent(
                                'withdraw',
                                monitoringStatus.policy!.id,
                                monitoringStatus.policy!.notice_version
                              )
                              .then(setWebcamStatus)
                          }
                        >
                          Withdraw Webcam Consent
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </Card>

              <Card title="My Capture & Upload Status" subtitle="Transparent record of recent capture attempts.">
                {myEvidence.length === 0 ? (
                  <p style={{ margin: 0, color: '#64748b' }}>No capture records yet.</p>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12px', lineHeight: 1.8 }}>
                    {myEvidence.map((ev) => (
                      <li key={ev.id}>
                        <code>{ev.captured_at}</code> — <strong>{ev.evidence_type}</strong> —{' '}
                        {ev.upload_status} (Review: <strong>{ev.review_status}</strong>)
                        {ev.failure_reason ? ` (${ev.failure_reason})` : ''}
                        {ev.evidence_type === 'webcam_verification' &&
                          ev.review_status !== 'employee_disputed' && (
                            <>
                              {' '}
                              <button
                                type="button"
                                onClick={() => {
                                  const note = window.prompt('Enter dispute explanation:');
                                  if (note && note.trim()) {
                                    void api
                                      .disputeVerification(ev.id, note.trim())
                                      .then(refreshWorkspace);
                                  }
                                }}
                                style={{
                                  marginLeft: '6px',
                                  padding: '2px 8px',
                                  fontSize: '11px',
                                  borderRadius: '5px',
                                  border: '1px solid #cbd5e1',
                                  cursor: 'pointer',
                                }}
                              >
                                Dispute
                              </button>
                            </>
                          )}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
