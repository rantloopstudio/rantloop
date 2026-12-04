import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createClient, Session, User } from '@supabase/supabase-js';
import {
  Activity, Archive, ArrowDownRight, ArrowUpRight, AudioLines, Check, ChevronDown,
  CircleHelp, Clapperboard, Clock3, CloudUpload, FileText, Film, Gauge, History,
  LayoutDashboard, LogOut, Menu, Music2, Plus, RefreshCw, Search, Settings2,
  ShieldCheck, Sparkles, Trash2, Video, X, Zap,
} from 'lucide-react';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;
const workerUrl = ((import.meta.env.VITE_WORKER_URL as string | undefined) || '').replace(/\/$/, '');

type Page = 'Overview' | 'Video Library' | 'Scripts' | 'Footage Library' | 'Music Library' | 'SFX Library' | 'Meme Library' | 'Publishing History' | 'Settings';
type Row = Record<string, any>;
const validPages: Page[] = ['Overview', 'Video Library', 'Scripts', 'Footage Library', 'Music Library', 'SFX Library', 'Meme Library', 'Publishing History', 'Settings'];
function pageFromLocation(): Page {
  const candidate = decodeURIComponent(window.location.hash.replace(/^#\/?/, ''));
  return validPages.includes(candidate as Page) ? candidate as Page : 'Overview';
}
const navigation: { label: Page; icon: typeof LayoutDashboard; group: string }[] = [
  { label: 'Overview', icon: LayoutDashboard, group: 'WORKSPACE' },
  { label: 'Video Library', icon: Video, group: 'WORKSPACE' },
  { label: 'Scripts', icon: FileText, group: 'WORKSPACE' },
  { label: 'Footage Library', icon: Film, group: 'ASSETS' },
  { label: 'Music Library', icon: Music2, group: 'ASSETS' },
  { label: 'SFX Library', icon: AudioLines, group: 'ASSETS' },
  { label: 'Meme Library', icon: Sparkles, group: 'ASSETS' },
  { label: 'Publishing History', icon: History, group: 'MANAGE' },
  { label: 'Settings', icon: Settings2, group: 'MANAGE' },
];

function cn(...values: (string | false | undefined)[]) { return values.filter(Boolean).join(' '); }
function dateLabel(value?: string) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}
function shortDate() {
  return new Intl.DateTimeFormat('en-IN', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
}
function statusClass(status = '') {
  if (['succeeded', 'rendered', 'done', 'approved', 'valid'].includes(status)) return 'status-good';
  if (['failed', 'invalid'].includes(status)) return 'status-bad';
  if (['running', 'rendering', 'queued', 'dispatched', 'pending'].includes(status)) return 'status-wait';
  return 'status-neutral';
}
function Status({ value }: { value?: string }) {
  const status = value || 'draft';
  return <span className={cn('status', statusClass(status))}><i />{status.replaceAll('_', ' ')}</span>;
}
function dedupeVideos(rows: Row[]) {
  const priority: Record<string, number> = { rendered: 5, rendering: 4, queued: 3, failed: 2, expired: 1, draft: 0 };
  const byScript = new Map<string, Row>();
  for (const row of rows) {
    const key = String(row.script_id || row.id);
    const current = byScript.get(key);
    const nextRank = priority[String(row.status)] ?? -1;
    const currentRank = current ? (priority[String(current.status)] ?? -1) : -1;
    if (!current || nextRank > currentRank ||
        (nextRank === currentRank && Date.parse(row.created_at || '') > Date.parse(current.created_at || ''))) {
      byScript.set(key, row);
    }
  }
  return [...byScript.values()].sort((a, b) => Date.parse(b.created_at || '') - Date.parse(a.created_at || ''));
}
function Empty({ title, detail, action }: { title: string; detail: string; action?: React.ReactNode }) {
  return <div className="empty"><div className="empty-icon"><Clapperboard size={20} /></div><b>{title}</b><p>{detail}</p>{action}</div>;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [page, setPage] = useState<Page>(() => pageFromLocation());
  const navigatePage = (next: Page) => {
    setPage(next);
    const nextHash = '#' + encodeURIComponent(next);
    if (window.location.hash !== nextHash) window.history.pushState({ page: next }, '', nextHash);
  };
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!supabase) { setAuthLoading(false); return; }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthLoading(false); });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 3200); };
  if (!supabase) return <ConfigScreen />;
  if (authLoading) return <div className="loading-screen"><div className="brand-mark"><Zap size={19} fill="currentColor" /></div><span>Loading RantLoop…</span></div>;
  if (!session) return <AuthScreen onNotice={notify} />;

  return <div className="app-shell">
    <aside className={cn('sidebar', mobileOpen && 'sidebar-open')}>
      <div className="brand"><div className="brand-mark"><Zap size={18} fill="currentColor" /></div><span>rantloop</span><span className="brand-beta">BETA</span><button className="mobile-close" onClick={() => setMobileOpen(false)}><X size={18}/></button></div>
      <div className="workspace-switch"><div className="workspace-avatar">R</div><div><b>Everyday & School Rants</b><small>Personal workspace</small></div><ChevronDown size={15}/></div>
      <nav className="side-nav">
        {(['WORKSPACE', 'ASSETS', 'MANAGE'] as const).map(group => <div className="nav-group" key={group}>
          <div className="nav-label">{group}</div>
          {navigation.filter(item => item.group === group).map(item => {
            const Icon = item.icon;
            return <button key={item.label} className={cn('nav-item', page === item.label && 'active')} onClick={() => { navigatePage(item.label); setMobileOpen(false); }}>
              <Icon size={17}/><span>{item.label}</span>
            </button>;
          })}
        </div>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="usage-card"><div className="usage-top"><span>Daily target</span><b>0 / 5</b></div><div className="progress"><i style={{ width: '0%' }}/></div><small>Videos created today</small></div>
        <button className="nav-item help-item" onClick={() => notify('Help documentation is being prepared.')}><CircleHelp size={17}/> Help & support</button>
        <div className="user-card"><div className="user-avatar">{(session.user.email?.[0] || 'U').toUpperCase()}</div><div className="user-info"><b>{session.user.email?.split('@')[0] || 'Your account'}</b><small>{session.user.email}</small></div><button title="Sign out" onClick={() => supabase.auth.signOut()}><LogOut size={16}/></button></div>
      </div>
    </aside>
    {mobileOpen && <button className="mobile-scrim" onClick={() => setMobileOpen(false)} aria-label="Close navigation"/>}
    <main className="main-area">
      <header className="topbar"><button className="mobile-menu" onClick={() => setMobileOpen(true)}><Menu size={19}/></button><div className="breadcrumb">Workspace <span>/</span> <b>{page}</b></div><div className="topbar-right"><span className="system-status"><i/> Systems idle</span><button className="icon-button" title="Refresh data" onClick={() => setRefreshKey(v => v + 1)}><RefreshCw size={16}/></button><div className="top-avatar">{(session.user.email?.[0] || 'U').toUpperCase()}</div></div></header>
      <div className="page-content" key={page}>
        {page === 'Overview' && <Overview user={session.user} refreshKey={refreshKey} go={navigatePage} />}
        {page === 'Video Library' && <VideoLibrary user={session.user} refreshKey={refreshKey} notify={notify} onRefresh={()=>setRefreshKey(v=>v+1)}/>}
        {page === 'Scripts' && <Scripts user={session.user} refreshKey={refreshKey} notify={notify} onRefresh={()=>setRefreshKey(v=>v+1)}/>}
        {page === 'Footage Library' && <AssetLibrary user={session.user} kind="footage_assets" refreshKey={refreshKey} notify={notify} onRefresh={()=>setRefreshKey(v=>v+1)}/>}
        {page === 'Music Library' && <AssetLibrary user={session.user} kind="music_assets" refreshKey={refreshKey} notify={notify} onRefresh={()=>setRefreshKey(v=>v+1)}/>}
        {page === 'SFX Library' && <AssetLibrary user={session.user} kind="sfx_assets" refreshKey={refreshKey} notify={notify} onRefresh={()=>setRefreshKey(v=>v+1)}/>}
        {page === 'Meme Library' && <AssetLibrary user={session.user} kind="meme_assets" refreshKey={refreshKey} notify={notify} onRefresh={()=>setRefreshKey(v=>v+1)}/>}
        {page === 'Publishing History' && <Publishing user={session.user} refreshKey={refreshKey}/>}
        {page === 'Settings' && <SettingsPage user={session.user} notify={notify}/>}
      </div>
      <footer className="footer"><span>RantLoop <b>0.1.0</b></span><span>Built for the loop. <span className="footer-dot">•</span> All systems local to your workspace</span></footer>
    </main>
    {toast && <div className="toast"><Check size={16}/>{toast}</div>}
  </div>;
}

function ConfigScreen() {
  return <div className="auth-wrap"><div className="auth-card"><div className="brand-mark"><Zap size={19} fill="currentColor"/></div><h1>Connect your workspace</h1><p>Add the Supabase public project URL and publishable key to the web app environment before signing in.</p><code>VITE_SUPABASE_URL</code><code>VITE_SUPABASE_PUBLISHABLE_KEY</code></div></div>;
}
function AuthScreen({ onNotice }: { onNotice: (s: string) => void }) {
  const [mode, setMode] = useState<'signin'|'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [feedbackError, setFeedbackError] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setFeedback('');
    setFeedbackError(false);
    try {
      const result = mode === 'signin'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password });
      if (result.error) {
        setFeedback(result.error.message);
        setFeedbackError(true);
      } else if (mode === 'signup' && !result.data.session) {
        setFeedback('Account created. Check your inbox (and spam folder) for the confirmation email, then sign in.');
      } else if (mode === 'signup') {
        setFeedback('Account created successfully.');
      }
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
      setFeedbackError(true);
    } finally {
      setBusy(false);
    }
  }
  return <div className="auth-wrap"><div className="auth-card"><div className="brand"><div className="brand-mark"><Zap size={18} fill="currentColor"/></div><span>rantloop</span></div><div className="auth-kicker">YOUR CONTENT WORKFLOW</div><h1>{mode === 'signin' ? 'Welcome back.' : 'Create your workspace.'}</h1><p>Write, render and publish relatable everyday and school-life rants in one place.</p><form onSubmit={submit} className="auth-form"><label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" required/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters" minLength={8} required/></label><button className="primary-button full" disabled={busy}>{busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}<ArrowUpRight size={16}/></button></form>{feedback && <div className={feedbackError ? 'auth-feedback auth-feedback-error' : 'auth-feedback'} role="status">{feedback}</div>}<div className="auth-switch">{mode === 'signin' ? 'New to RantLoop?' : 'Already have an account?'} <button onClick={()=>setMode(mode === 'signin' ? 'signup' : 'signin')}>{mode === 'signin' ? 'Create an account' : 'Sign in'}</button></div><div className="secure-note"><ShieldCheck size={14}/> Your workspace is private and protected by Supabase Auth.</div></div></div>;
}

