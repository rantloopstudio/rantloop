import { FormEvent, useEffect, useMemo, useState } from 'react';
import { createClient, Session, User } from '@supabase/supabase-js';
import {
  Activity, Archive, ArrowDownRight, ArrowUpRight, AudioLines, Check, ChevronDown,
  CircleHelp, Clapperboard, Clock3, CloudUpload, FileText, Film, Gauge, History,
  LayoutDashboard, LogOut, Menu, Music2, Plus, RefreshCw, Search, Settings2,
  ShieldCheck, Sparkles, Video, X, Zap,
} from 'lucide-react';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;
const workerUrl = ((import.meta.env.VITE_WORKER_URL as string | undefined) || '').replace(/\/$/, '');

type Page = 'Overview' | 'Generate' | 'Video Library' | 'Scripts' | 'Footage Library' | 'Music Library' | 'Publishing History' | 'Settings';
type Row = Record<string, any>;
const validPages: Page[] = ['Overview', 'Generate', 'Video Library', 'Scripts', 'Footage Library', 'Music Library', 'Publishing History', 'Settings'];
function pageFromLocation(): Page {
  const candidate = decodeURIComponent(window.location.hash.replace(/^#\/?/, ''));
  return validPages.includes(candidate as Page) ? candidate as Page : 'Overview';
}
const navigation: { label: Page; icon: typeof LayoutDashboard; group: string }[] = [
  { label: 'Overview', icon: LayoutDashboard, group: 'WORKSPACE' },
  { label: 'Generate', icon: Sparkles, group: 'WORKSPACE' },
  { label: 'Video Library', icon: Video, group: 'WORKSPACE' },
  { label: 'Scripts', icon: FileText, group: 'WORKSPACE' },
  { label: 'Footage Library', icon: Film, group: 'ASSETS' },
  { label: 'Music Library', icon: Music2, group: 'ASSETS' },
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
      <div className="workspace-switch"><div className="workspace-avatar">R</div><div><b>Internet Culture Rants</b><small>Personal workspace</small></div><ChevronDown size={15}/></div>
      <nav className="side-nav">
        {(['WORKSPACE', 'ASSETS', 'MANAGE'] as const).map(group => <div className="nav-group" key={group}>
          <div className="nav-label">{group}</div>
          {navigation.filter(item => item.group === group).map(item => {
            const Icon = item.icon;
            return <button key={item.label} className={cn('nav-item', page === item.label && 'active')} onClick={() => { navigatePage(item.label); setMobileOpen(false); }}>
              <Icon size={17}/><span>{item.label}</span>{item.label === 'Generate' && <span className="nav-shortcut">⌘ K</span>}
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
        {page === 'Generate' && <Generate user={session.user} notify={notify} onRefresh={()=>setRefreshKey(v=>v+1)}/>}
        {page === 'Video Library' && <VideoLibrary user={session.user} refreshKey={refreshKey} notify={notify} onRefresh={()=>setRefreshKey(v=>v+1)}/>}
        {page === 'Scripts' && <Scripts user={session.user} refreshKey={refreshKey} notify={notify}/>}
        {page === 'Footage Library' && <AssetLibrary user={session.user} kind="footage_assets" refreshKey={refreshKey} notify={notify} onRefresh={()=>setRefreshKey(v=>v+1)}/>}
        {page === 'Music Library' && <AssetLibrary user={session.user} kind="music_assets" refreshKey={refreshKey} notify={notify} onRefresh={()=>setRefreshKey(v=>v+1)}/>}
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
  return <div className="auth-wrap"><div className="auth-card"><div className="brand"><div className="brand-mark"><Zap size={18} fill="currentColor"/></div><span>rantloop</span></div><div className="auth-kicker">YOUR CONTENT WORKFLOW</div><h1>{mode === 'signin' ? 'Welcome back.' : 'Create your workspace.'}</h1><p>Research, write, render and publish internet-culture rants in one place.</p><form onSubmit={submit} className="auth-form"><label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" required/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters" minLength={8} required/></label><button className="primary-button full" disabled={busy}>{busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}<ArrowUpRight size={16}/></button></form>{feedback && <div className={feedbackError ? 'auth-feedback auth-feedback-error' : 'auth-feedback'} role="status">{feedback}</div>}<div className="auth-switch">{mode === 'signin' ? 'New to RantLoop?' : 'Already have an account?'} <button onClick={()=>setMode(mode === 'signin' ? 'signup' : 'signin')}>{mode === 'signin' ? 'Create an account' : 'Sign in'}</button></div><div className="secure-note"><ShieldCheck size={14}/> Your workspace is private and protected by Supabase Auth.</div></div></div>;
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
  const renders = useRows('render_jobs', user, refreshKey);
  const published = useRows('publishing_jobs', user, refreshKey);
  const done = videos.rows.filter(v=>v.status==='rendered').length;
  const posted = published.rows.filter(v=>v.status==='succeeded').length;
  const stats = [
    { label: 'Videos rendered', value: done, note: 'Ready to publish', icon: Video },
    { label: 'Scripts created', value: scripts.rows.length, note: 'Across your workspace', icon: FileText },
    { label: 'Publishing actions', value: posted, note: 'Instagram + YouTube', icon: Activity },
    { label: 'Active render jobs', value: renders.rows.filter(v=>['queued','dispatched','running'].includes(v.status)).length, note: 'In the render queue', icon: Clapperboard },
  ];
  return <><PageHeading eyebrow="YOUR WORKSPACE" title="Good to see you." detail={shortDate()} action={<button className="primary-button" onClick={()=>go('Generate')}><Plus size={16}/> New video</button>}/>
    <div className="welcome-strip"><div className="welcome-icon"><Sparkles size={19}/></div><div><b>Your next story starts here.</b><p>Turn a viral situation, meme, celebrity moment, tech story or gaming topic into a short-form rant, then publish it to both platforms.</p></div><button onClick={()=>go('Generate')}>Create a video <ArrowUpRight size={15}/></button></div>
    <div className="section-title"><div><h2>At a glance</h2><p>Live counts from your workspace</p></div><span className="live-label"><i/> LIVE DATA</span></div>
    <div className="stats-grid">{stats.map(({label,value,note,icon:Icon},i)=><div className="stat-card" key={label}><div className="stat-top"><span>{label}</span><div className="stat-icon"><Icon size={17}/></div></div><div className="stat-value">{scripts.loading||videos.loading?'—':value}</div><div className="stat-note">{note}</div></div>)}</div>
    <div className="dashboard-grid"><div className="panel recent-panel"><div className="panel-head"><div><h2>Recent videos</h2><p>Your latest production activity</p></div><button className="text-button" onClick={()=>go('Video Library')}>View library <ArrowUpRight size={14}/></button></div>{videos.loading?<div className="table-loading">Loading videos…</div>:videos.rows.length===0?<Empty title="Nothing rendered yet" detail="Your finished videos will show up here once the render pipeline is connected." action={<button className="secondary-button" onClick={()=>go('Generate')}>Start with a script</button>}/>:<div className="table-wrap"><table><thead><tr><th>VIDEO</th><th>STATUS</th><th>CREATED</th></tr></thead><tbody>{videos.rows.slice(0,5).map(v=><tr key={v.id}><td><div className="video-name"><div className="mini-thumb"><Video size={15}/></div><span>{v.scripts?.title || v.scripts?.title || v.title || 'Internet-culture rant video'}</span></div></td><td><Status value={v.status}/></td><td className="muted-cell">{dateLabel(v.created_at)}</td></tr>)}</tbody></table></div>}</div>
      <div className="panel pipeline-panel"><div className="panel-head"><div><h2>Production pipeline</h2><p>From idea to upload</p></div><span className="pipeline-tag">5 / DAY</span></div><div className="pipeline-list">{[{n:'01',name:'Script generation',desc:'Groq researches the topic and writes the rant',icon:FileText},{n:'02',name:'Voiceover',desc:'Fish Audio creates narration',icon:AudioLines},{n:'03',name:'Video rendering',desc:'FFmpeg builds the Short / Reel',icon:Clapperboard},{n:'04',name:'Publishing',desc:'YouTube + Instagram',icon:Zap}].map(({n,name,desc,icon:Icon})=><div className="pipeline-step" key={n}><div className="pipeline-number">{n}</div><div className="pipeline-icon"><Icon size={16}/></div><div><b>{name}</b><small>{desc}</small></div><span className="pipeline-pending">Setup</span></div>)}</div><div className="pipeline-foot"><span><i/> Pipeline setup in progress</span><button onClick={()=>go('Settings')}>Configure <ArrowUpRight size={13}/></button></div></div></div>
  </>;
}
function Generate({ user, notify, onRefresh }: { user: User; notify: (s:string)=>void; onRefresh:()=>void }) {
  const [topic,setTopic]=useState('');
  const [tone,setTone]=useState('Funny + relatable');
  const [length,setLength]=useState('30–40 seconds');
  const [busy,setBusy]=useState(false);
  const [lastScript,setLastScript]=useState<Row|null>(null);
  const [renderBusy,setRenderBusy]=useState(false);
  async function createDraft(e:FormEvent) {
    e.preventDefault();
    if (!topic.trim()) return;
    setBusy(true);
    try {
      const { data } = await supabase!.auth.getSession();
      const response = await fetch(workerUrl+'/api/generate/script',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${data.session?.access_token || ''}`},body:JSON.stringify({topic,tone,length})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Script generation failed');
      setLastScript(result.script); onRefresh(); notify('Script saved. Review it, then generate the voiceover.'); setTopic('');
    } catch (err) { notify(err instanceof Error ? err.message : 'Could not generate script.'); }
    finally { setBusy(false); }
  }
  async function createVoiceover() {
    if (!lastScript?.id) return;
    setRenderBusy(true);
    try {
      const { data } = await supabase!.auth.getSession();
      const response = await fetch('/api/generate/voiceover', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token || '') }, body: JSON.stringify({ script_id: lastScript.id }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Voiceover generation failed');
      onRefresh(); notify('Voiceover created. Render job dispatched.');
    } catch (err) { notify(err instanceof Error ? err.message : 'Could not start rendering.'); }
    finally { setRenderBusy(false); }
  }
  return <><PageHeading eyebrow="CREATE" title="Make something worth watching." detail="Give the story idea. RantLoop handles the production flow."/><div className="generate-layout"><form className="panel generate-form" onSubmit={createDraft}><div className="form-section-title"><div className="step-chip">01</div><div><b>What's the rant about?</b><p>Cover any internet moment, meme, public situation, creator story, tech news or gaming topic.</p></div></div><label className="field-label">VIDEO IDEA<textarea value={topic} onChange={e=>setTopic(e.target.value)} placeholder="Example: When your friend says 'one last game' and keeps you online for 3 more hours…" rows={5} required/></label><div className="form-two"><label className="field-label">TONE<select value={tone} onChange={e=>setTone(e.target.value)}><option>Funny + relatable</option><option>Chaotic storytelling</option><option>Unfiltered rant</option><option>Dry humour</option></select></label><label className="field-label">VIDEO LENGTH<select value={length} onChange={e=>setLength(e.target.value)}><option>25–30 seconds</option><option>30–40 seconds</option><option>40–45 seconds</option></select></label></div><div className="generate-footer"><span><ShieldCheck size={14}/> Original scripts. No copied creator content.</span><button className="primary-button" disabled={busy || !topic.trim()}>{busy?'Generating…':'Generate script'}<Sparkles size={16}/></button></div></form><div className="generate-aside">{lastScript && <div className="panel script-preview-card"><div className="preview-top"><span>GENERATED SCRIPT</span><Status value={lastScript.status}/></div><h3>{lastScript.title}</h3><p className="script-preview-hook">{lastScript.hook}</p><p className="script-preview-text">{lastScript.narration}</p><button className="primary-button full" onClick={createVoiceover} disabled={renderBusy}>{renderBusy?'Creating voiceover…':'Generate voiceover + render'}<AudioLines size={16}/></button></div>}<div className="panel preview-card"><div className="preview-top"><span>OUTPUT PREVIEW</span><span className="preview-dot"/></div><div className="phone-preview"><div className="phone-screen"><div className="game-sky"><div className="game-platform p1"/><div className="game-platform p2"/><div className="game-player"/></div><div className="caption-preview">BRO, WHY DOES THIS<br/><em>ALWAYS HAPPEN?</em></div><div className="phone-controls"><i/><i/><i/></div></div></div><div className="preview-caption"><b>9:16 vertical format</b><span>Gameplay · Voiceover · Captions · Music</span></div></div><div className="note-card"><Zap size={16}/><div><b>One render. Two platforms.</b><p>The same finished MP4 is used for your Instagram Reel and YouTube Short.</p></div></div></div></div></>;
}
function VideoLibrary({user,refreshKey,notify,onRefresh}:{user:User;refreshKey:number;notify:(s:string)=>void;onRefresh:()=>void}) {
  const {rows,loading,error}=useRows('videos',user,refreshKey);
  const [downloading,setDownloading]=useState('');
  const [publishing,setPublishing]=useState('');
  async function publish(id:string) {
    setPublishing(id);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/publish',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(data.session?.access_token||'')},body:JSON.stringify({video_id:id})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Publishing failed.');
      const statuses=Object.entries(result.results||{}).map(([platform,value]:[string,any])=>platform+': '+value.status+(value.error?' — '+value.error:''));
      notify(statuses.join(' · ')||'Publishing jobs started.');onRefresh();
    } catch(err){notify(err instanceof Error?err.message:'Could not publish video.');}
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
  return <><PageHeading eyebrow="LIBRARY" title="Your videos" detail="Every video you've created, rendered and queued for publishing."/><div className="panel"><div className="panel-head"><div><h2>All videos</h2><p>{rows.length} videos in your library</p></div><div className="panel-actions"><button className="secondary-button" onClick={()=>window.location.reload()}><RefreshCw size={14}/> Refresh</button></div></div>{loading?<div className="table-loading">Loading…</div>:error?<div className="inline-error">{error}</div>:rows.length===0?<Empty title="Your library is empty" detail="Generated videos will appear here after the first successful render."/>:<div className="table-wrap"><table><thead><tr><th>VIDEO</th><th>STATUS</th><th>CREATED</th><th>FILE</th><th>ACTIONS</th></tr></thead><tbody>{rows.map(v=><tr key={v.id}><td><div className="video-name"><div className="mini-thumb"><Video size={15}/></div><span>{v.scripts?.title || v.title || 'Roblox rant video'}</span></div></td><td><Status value={v.status}/></td><td className="muted-cell">{dateLabel(v.created_at)}</td><td>{v.storage_key?<span className="file-ready"><Check size={13}/> Ready</span>:'—'}</td><td>{v.storage_key&&<div className="asset-actions"><button className="secondary-button" disabled={downloading===v.id} onClick={()=>download(v.id)}>{downloading===v.id?'Preparing…':'Download'}</button>{v.status==='rendered'&&<button className="secondary-button" disabled={publishing===v.id} onClick={()=>publish(v.id)}>{publishing===v.id?'Starting…':'Publish'}</button>}</div>}</td></tr>)}</tbody></table></div>}</div></>;
}
function Scripts({user,refreshKey,notify}:{user:User;refreshKey:number;notify:(s:string)=>void}) {
  const {rows,loading,error}=useRows('scripts',user,refreshKey);
  const [query,setQuery]=useState('');
  const filtered=useMemo(()=>rows.filter(r=>(r.title+' '+r.topic+' '+r.narration).toLowerCase().includes(query.toLowerCase())),[rows,query]);
  async function archive(id:string) { const {error}=await supabase!.from('scripts').update({status:'archived'}).eq('id',id).eq('user_id',user.id); if(error)notify(error.message); else notify('Script archived.'); }
  return <><PageHeading eyebrow="CONTENT" title="Script library" detail="Your story ideas and approved narrations, all in one place."/><div className="panel"><div className="panel-head"><div><h2>All scripts</h2><p>{rows.length} saved scripts</p></div><div className="search-box"><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search scripts…"/></div></div>{loading?<div className="table-loading">Loading…</div>:error?<div className="inline-error">{error}</div>:filtered.length===0?<Empty title="No scripts found" detail={query?'Try another search term.':'Your generated scripts will appear here.'}/>:<div className="script-list">{filtered.map(s=><article className="script-row" key={s.id}><div className="script-file"><FileText size={18}/></div><div className="script-content"><b>{s.title || s.topic}</b><p>{s.hook || s.narration?.slice(0,160)}</p><div className="script-meta"><span>{dateLabel(s.created_at)}</span><Status value={s.status}/></div></div>{s.status!=='archived'&&<button className="icon-button" title="Archive script" onClick={()=>archive(s.id)}><Archive size={16}/></button>}</article>)}</div>}</div></>;
}
function AssetLibrary({user,kind,refreshKey,notify,onRefresh}:{user:User;kind:'footage_assets'|'music_assets';refreshKey:number;notify:(s:string)=>void;onRefresh:()=>void}) {
  const {rows,loading,error}=useRows(kind,user,refreshKey);
  const [uploading,setUploading]=useState(false);
  const [managing,setManaging]=useState('');
  const footage=kind==='footage_assets';
  async function upload(file?:File) {
    if(!file)return;
    if(file.size>40*1024*1024){notify('File must be under 40 MB.');return;}
    setUploading(true);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch(workerUrl+'/api/assets/upload?kind='+kind+'&name='+encodeURIComponent(file.name),{
        method:'POST',headers:{Authorization:'Bearer '+(data.session?.access_token||''),'Content-Type':file.type},body:file
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Upload failed.');
      notify('Asset uploaded to your private library.');onRefresh();
    } catch(err){notify(err instanceof Error?err.message:'Could not upload asset.');}
    finally{setUploading(false);}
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
  const accept=footage?'video/mp4,video/webm,video/quicktime':'audio/mpeg,audio/mp4,audio/wav,audio/x-wav,audio/aac,audio/ogg';
  return <><PageHeading eyebrow="ASSET LIBRARY" title={footage?'Gameplay footage':'Background music'} detail={footage?'Manage the gameplay clips used behind your voiceovers.':'Manage music tracks mixed quietly under each narration.'} action={<label className="primary-button upload-label"><CloudUpload size={16}/>{uploading?'Uploading…':'Upload '+(footage?'footage':'music')}<input type="file" accept={accept} disabled={uploading} onChange={e=>{const file=e.target.files?.[0];void upload(file);e.currentTarget.value='';}} hidden/></label>}/><div className="asset-summary"><div className="asset-summary-icon">{footage?<Film size={19}/>:<Music2 size={19}/>}</div><div><b>{rows.length} {footage?'gameplay clips':'music tracks'}</b><span>Stored in your private Backblaze B2 library · max 40 MB each</span></div><div className="asset-summary-right"><span className="status status-good"><i/> Upload ready when Backblaze B2 is configured</span></div></div><div className="panel"><div className="panel-head"><div><h2>{footage?'Footage collection':'Music collection'}</h2><p>Least-recently-used assets are selected first to reduce repeats.</p></div></div>{loading?<div className="table-loading">Loading…</div>:error?<div className="inline-error">{error}</div>:rows.length===0?<Empty title={footage?'No gameplay uploaded yet':'No music uploaded yet'} detail="Upload a file to add it to your private Backblaze B2 asset library."/>:<div className="table-wrap"><table><thead><tr><th>FILE</th><th>USAGE</th><th>LAST USED</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><div className="video-name"><div className="mini-thumb">{footage?<Film size={15}/>:<Music2 size={15}/>}</div><span>{r.original_name || r.storage_key}</span></div></td><td>{r.use_count || 0} times</td><td className="muted-cell">{dateLabel(r.last_used_at)}</td><td><Status value={r.enabled?'valid':'archived'}/></td><td><div className="asset-actions"><button className="secondary-button" disabled={managing===r.id} onClick={()=>manage(r.id,'toggle',!r.enabled)}>{r.enabled?'Disable':'Enable'}</button><button className="icon-button" title="Delete asset" disabled={managing===r.id} onClick={()=>manage(r.id,'delete')}><Archive size={15}/></button></div></td></tr>)}</tbody></table></div>}</div></>;
}
function Publishing({user,refreshKey}:{user:User;refreshKey:number}) {
  const {rows,loading,error}=useRows('publishing_jobs',user,refreshKey);
  return <><PageHeading eyebrow="DISTRIBUTION" title="Publishing history" detail="Track each platform independently. A failed upload never blocks the other one."/><div className="platform-cards"><div className="platform-card"><div className="platform-logo yt">▶</div><div><b>YouTube Shorts</b><span>{rows.filter(r=>r.platform==='youtube'&&r.status==='succeeded').length} published</span></div></div><div className="platform-card"><div className="platform-logo ig">◎</div><div><b>Instagram Reels</b><span>{rows.filter(r=>r.platform==='instagram'&&r.status==='succeeded').length} published</span></div></div></div><div className="panel"><div className="panel-head"><div><h2>All publishing jobs</h2><p>{rows.length} platform uploads recorded</p></div></div>{loading?<div className="table-loading">Loading…</div>:error?<div className="inline-error">{error}</div>:rows.length===0?<Empty title="No uploads yet" detail="Once publishing is connected, each YouTube and Instagram upload will be tracked here."/>:<div className="table-wrap"><table><thead><tr><th>PLATFORM</th><th>STATUS</th><th>CREATED</th><th>POST LINK</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><b className="platform-name">{r.platform==='youtube'?'▶ YouTube Shorts':'◎ Instagram Reels'}</b></td><td><Status value={r.status}/></td><td className="muted-cell">{dateLabel(r.created_at)}</td><td>{r.external_url?<a className="table-link" href={r.external_url} target="_blank" rel="noreferrer">View post <ArrowUpRight size={13}/></a>:'—'}</td></tr>)}</tbody></table></div>}</div></>;
}
function CredentialFields({user,notify}:{user:User;notify:(s:string)=>void}) {
  const [values,setValues]=useState({groq:'',fish_audio:'',fish_audio_voice:'',youtube:'',instagram:''});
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
  async function save(provider:'groq'|'fish_audio'|'fish_audio_voice'|'youtube'|'instagram') {
    const secret=values[provider].trim();
    if(!secret){notify('Enter the credential first.');return;}
    setSaving(provider);
    try {
      const {data}=await supabase!.auth.getSession();
      const response=await fetch('/api/credentials',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(data.session?.access_token||'')},body:JSON.stringify({provider,secret})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'Could not save credential.');
      setValues(v=>({...v,[provider]:''}));
      setStatuses(current=>[...current.filter(x=>x.provider!==provider),{provider,masked_hint:result.masked_hint,status:'unverified'}]);
      notify('Credential saved securely.');
    } catch(err) {notify(err instanceof Error?err.message:'Could not save credential.');}
    finally {setSaving('');}
  }
  const fields=[
    {key:'groq' as const,label:'Groq API key',detail:'Used for live web research, memes, public reactions and general internet-culture script writing. API account and key managed by your parent/guardian.',placeholder:'Paste Groq API key'},
    {key:'fish_audio' as const,label:'Fish Audio API key',detail:'Used to generate narration',placeholder:'Paste Fish Audio API key'},
    {key:'fish_audio_voice' as const,label:'Fish Audio voice / model ID',detail:'The voice model ID to use for narration',placeholder:'Paste your Fish Audio voice ID'},
    {key:'youtube' as const,label:'YouTube publishing connection',detail:'JSON with OAuth client_id, client_secret, refresh_token and optional privacy_status',placeholder:'{"client_id":"…","client_secret":"…","refresh_token":"…","privacy_status":"private"}',multiline:true},
    {key:'instagram' as const,label:'Instagram publishing connection',detail:'JSON with your professional account ig_user_id and Page page_access_token',placeholder:'{"ig_user_id":"…","page_access_token":"…"}',multiline:true},
  ];
  return <div className="credential-fields">{fields.map(field=>{
    const status=statuses.find(item=>item.provider===field.key);
    return <div className="credential-row" key={field.key}><div className="credential-copy"><b>{field.label}</b><span>{field.detail}</span><small>{loading?'Checking…':status?('Saved · '+(status.masked_hint||'••••')+' · '+status.status):'Not connected'}</small></div><div className="credential-input">{field.multiline?<textarea rows={3} autoComplete="off" value={values[field.key]} onChange={e=>setValues(v=>({...v,[field.key]:e.target.value}))} placeholder={field.placeholder}/>:<input type="password" autoComplete="off" value={values[field.key]} onChange={e=>setValues(v=>({...v,[field.key]:e.target.value}))} placeholder={field.placeholder}/>}<button className="secondary-button" onClick={()=>save(field.key)} disabled={saving===field.key}>{saving===field.key?'Saving…':'Save'}</button></div></div>;
  })}</div>;
}

function SettingsPage({user,notify}:{user:User;notify:(s:string)=>void}) {
  const [settings,setSettings]=useState<Row|null>(null);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  useEffect(()=>{supabase!.from('automation_settings').select('*').eq('user_id',user.id).maybeSingle().then(({data})=>{setSettings(data||{user_id:user.id,enabled:false,auto_publish:false,daily_target:5,schedule_times:['09:00','13:00','17:00','20:00','22:00'],music_volume_db:-18,voice_volume_db:0});setLoading(false);});},[user.id]);
  async function save() {
    if(!settings)return;setSaving(true);
    const {error}=await supabase!.from('automation_settings').upsert({...settings,user_id:user.id,updated_at:new Date().toISOString()},{onConflict:'user_id'});
    setSaving(false);notify(error?error.message:'Settings saved.');
  }
  const update=(key:string,value:any)=>setSettings(s=>s?{...s,[key]:value}:s);
  if(loading||!settings)return <div className="table-loading">Loading settings…</div>;
  return <><PageHeading eyebrow="PREFERENCES" title="Settings" detail="Control your production schedule, audio mix and connected services." action={<button className="primary-button" onClick={save} disabled={saving}>{saving?'Saving…':'Save changes'}<Check size={15}/></button>}/><div className="settings-layout"><div className="settings-main">
    <section className="panel settings-panel"><div className="settings-heading"><div className="settings-icon"><Gauge size={18}/></div><div><h2>Automation</h2><p>Set your daily production target and enable scheduled runs.</p></div></div><div className="setting-row"><div><b>Enable automatic production</b><span>When enabled, scheduled slots can create videos automatically.</span></div><button className={cn('toggle',settings.enabled&&'toggle-on')} onClick={()=>update('enabled',!settings.enabled)} aria-label="Toggle automation"><i/></button></div><div className="setting-row"><div><b>Automatically publish scheduled videos</b><span>After a scheduled render finishes, send it to connected YouTube and Instagram accounts. YouTube privacy follows your saved connection settings.</span></div><button className={cn('toggle',settings.auto_publish&&'toggle-on')} onClick={()=>update('auto_publish',!settings.auto_publish)} aria-label="Toggle automatic publishing"><i/></button></div><div className="setting-row"><div><b>Daily video target</b><span>Maximum number of new videos each day.</span></div><select className="compact-select" value={settings.daily_target} onChange={e=>update('daily_target',Number(e.target.value))}>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n} videos</option>)}</select></div><div className="setting-row"><div><b>Scheduled times</b><span>Times use your workspace timezone (Asia/Kolkata).</span></div><div className="time-slots">{(settings.schedule_times||[]).map((time:string,i:number)=><input key={i} type="time" value={time} onChange={e=>update('schedule_times',settings.schedule_times.map((t:string,j:number)=>j===i?e.target.value:t))}/>)}</div></div></section>
    <section className="panel settings-panel"><div className="settings-heading"><div className="settings-icon"><AudioLines size={18}/></div><div><h2>Audio mix</h2><p>Keep narration clear while background music stays subtle.</p></div></div><div className="range-row"><div><b>Voiceover volume</b><span>{settings.voice_volume_db} dB</span></div><input type="range" min="-6" max="6" step="1" value={settings.voice_volume_db} onChange={e=>update('voice_volume_db',Number(e.target.value))}/></div><div className="range-row"><div><b>Background music volume</b><span>{settings.music_volume_db} dB</span></div><input type="range" min="-30" max="-8" step="1" value={settings.music_volume_db} onChange={e=>update('music_volume_db',Number(e.target.value))}/></div></section>
    <section className="panel settings-panel"><div className="settings-heading"><div className="settings-icon"><Sparkles size={18}/></div><div><h2>AI provider credentials</h2><p>Saved encrypted on the server. Values are never sent back to the browser.</p></div></div><CredentialFields user={user} notify={notify}/><div className="service-footnote"><ShieldCheck size={14}/> All provider credentials are encrypted with AES-256-GCM before database storage. YouTube uses OAuth refresh-token JSON; Instagram requires a professional account token. Both are encrypted server-side.</div></section>
    </div><aside className="settings-aside"><div className="panel settings-tip"><div className="tip-icon"><ShieldCheck size={19}/></div><b>Your keys stay private.</b><p>Provider secrets are never meant to be stored in browser storage or sent directly to the database from the frontend.</p></div><div className="panel settings-tip"><div className="tip-icon"><Clock3 size={19}/></div><b>Automation is off by default.</b><p>The Worker checks your Asia/Kolkata schedule every five minutes. It creates and renders videos only; publishing remains manual.</p></div></aside></div></>;
}