function PageHeading({ eyebrow, title, detail, action }: { eyebrow: string; title: string; detail: string; action?: React.ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{detail}</p></div>{action}</div>;
}
function useRows(table: string, user: User, refreshKey: number, order = 'created_at') {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setLoading(true);
    const selection = table === 'videos' ? '*, scripts(title,topic)' : '*';
    supabase!.from(table).select(selection).eq('user_id', user.id).order(order, { ascending: false }).limit(100)
      .then(({ data, error: err }) => { if (!live) return; setRows(data || []); setError(err?.message || ''); setLoading(false); }, (err: unknown) => { if (!live) return; setError(err instanceof Error ? err.message : 'Could not load workspace data.'); setLoading(false); });
    return () => { live = false; };
  }, [table, user.id, refreshKey, order]);
  return { rows, loading, error };
}
function Overview({ user, refreshKey, go }: { user: User; refreshKey: number; go: (p: Page)=>void }) {
  const scripts = useRows('scripts', user, refreshKey);
  const videos = useRows('videos', user, refreshKey);
  const videoRows = useMemo(() => dedupeVideos(videos.rows), [videos.rows]);
  const renders = useRows('render_jobs', user, refreshKey);
  const published = useRows('publishing_jobs', user, refreshKey);
  const done = videoRows.filter(v=>v.status==='rendered').length;
  const posted = published.rows.filter(v=>v.status==='succeeded').length;
  const stats = [
    { label: 'Videos rendered', value: done, note: 'Ready to publish', icon: Video },
    { label: 'Scripts created', value: scripts.rows.length, note: 'Across your workspace', icon: FileText },
    { label: 'Publishing actions', value: posted, note: 'Instagram + YouTube', icon: Activity },
    { label: 'Active render jobs', value: renders.rows.filter(v=>['queued','dispatched','running'].includes(v.status)).length, note: 'In the render queue', icon: Clapperboard },
  ];
  return <><PageHeading eyebrow="YOUR WORKSPACE" title="Good to see you." detail={shortDate()} action={<button className="primary-button" onClick={()=>go('Scripts')}><Plus size={16}/> Open script inbox</button>}/>
    <div className="welcome-strip"><div className="welcome-icon"><Sparkles size={19}/></div><div><b>Your next story starts here.</b><p>Turn everyday frustrations and school-life moments into funny short-form rants, then publish them to your platforms.</p></div><button onClick={()=>go('Scripts')}>Open script inbox <ArrowUpRight size={15}/></button></div>
    <div className="section-title"><div><h2>At a glance</h2><p>Live counts from your workspace</p></div><span className="live-label"><i/> LIVE DATA</span></div>
    <div className="stats-grid">{stats.map(({label,value,note,icon:Icon},i)=><div className="stat-card" key={label}><div className="stat-top"><span>{label}</span><div className="stat-icon"><Icon size={17}/></div></div><div className="stat-value">{scripts.loading||videos.loading?'—':value}</div><div className="stat-note">{note}</div></div>)}</div>
    <div className="dashboard-grid"><div className="panel recent-panel"><div className="panel-head"><div><h2>Recent videos</h2><p>Your latest production activity</p></div><button className="text-button" onClick={()=>go('Video Library')}>View library <ArrowUpRight size={14}/></button></div>{videos.loading?<div className="table-loading">Loading videos…</div>:videoRows.length===0?<Empty title="Nothing rendered yet" detail="Your finished videos will show up here once the render pipeline is connected." action={<button className="secondary-button" onClick={()=>go('Scripts')}>Start with a script</button>}/>:<div className="table-wrap"><table><thead><tr><th>VIDEO</th><th>STATUS</th><th>CREATED</th></tr></thead><tbody>{videoRows.slice(0,5).map(v=><tr key={v.id}><td><div className="video-name"><div className="mini-thumb"><Video size={15}/></div><span>{v.scripts?.title || v.scripts?.title || v.title || 'RantLoop video'}</span></div></td><td>{postingStatus(v)}</td><td className="muted-cell">{dateLabel(v.created_at)}</td></tr>)}</tbody></table></div>}</div>
      <div className="panel pipeline-panel"><div className="panel-head"><div><h2>Production pipeline</h2><p>From idea to upload</p></div><span className="pipeline-tag">5 / DAY</span></div><div className="pipeline-list">{[{n:'01',name:'Script inbox',desc:'ChatGPT prepares drafts and saves them to Supabase',icon:FileText},{n:'02',name:'Voiceover',desc:'Fish Audio creates narration',icon:AudioLines},{n:'03',name:'Video rendering',desc:'FFmpeg builds the Short / Reel',icon:Clapperboard},{n:'04',name:'Publishing',desc:'YouTube + Instagram',icon:Zap}].map(({n,name,desc,icon:Icon})=><div className="pipeline-step" key={n}><div className="pipeline-number">{n}</div><div className="pipeline-icon"><Icon size={16}/></div><div><b>{name}</b><small>{desc}</small></div><span className="pipeline-pending">Setup</span></div>)}</div><div className="pipeline-foot"><span><i/> Pipeline setup in progress</span><button onClick={()=>go('Settings')}>Configure <ArrowUpRight size={13}/></button></div></div></div>
  </>;
}
function VideoLibrary({user,refreshKey,notify,onRefresh}:{user:User;refreshKey:number;notify:(s:string)=>void;onRefresh:()=>void}) {
  const {rows,loading,error}=useRows('videos',user,refreshKey);
  const publishRows=useRows('publishing_jobs',user,refreshKey);
  const displayRows = useMemo(() => dedupeVideos(rows), [rows]);
  const jobsByVideo=useMemo(()=>{const map=new Map<string,Row[]>();for(const job of publishRows.rows){const list=map.get(String(job.video_id))||[];list.push(job);map.set(String(job.video_id),list);}return map;},[publishRows.rows]);
  function postingStatus(video:Row){const jobs=jobsByVideo.get(String(video.id))||[];const yt=jobs.find(j=>j.platform==='youtube');const ig=jobs.find(j=>j.platform==='instagram');const posted=(j?:Row)=>j?.status==='succeeded';const failed=(j?:Row)=>j?.status==='failed';const both=posted(yt)&&posted(ig);const partial=(posted(yt)&&failed(ig))||(posted(ig)&&failed(yt));const overall=both?'posted':partial?'partially posted':jobs.some(j=>j.status==='running')?'publishing':video.status;return <div className="publish-status-cell"><Status value={overall}/>{(yt||ig)&&<div className="publish-platform-lines">{[['YouTube',yt],['Instagram',ig]].map(([name,job]:any)=><div key={name} className={job?.status==='failed'?'publish-line-error':''}><b>{name}:</b> {job?.status==='succeeded'?'Posted':job?.status==='failed'?'Error — '+String(job.error||'publish failed').slice(0,90):job?.status==='running'?'Publishing…':'Not posted yet'}</div>)}</div>}</div>;
  }
  const [downloading,setDownloading]=useState('');
  const [publishing,setPublishing]=useState('');
  const [rerendering,setRerendering]=useState('');
  async function rerender(id:string) {
    setRerendering(id);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/render',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(data.session?.access_token||'')},body:JSON.stringify({video_id:id})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Re-render failed.');
      notify('Re-render queued. Your existing script and voiceover will be reused.');
      onRefresh();
    } catch(err){notify(err instanceof Error?err.message:'Could not re-render video.');}
    finally{setRerendering('');}
  }
  async function publish(id:string, platform:'youtube'|'instagram') {
    const actionKey=id+':'+platform;
    setPublishing(actionKey);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/publish',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(data.session?.access_token||'')},body:JSON.stringify({video_id:id,platform})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Publishing failed.');
      const outcome=result.results?.[platform];
      notify((platform==='youtube'?'YouTube':'Instagram')+': '+(outcome?.status||'started')+(outcome?.error?' — '+outcome.error:''));
      onRefresh();
    } catch(err){notify(err instanceof Error?err.message:'Could not publish to '+platform+'.');}
    finally{setPublishing('');}
  }
  async function download(id:string) {
    setDownloading(id);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/videos/'+id+'/file',{headers:{Authorization:'Bearer '+(data.session?.access_token||'')}});
      if(!response.ok){const result=await response.json();throw new Error(result.error||'Download failed.');}
      const blob=await response.blob();const objectUrl=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=objectUrl;anchor.download='rantloop-'+id+'.mp4';document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(objectUrl);
    } catch(err){notify(err instanceof Error?err.message:'Could not download video.');}
    finally{setDownloading('');}
  }
  return <><PageHeading eyebrow="LIBRARY" title="Your videos" detail="Every video you've created, rendered and queued for publishing."/><div className="panel"><div className="panel-head"><div><h2>All videos</h2><p>{displayRows.length} videos in your library</p></div><div className="panel-actions"><button className="secondary-button" onClick={()=>window.location.reload()}><RefreshCw size={14}/> Refresh</button></div></div>{loading?<div className="table-loading">Loading…</div>:error?<div className="inline-error">{error}</div> :displayRows.length===0?<Empty title="Your library is empty" detail="Generated videos will appear here after the first successful render."/>:<div className="table-wrap"><table><thead><tr><th>VIDEO</th><th>STATUS</th><th>CREATED</th><th>FILE</th><th>ACTIONS</th></tr></thead><tbody>{displayRows.map(v=><tr key={v.id}><td><div className="video-name"><div className="mini-thumb"><Video size={15}/></div><span>{v.scripts?.title || v.title || 'RantLoop video'}</span></div></td><td><Status value={v.status}/></td><td className="muted-cell">{dateLabel(v.created_at)}</td><td>{v.storage_key?<span className="file-ready"><Check size={13}/> Ready</span>:'—'}</td><td><div className="asset-actions">{v.storage_key&&<button className="secondary-button" disabled={downloading===v.id} onClick={()=>download(v.id)}>{downloading===v.id?'Preparing…':'Download'}</button>}{v.voiceover_id&&['rendered','failed','expired'].includes(v.status)&&<button className="secondary-button" disabled={rerendering===v.id} onClick={()=>rerender(v.id)}>{rerendering===v.id?'Queueing…':'Re-render'}</button>}{v.storage_key&&v.status==='rendered'&&<><button className="secondary-button" disabled={!!publishing} onClick={()=>publish(v.id,'youtube')}>{publishing===v.id+':youtube'?'Sending…':'Publish YouTube'}</button><button className="secondary-button" disabled={!!publishing} onClick={()=>publish(v.id,'instagram')}>{publishing===v.id+':instagram'?'Sending…':'Publish Instagram'}</button></>}</div></td></tr>)}</tbody></table></div>}</div></>;
}
function Scripts({user,refreshKey,notify,onRefresh}:{user:User;refreshKey:number;notify:(s:string)=>void;onRefresh:()=>void}) {
  const {rows,loading,error}=useRows('scripts',user,refreshKey);
  const voiceovers=useRows('voiceovers',user,refreshKey);
  const videos=useRows('videos',user,refreshKey);
  const [query,setQuery]=useState('');
  const [rendering,setRendering]=useState('');
  const [audioUrl,setAudioUrl]=useState('');
  const [audioLoading,setAudioLoading]=useState('');
  const [voiceoverAction,setVoiceoverAction]=useState('');
  const latestVoiceover=useMemo(()=>{const map=new Map();for(const v of voiceovers.rows)if(!map.has(v.script_id))map.set(v.script_id,v);return map;},[voiceovers.rows]);
  const latestVideo=useMemo(()=>{const map=new Map();for(const v of videos.rows)if(!map.has(v.voiceover_id))map.set(v.voiceover_id,v);return map;},[videos.rows]);
  const videoByScript=useMemo(()=>{const map=new Map();for(const v of dedupeVideos(videos.rows))map.set(v.script_id,v);return map;},[videos.rows]);
  const filtered=useMemo(()=>rows.filter(r=>(r.title+' '+r.topic+' '+r.narration).toLowerCase().includes(query.toLowerCase())),[rows,query]);
  async function listenToVoiceover(id:string) {
    if(audioLoading)return;
    setAudioLoading(id);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/voiceovers/'+id+'/file',{headers:{Authorization:'Bearer '+(data.session?.access_token||'')}});
      if(!response.ok){const result=await response.json();throw new Error(result.error||'Could not load voiceover audio.');}
      const blob=await response.blob();
      const nextUrl=URL.createObjectURL(blob);
      setAudioUrl(current=>{if(current)URL.revokeObjectURL(current);return nextUrl;});
    } catch(err){notify(err instanceof Error?err.message:'Could not load voiceover audio.');}
    finally{setAudioLoading('');}
  }
  async function deleteScript(script:Row) {
    if(!script.id||voiceoverAction)return;
    if(!window.confirm('Permanently delete this script, its voiceovers, and associated video records? This cannot be undone.'))return;
    setVoiceoverAction(script.id);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/scripts/'+script.id,{method:'DELETE',headers:{Authorization:'Bearer '+(data.session?.access_token||'')}});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Could not delete script.');
      notify('Script deleted.');
      onRefresh();
    } catch(err){notify(err instanceof Error?err.message:'Could not delete script.');}
    finally{setVoiceoverAction('');}
  }
  async function regenerateVoiceover(script:Row) {
    if(!script.id||voiceoverAction)return;
    setVoiceoverAction(script.id);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/voiceovers/regenerate',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(data.session?.access_token||'')},body:JSON.stringify({script_id:script.id})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Could not regenerate voiceover.');
      notify('Fresh voiceover generated. No video render was started.');
      onRefresh();
    } catch(err){notify(err instanceof Error?err.message:'Could not regenerate voiceover.');}
    finally{setVoiceoverAction('');}
  }
  async function renderScript(script:Row) {
    if(!script.id||rendering)return;
    setRendering(script.id);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/generate/voiceover',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(data.session?.access_token||'')},body:JSON.stringify({script_id:script.id})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Could not start voiceover and render.');
      notify(result.already_exists ? (result.status==='rendered' ? 'A video already exists for this script.' : 'A render is already in progress for this script.') : 'Voiceover generated. Video rendering has been queued.');
      onRefresh();
    } catch(err) {notify(err instanceof Error?err.message:'Could not start rendering.');}
    finally {setRendering('');}
  }
  const ready=rows.filter(r=>r.status==='draft'||r.status==='approved').length;
  return <><PageHeading eyebrow="CONTENT WORKSPACE" title="Script inbox" detail="Fresh everyday and school-life rant drafts arrive here from your scheduled ChatGPT task. Review a script, then send it to production." action={<button className="primary-button" onClick={onRefresh}><RefreshCw size={15}/> Sync scripts</button>}/>
    <div className="welcome-strip"><div className="welcome-icon"><FileText size={19}/></div><div><b>Your scripts are prepared for you.</b><p>ChatGPT writes the rant and its ready-to-post caption in the scheduled run. RantLoop reads both directly from Supabase — no in-app generation step.</p></div><span className="live-label"><i/> SUPABASE SYNC</span></div>
    <div className="panel"><div className="panel-head"><div><h2>Saved drafts</h2><p>{rows.length} total · {ready} ready for production</p></div><div className="search-box"><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search scripts…"/></div></div>
      {loading?<div className="table-loading">Syncing your scripts…</div>:error?<div className="inline-error">{error}</div>:filtered.length===0?<Empty title={query?'No matching scripts':'No scripts have arrived yet'} detail={query?'Try another search term.':'Your next scheduled script batch will appear here automatically. You can refresh this page after the task runs.'}/>:<div className="script-list">{filtered.map(s=><article className="script-row" key={s.id}><div className="script-file"><FileText size={18}/></div><div className="script-content"><b>{s.title || s.topic}</b><p>{s.hook || s.narration?.slice(0,160)}</p><div className="script-meta"><span>{s.topic}</span><span>{dateLabel(s.created_at)}</span><Status value={s.status}/>{latestVoiceover.get(s.id)&&<><span>Voiceover</span><Status value={latestVoiceover.get(s.id).status}/></>}{latestVoiceover.get(s.id)?.status==='succeeded'&&<button className="secondary-button" disabled={audioLoading===latestVoiceover.get(s.id).id} onClick={()=>listenToVoiceover(latestVoiceover.get(s.id).id)}>{audioLoading===latestVoiceover.get(s.id).id?'Loading audio…':'Load voiceover'}</button>}{latestVoiceover.get(s.id)&&latestVideo.get(latestVoiceover.get(s.id).id)&&<><span>Video</span><Status value={latestVideo.get(latestVoiceover.get(s.id).id).status}/></>}</div><p className="script-preview-text">{s.narration}</p><p className="script-preview-text"><b>Post caption:</b> {s.caption_text || "No saved caption yet."}</p></div><div className="asset-actions"><button className="secondary-button" disabled={Boolean(voiceoverAction)||Boolean(rendering)} onClick={()=>regenerateVoiceover(s)}>{voiceoverAction===s.id?'Working…':'Regenerate voiceover'}</button>{(s.status==='draft'||s.status==='approved')&&<button className="primary-button" disabled={Boolean(rendering)||videoByScript.get(s.id)?.status==='rendered'} onClick={()=>renderScript(s)}>{rendering===s.id?'Starting…':videoByScript.get(s.id)?.status==='rendered'?'Video created':videoByScript.get(s.id)?.status==='queued'||videoByScript.get(s.id)?.status==='rendering'?'Check / resume render':'Voiceover + render'}<AudioLines size={15}/></button>}<button className="icon-button" title="Delete script" disabled={Boolean(voiceoverAction)||Boolean(rendering)} onClick={()=>deleteScript(s)}><Trash2 size={16}/></button></div></article>)}</div>}
      {audioUrl&&<div className="panel" style={{marginTop:16,padding:16}}><div className="panel-head"><div><h2>Voiceover preview</h2><p>Listen to your generated narration.</p></div><button className="icon-button" onClick={()=>setAudioUrl(current=>{if(current)URL.revokeObjectURL(current);return '';})} title="Close player">×</button></div><audio controls preload="metadata" src={audioUrl} style={{width:'100%'}}/></div>}
    </div></>;
}
function AssetLibrary({user,kind,refreshKey,notify,onRefresh}:{user:User;kind:'footage_assets'|'music_assets'|'sfx_assets'|'meme_assets';refreshKey:number;notify:(s:string)=>void;onRefresh:()=>void}) {
  const {rows,loading,error}=useRows(kind,user,refreshKey);
  const [uploading,setUploading]=useState(false);
  const [uploadProgress,setUploadProgress]=useState('');
  const [managing,setManaging]=useState('');
  const [previewUrl,setPreviewUrl]=useState('');
  const footage=kind==='footage_assets';
  const music=kind==='music_assets';
  const sfx=kind==='sfx_assets';
  const meme=kind==='meme_assets';
  const title=footage?'Gameplay footage':music?'Background music':sfx?'Sound effects':'Meme images';
  const plural=footage?'gameplay clips':music?'music tracks':sfx?'sound effects':'meme images';
  const accept=footage?'video/mp4,video/webm,video/quicktime':music||sfx?'audio/mpeg,audio/mp4,audio/wav,audio/x-wav,audio/aac,audio/ogg,audio/flac':'image/png,image/jpeg,image/webp,image/gif';
  async function upload(files?:FileList|File[]) {
    const selected=Array.from(files||[]);
    if(!selected.length)return;
    const maxBytes=2*1024*1024*1024;
    const valid=selected.filter(file=>file.size>0&&file.size<=maxBytes);
    const skipped=selected.length-valid.length;
    if(!valid.length){notify('Each file must be larger than 0 bytes and no larger than 2 GB.');return;}
    setUploading(true);
    let succeeded=0;
    const failures:string[]=[];
    try {
      const {data}=await supabase!.auth.getSession();
      const token=data.session?.access_token||'';
      const chunkSize=8*1024*1024;
      for(let index=0;index<valid.length;index++){
        const file=valid[index];
        let uploadRef:{key:string;upload_id:string}|null=null;
        try {
          setUploadProgress('Starting '+(index+1)+'/'+valid.length+'…');
          const base=workerUrl+'/api/assets/multipart?kind='+encodeURIComponent(kind);
          const start=await fetch(base+'&action=initiate',{
            method:'POST',
            headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
            body:JSON.stringify({name:file.name,content_type:file.type||'application/octet-stream',size:file.size})
          });
          const started=await start.json();
          if(!start.ok)throw new Error(started.error||'Could not start upload.');
          uploadRef={key:started.key,upload_id:started.upload_id};
          const totalParts=Math.ceil(file.size/chunkSize);
          const uploadedParts:{part_number:number;etag:string}[]=[];
          for(let partNumber=1;partNumber<=totalParts;partNumber++){
            const startByte=(partNumber-1)*chunkSize;
            const chunk=file.slice(startByte,Math.min(startByte+chunkSize,file.size));
            setUploadProgress('File '+(index+1)+'/'+valid.length+' · part '+partNumber+'/'+totalParts);
            const query=new URLSearchParams({
              kind,action:'part',key:uploadRef.key,upload_id:uploadRef.upload_id,part_number:String(partNumber)
            });
            const partResponse=await fetch(workerUrl+'/api/assets/multipart?'+query.toString(),{
              method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},body:chunk
            });
            const partResult=await partResponse.json();
            if(!partResponse.ok)throw new Error(partResult.error||('Part '+partNumber+' failed.'));
            uploadedParts.push({part_number:partNumber,etag:partResult.etag});
          }
          setUploadProgress('Finishing '+(index+1)+'/'+valid.length+'…');
          const finishQuery=new URLSearchParams({kind,action:'complete',key:uploadRef.key,upload_id:uploadRef.upload_id});
          const finish=await fetch(workerUrl+'/api/assets/multipart?'+finishQuery.toString(),{
            method:'POST',
            headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
            body:JSON.stringify({parts:uploadedParts,original_name:file.name,content_type:file.type||'application/octet-stream'})
          });
          const finished=await finish.json();
          if(!finish.ok)throw new Error(finished.error||'Could not finish upload.');
          uploadRef=null;
          succeeded++;
        } catch(err){
          if(uploadRef){
            const cancelQuery=new URLSearchParams({kind,action:'abort',key:uploadRef.key,upload_id:uploadRef.upload_id});
            await fetch(workerUrl+'/api/assets/multipart?'+cancelQuery.toString(),{
              method:'POST',headers:{Authorization:'Bearer '+token}
            }).catch(()=>null);
          }
          failures.push(file.name+': '+(err instanceof Error?err.message:'upload failed'));
        }
      }
      const summary=[succeeded+' of '+selected.length+' files uploaded'];
      if(skipped)summary.push(skipped+' skipped (empty or over 2 GB)');
      if(failures.length)summary.push(failures.length+' failed');
      notify(summary.join(' · '));
      if(succeeded)onRefresh();
      if(failures.length)console.warn('RantLoop asset upload failures:',failures);
    } catch(err){notify(err instanceof Error?err.message:'Could not upload files.');}
    finally{setUploading(false);setUploadProgress('');}
  }
  async function manage(id:string,action:'toggle'|'delete',enabled?:boolean) {
    if(action==='delete'&&!window.confirm('Delete this asset and its stored file?'))return;
    setManaging(id);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/assets/manage',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(data.session?.access_token||'')},body:JSON.stringify({kind,id,action,enabled})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Could not update asset.');
      notify(action==='delete'?'Asset deleted.':'Asset status updated.');onRefresh();
    } catch(err){notify(err instanceof Error?err.message:'Could not update asset.');}
    finally{setManaging('');}
  }
  async function preview(id:string) {
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/assets/'+kind+'/'+id+'/file',{headers:{Authorization:'Bearer '+(data.session?.access_token||'')}});
      if(!response.ok){const result=await response.json();throw new Error(result.error||'Preview unavailable.');}
      const blob=await response.blob();
      const nextUrl=URL.createObjectURL(blob);
      setPreviewUrl(current=>{if(current)URL.revokeObjectURL(current);return nextUrl;});
    } catch(err){notify(err instanceof Error?err.message:'Could not preview asset.');}
  }
  const Icon=footage?Film:music?Music2:sfx?AudioLines:Sparkles;
  return <><PageHeading eyebrow="ASSET LIBRARY" title={title} detail={footage?'Manage the gameplay clips used behind your voiceovers.':music?'Manage background tracks mixed under narration.':sfx?'Upload short sound effects such as impacts, whooshes and reaction sounds.':'Upload reaction images and GIFs for timed meme overlays.'} action={<label className="primary-button upload-label"><CloudUpload size={16}/>{uploading?(uploadProgress||'Uploading…'):'Upload '+(footage?'footage':music?'music':sfx?'SFX':'meme image')+' files'}<input type="file" accept={accept} multiple disabled={uploading} onChange={e=>{const files=e.target.files;void upload(files?Array.from(files):[]);e.currentTarget.value='';}} hidden/></label>}/><div className="asset-summary"><div className="asset-summary-icon"><Icon size={19}/></div><div><b>{rows.length} {plural}</b><span>Private Backblaze B2 library · max 2 GB per file</span></div><div className="asset-summary-right"><span className="status status-good"><i/> Upload enabled</span></div></div><div className="panel"><div className="panel-head"><div><h2>{footage?'Footage collection':music?'Music collection':sfx?'SFX collection':'Meme collection'}</h2><p>Assets are selected from enabled files; filenames are visible to the script editor.</p></div></div>{loading?<div className="table-loading">Loading…</div>:error?<div className="inline-error">{error}</div>:rows.length===0?<Empty title={'No '+plural+' uploaded yet'} detail={'Upload '+(sfx?'MP3/WAV audio':meme?'PNG/JPG/WebP/GIF images':footage?'gameplay video':'music audio')+' to add files to your private asset library.'}/>:<div className="table-wrap"><table><thead><tr><th>FILE</th><th>USAGE</th><th>LAST USED</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><div className="video-name"><div className="mini-thumb"><Icon size={15}/></div><span>{r.original_name || r.storage_key}</span></div></td><td>{r.use_count || 0} times</td><td className="muted-cell">{dateLabel(r.last_used_at)}</td><td><Status value={r.enabled?'valid':'archived'}/></td><td><div className="asset-actions"><button className="secondary-button" disabled={managing===r.id} onClick={()=>preview(r.id)}>Preview</button><button className="secondary-button" disabled={managing===r.id} onClick={()=>manage(r.id,'toggle',!r.enabled)}>{r.enabled?'Disable':'Enable'}</button><button className="icon-button" title="Delete asset" disabled={managing===r.id} onClick={()=>manage(r.id,'delete')}><Archive size={15}/></button></div></td></tr>)}</tbody></table></div>}</div>{previewUrl&&<div className="panel" style={{marginTop:14,padding:16}}><div className="panel-head"><div><h2>Asset preview</h2><p>Private file preview.</p></div><button className="icon-button" onClick={()=>setPreviewUrl(current=>{if(current)URL.revokeObjectURL(current);return '';})} title="Close preview">×</button></div>{meme?<img src={previewUrl} alt="Meme asset preview" style={{maxWidth:'100%',maxHeight:360,objectFit:'contain',display:'block'}}/>:<audio controls preload="metadata" src={previewUrl} style={{width:'100%'}}/>}</div>}</>;
}
function Publishing({user,refreshKey}:{user:User;refreshKey:number}) {
  const {rows,loading,error}=useRows('publishing_jobs',user,refreshKey);
  return <><PageHeading eyebrow="DISTRIBUTION" title="Publishing history" detail="Track each platform independently. A failed upload never blocks the other one."/><div className="platform-cards"><div className="platform-card"><div className="platform-logo yt">▶</div><div><b>YouTube Shorts</b><span>{rows.filter(r=>r.platform==='youtube'&&r.status==='succeeded').length} published</span></div></div><div className="platform-card"><div className="platform-logo ig">◎</div><div><b>Instagram Reels</b><span>{rows.filter(r=>r.platform==='instagram'&&r.status==='succeeded').length} published</span></div></div></div><div className="panel"><div className="panel-head"><div><h2>All publishing jobs</h2><p>{rows.length} platform uploads recorded</p></div></div>{loading?<div className="table-loading">Loading…</div>:error?<div className="inline-error">{error}</div>:rows.length===0?<Empty title="No uploads yet" detail="Once publishing is connected, each YouTube and Instagram upload will be tracked here."/>:<div className="table-wrap"><table><thead><tr><th>PLATFORM</th><th>STATUS</th><th>CREATED</th><th>POST LINK</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><b className="platform-name">{r.platform==='youtube'?'▶ YouTube Shorts':'◎ Instagram Reels'}</b></td><td><Status value={r.status}/></td><td className="muted-cell">{dateLabel(r.created_at)}</td><td>{r.external_url?<a className="table-link" href={r.external_url} target="_blank" rel="noreferrer">View post <ArrowUpRight size={13}/></a>:'—'}</td></tr>)}</tbody></table></div>}</div></>;
}
function CredentialFields({user,notify}:{user:User;notify:(s:string)=>void}) {
  const [values,setValues]=useState({fish_audio:'',fish_audio_voice:'',youtube:'',instagram_ig_user_id:'',instagram_system_user_access_token:''});
  const [youtubeConnecting,setYoutubeConnecting]=useState(false);
  const [statuses,setStatuses]=useState<Row[]>([]);
  const [saving,setSaving]=useState('');
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    let live=true;
    supabase!.auth.getSession().then(async ({data})=>{
      try {
        const response=await fetch(workerUrl+'/api/credentials',{headers:{Authorization:'Bearer '+(data.session?.access_token||'')}});
        const result=await response.json();
        if(!response.ok) throw new Error(result.error||'Could not load credential status.');
        if(live)setStatuses(result.credentials||[]);
      } catch(err) { if(live)notify(err instanceof Error?err.message:'Could not load credential status.'); }
      finally { if(live)setLoading(false); }
    });
    return ()=>{live=false;};
  },[user.id]);
  async function save(provider:'fish_audio'|'fish_audio_voice'|'youtube') {
    const secret=values[provider].trim();
    if(!secret){notify('Enter the credential first.');return;}
    setSaving(provider);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/credentials',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(data.session?.access_token||'')},body:JSON.stringify({provider,secret})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Could not save credential.');
      setValues(v=>({...v,[provider]:''}));
      setStatuses(current=>[...current.filter(x=>x.provider!==provider),{provider,masked_hint:result.masked_hint,status:'unverified'}]);
      notify('Credential saved securely.');
    } catch(err) {notify(err instanceof Error?err.message:'Could not save credential.');}
    finally {setSaving('');}
  }
  async function connectYoutube() {
    let parsed: any;
    try { parsed = JSON.parse(values.youtube); }
    catch { notify('Paste the full contents of your downloaded Google OAuth JSON file first.'); return; }
    const credentials = parsed.web || parsed.installed || parsed;
    const clientId = String(credentials.client_id || '').trim();
    const clientSecret = String(credentials.client_secret || '').trim();
    if (!clientId || !clientSecret) { notify('The JSON must contain client_id and client_secret.'); return; }
    setYoutubeConnecting(true);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/youtube/connect',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(data.session?.access_token||'')},body:JSON.stringify({client_id:clientId,client_secret:clientSecret})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Could not start YouTube authorization.');
      if(!result.authorization_url)throw new Error('Google authorization URL was not returned.');
      window.location.assign(result.authorization_url);
    } catch(err) {
      notify(err instanceof Error?err.message:'Could not connect YouTube.');
      setYoutubeConnecting(false);
    }
  }
  const [instagramTesting,setInstagramTesting]=useState(false);
  const [instagramTestResults,setInstagramTestResults]=useState<Row[]>([]);
  async function testInstagram() {
    setInstagramTesting(true);
    setInstagramTestResults([]);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/instagram/test',{method:'POST',headers:{Authorization:'Bearer '+(data.session?.access_token||'')}});
      const result=await response.json();
      if(!response.ok) throw new Error(result.error||'Instagram connection test failed.');
      setInstagramTestResults(result.checks||[]);
    } catch(err) {
      setInstagramTestResults([{name:'Connection test',status:'failed',detail:err instanceof Error?err.message:'Could not test Instagram connection.'}]);
    } finally {setInstagramTesting(false);}
  }
  async function saveInstagram() {
    const igUserId=values.instagram_ig_user_id.trim();
    const token=values.instagram_system_user_access_token.trim();
    if(!igUserId || !token){notify('Enter both the Instagram user ID and system-user access token.');return;}
    if(!/^\d+$/.test(igUserId)){notify('Instagram user ID should contain digits only.');return;}
    setSaving('instagram');
    try {
      const {data}=await supabase!.auth.getSession();
      const secret=JSON.stringify({ig_user_id:igUserId,system_user_access_token:token});
      const response=await fetch(workerUrl+'/api/credentials',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(data.session?.access_token||'')},body:JSON.stringify({provider:'instagram',secret})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Could not save Instagram connection.');
      setValues(v=>({...v,instagram_system_user_access_token:''}));
      setStatuses(current=>[...current.filter(x=>x.provider!=='instagram'),{provider:'instagram',masked_hint:result.masked_hint,status:'unverified'}]);
      notify('Instagram connection saved securely.');
    } catch(err) {notify(err instanceof Error?err.message:'Could not save Instagram connection.');}
    finally {setSaving('');}
  }
  const fields=[
    {key:'fish_audio' as const,label:'Fish Audio API key',detail:'Used to generate narration',placeholder:'Paste Fish Audio API key'},
    {key:'fish_audio_voice' as const,label:'Fish Audio voice / model ID',detail:'The voice model ID to use for narration',placeholder:'Paste your Fish Audio voice ID'},
    {key:'youtube' as const,label:'YouTube publishing connection',detail:'Paste your downloaded Google OAuth client JSON, then authorize your YouTube channel. The secret is encrypted server-side.',placeholder:'Paste the full contents of your downloaded client_secret_*.json file',multiline:true},
  ];
  return <div className="credential-fields">{fields.map(field=>{
    const status=statuses.find(item=>item.provider===field.key);
    return <div className="credential-row" key={field.key}><div className="credential-copy"><b>{field.label}</b><span>{field.detail}</span><small>{loading?'Checking…':status?('Saved · '+(status.masked_hint||'••••')+' · '+status.status):'Not connected'}</small></div><div className="credential-input">{field.multiline?<><textarea rows={4} autoComplete="off" spellCheck={false} value={values[field.key]} onChange={e=>setValues(v=>({...v,[field.key]:e.target.value}))} placeholder={field.placeholder}/><button className="secondary-button" onClick={()=>void connectYoutube()} disabled={youtubeConnecting}>{youtubeConnecting?'Opening Google…':'Connect YouTube'}</button></>:<><input type="password" autoComplete="off" value={values[field.key]} onChange={e=>setValues(v=>({...v,[field.key]:e.target.value}))} placeholder={field.placeholder}/><button className="secondary-button" onClick={()=>save(field.key)} disabled={saving===field.key}>{saving===field.key?'Saving…':'Save'}</button></>}</div></div>;
  })}
    <div className="credential-row">
      <div className="credential-copy"><b>Instagram publishing connection</b><span>Enter your Instagram professional account ID and Meta System User Access Token. The token is encrypted before storage.</span><small>{loading?'Checking…':statuses.some(item=>item.provider==='instagram')?('Saved · '+(statuses.find(item=>item.provider==='instagram')?.masked_hint||'••••')+' · '+(statuses.find(item=>item.provider==='instagram')?.status||'unverified')):'Not connected'}</small></div>
      <div className="credential-input" style={{display:'grid',gridTemplateColumns:'1fr',gap:8}}>
        <input type="text" autoComplete="off" spellCheck={false} value={values.instagram_ig_user_id} onChange={e=>setValues(v=>({...v,instagram_ig_user_id:e.target.value}))} placeholder="Instagram professional account ID"/>
        <input type="password" autoComplete="new-password" value={values.instagram_system_user_access_token} onChange={e=>setValues(v=>({...v,instagram_system_user_access_token:e.target.value}))} placeholder="Meta System User Access Token (EAA…)"/>
        <button className="secondary-button" onClick={()=>void saveInstagram()} disabled={saving==='instagram'}>{saving==='instagram'?'Saving…':'Save Instagram connection'}</button>
        <button className="secondary-button" onClick={()=>void testInstagram()} disabled={instagramTesting}>{instagramTesting?'Testing…':'Test Instagram API (safe)'}</button>
        {instagramTestResults.length>0&&<div className="service-footnote" style={{display:'grid',gap:6}}>
          <b>Connection test results · no Reel was published and no DM was sent</b>
          {instagramTestResults.map((item,i)=><div key={i}><b>{item.status==='passed'?'✓':item.status==='failed'?'✕':'—'} {item.name}:</b> {item.detail}</div>)}
        </div>}
      </div>
    </div>
  </div>;
}

function SettingsPage({user,notify}:{user:User;notify:(s:string)=>void}) {
  const [settings,setSettings]=useState<Row|null>(null);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [audioSaveStatus,setAudioSaveStatus]=useState<'saved'|'saving'|'error'>('saved');
  const savedAudioRef=useRef('');
  const audioSaveSequence=useRef(0);

  const audioValues=(value:Row)=>({
    voice_volume_db:Number(value.voice_volume_db ?? 0),
    music_volume_db:Number(value.music_volume_db ?? -18),
    master_volume_percent:Number(value.master_volume_percent ?? 150),
  });

  useEffect(()=>{
    let live=true;
    supabase!.from('automation_settings').select('*').eq('user_id',user.id).maybeSingle().then(({data,error})=>{
      if(!live)return;
      if(error){
        setLoading(false);
        notify('Could not load audio settings: '+error.message);
        return;
      }
      const next:Row=data?{...data}:{user_id:user.id,enabled:false,auto_publish:false,daily_target:5,schedule_times:['09:00','13:00','17:00','20:00','22:00'],music_volume_db:-18,voice_volume_db:0,master_volume_percent:150};
      Object.assign(next,audioValues(next));
      savedAudioRef.current=JSON.stringify(audioValues(next));
      setSettings(next);
      setLoading(false);
    });
    return ()=>{live=false;};
  },[user.id]);

  // Persist audio slider changes automatically after the user stops dragging.
  // The Save changes button remains available for any other settings on this page.
  useEffect(()=>{
    if(loading||!settings)return;
    const audio=audioValues(settings);
    const key=JSON.stringify(audio);
    if(key===savedAudioRef.current)return;
    const attempt=++audioSaveSequence.current;
    setAudioSaveStatus('saving');
    const timer=window.setTimeout(async()=>{
      const {error}=await supabase!.from('automation_settings')
        .update({...audio,updated_at:new Date().toISOString()})
        .eq('user_id',user.id);
      if(attempt!==audioSaveSequence.current)return;
      if(error){
        setAudioSaveStatus('error');
        notify('Audio settings could not be saved: '+error.message);
      }else{
        savedAudioRef.current=key;
        setAudioSaveStatus('saved');
      }
    },500);
    return ()=>window.clearTimeout(timer);
  },[settings?.voice_volume_db,settings?.music_volume_db,settings?.master_volume_percent,loading,user.id]);

  async function save() {
    if(!settings)return;
    setSaving(true);
    const {error}=await supabase!.from('automation_settings')
      .upsert({...settings,user_id:user.id,updated_at:new Date().toISOString()},{onConflict:'user_id'});
    setSaving(false);
    if(error){
      setAudioSaveStatus('error');
      notify(error.message);
    }else{
      savedAudioRef.current=JSON.stringify(audioValues(settings));
      audioSaveSequence.current+=1;
      setAudioSaveStatus('saved');
      notify('Settings saved.');
    }
  }

  const update=(key:string,value:any)=>setSettings(s=>s?{...s,[key]:value}:s);
  if(loading||!settings)return <div className="table-loading">Loading settings…</div>;
  return <><PageHeading eyebrow="PREFERENCES" title="Settings" detail="Manage narration, audio mix and publishing connections." action={<button className="primary-button" onClick={save} disabled={saving}>{saving?'Saving…':'Save changes'}<Check size={15}/></button>}/><div className="settings-layout"><div className="settings-main">
    <section className="panel settings-panel"><div className="settings-heading"><div className="settings-icon"><AudioLines size={18}/></div><div><h2>Audio mix</h2><p>Adjust the voice, background music and overall output level.</p></div></div>
      <div className="range-row"><div><b>Master volume</b><span>{Number(settings.master_volume_percent ?? 150)}%</span></div><input aria-label="Master volume" type="range" min="50" max="200" step="5" value={Number(settings.master_volume_percent ?? 150)} onChange={e=>update('master_volume_percent',Number(e.target.value))}/></div>
      <div className="range-row"><div><b>Voiceover volume</b><span>{Number(settings.voice_volume_db)} dB</span></div><input aria-label="Voiceover volume" type="range" min="-6" max="6" step="1" value={Number(settings.voice_volume_db)} onChange={e=>update('voice_volume_db',Number(e.target.value))}/></div>
      <div className="range-row"><div><b>Background music volume</b><span>{Number(settings.music_volume_db)} dB</span></div><input aria-label="Background music volume" type="range" min="-30" max="-8" step="1" value={Number(settings.music_volume_db)} onChange={e=>update('music_volume_db',Number(e.target.value))}/></div>
      <div className="service-footnote"><ShieldCheck size={14}/>{audioSaveStatus==='saving'?'Audio mix auto-saving…':audioSaveStatus==='error'?'Audio mix could not be saved. Check your connection.':'Audio mix auto-saved. New settings apply to the next render.'}</div>
    </section>
    <section className="panel settings-panel"><div className="settings-heading"><div className="settings-icon"><Sparkles size={18}/></div><div><h2>Connected services</h2><p>Fish Audio handles narration. YouTube and Instagram are used only when you choose to publish.</p></div></div><CredentialFields user={user} notify={notify}/><div className="service-footnote"><ShieldCheck size={14}/> Credentials are encrypted with AES-256-GCM before database storage and are never exposed back to the browser.</div></section>
    </div><aside className="settings-aside"><div className="panel settings-tip"><div className="tip-icon"><ShieldCheck size={19}/></div><b>Your keys stay private.</b><p>Provider secrets are never meant to be stored in browser storage or sent directly to the database from the frontend.</p></div><div className="panel settings-tip"><div className="tip-icon"><Clock3 size={19}/></div><b>Daily script delivery.</b><p>New drafts are written by your scheduled ChatGPT task and saved to the Script Inbox. Refresh to sync a batch that arrived while the app was open.</p></div></aside></div></>;
}
