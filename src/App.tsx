import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowLeft, ArrowRight, Bell, Bookmark, CalendarDays, Check, ChevronDown,
  CircleHelp, Compass, HeartHandshake, Home, LogOut, Menu, Moon, Plus, Search,
  Settings, ShieldCheck, Sparkles, Sun, Users, X, Building2, MapPin, Clock3,
  ExternalLink, RefreshCw, Mail, UserRound, BriefcaseBusiness, CheckCircle2, MessageCircle,
  FileSpreadsheet, Upload, Download
} from 'lucide-react';
import { account, configReady, currentUserPermissions, databaseId, findUserByEmail, ID, getMyBookmarks, getMyNotifications, getMySignups, getOpportunities, getProfile, isNotificationRead, markNotificationRead, listRows, Query, TABLE, tables, type MoxieUser, type Row } from './lib/appwrite';
import { ensureOrganizationProfile, signIn, signOut, signUp } from './lib/auth';
import { readVolunteerImport, volunteerCsvTemplate, type ParsedVolunteerImport } from './lib/volunteer-import';
import { filterOpportunities, type OpportunityAttendanceFilter, type OpportunityGeoPoint } from './lib/opportunity-filters';
import {
  appendRecommendationSignal, clearRecommendationHistory, clearVolunteerQuiz, loadRecommendationHistory,
  loadVolunteerQuiz, opportunityRecommendationId, recommendOpportunities, saveRecommendationHistory,
  saveVolunteerQuiz, volunteerQuizProfile, type RecommendationSignal, type VolunteerQuizAnswers
} from './lib/recommendations';
import './opportunity-filters.css';
import './announcements.css';
import './organization-workspace.css';
import MonthCalendar from './components/MonthCalendar';
import CommunityHelp from './components/CommunityHelp';
import MoxieChat from './components/MoxieChat';

type Page = 'overview'|'notifications'|'browse'|'match'|'bookmarks'|'calendar'|'events'|'opportunity'|'organizations'|'my-organizations'|'organization'|'help'|'faq'|'community-help'|'profile'|'org-opportunities'|'volunteers'|'reports'|'announcements';
type MobileMenu = 'home'|'discover'|'activity'|'profile'|'create'|null;
type MobileMenuItem = { label:string; page:Page; Icon:typeof Home };
type MobileMenuGroup = { key:Exclude<MobileMenu,'create'|null>; label:string; Icon:typeof Home; items:MobileMenuItem[] };
const volunteerNav = [
  { group:'Home', items:[['Dashboard','overview',Home],['Notifications','notifications',Bell]] },
  { group:'Discover', items:[['Browse Events','browse',Compass],['Volunteer Match','match',Sparkles],['Bookmarks','bookmarks',Bookmark]] },
  { group:'My Activity', items:[['Calendar','calendar',CalendarDays],['My Events','events',CheckCircle2],['Organizations','organizations',Building2],['My Organizations','my-organizations',Building2]] },
  { group:'Support', items:[['Chat with Moxie','help', MessageCircle],['FAQ','faq',CircleHelp],['Community Help','community-help', CircleHelp]] },
  { group:'Account', items:[['Profile','profile',UserRound]] }
] as const;
const orgNav = [
  { group:'Workspace', items:[['Dashboard','overview',Home]] },
  { group:'Manage', items:[['Events','org-opportunities',CalendarDays],['Volunteers','volunteers',Users],['Announcements','announcements',Bell]] },
  { group:'Support', items:[['FAQ','faq',CircleHelp],['Chat with Moxie','help',MessageCircle],['Community Help','community-help',MessageCircle]] },
  { group:'Account', items:[['Organization profile','profile',Building2]] }
] as const;
const volunteerMobileGroups:MobileMenuGroup[] = [
  {key:'home',label:'Home',Icon:Home,items:[{label:'Dashboard',page:'overview',Icon:Home},{label:'Notifications',page:'notifications',Icon:Bell}]},
  {key:'discover',label:'Discover',Icon:Compass,items:[{label:'Browse events',page:'browse',Icon:Compass},{label:'Volunteer match',page:'match',Icon:Sparkles},{label:'Bookmarks',page:'bookmarks',Icon:Bookmark},{label:'Organizations',page:'organizations',Icon:Building2}]},
  {key:'activity',label:'Activity',Icon:CalendarDays,items:[{label:'Calendar',page:'calendar',Icon:CalendarDays},{label:'My events',page:'events',Icon:CheckCircle2},{label:'My organizations',page:'my-organizations',Icon:Building2}]},
  {key:'profile',label:'Profile',Icon:UserRound,items:[{label:'My profile',page:'profile',Icon:UserRound},{label:'Chat with Moxie',page:'help',Icon:MessageCircle},{label:'FAQ',page:'faq',Icon:CircleHelp},{label:'Community help',page:'community-help',Icon:CircleHelp}]}
];
const orgMobileGroups:MobileMenuGroup[] = [
  {key:'home',label:'Home',Icon:Home,items:[{label:'Dashboard',page:'overview',Icon:Home},{label:'Notifications',page:'notifications',Icon:Bell}]},
  {key:'discover',label:'Manage',Icon:BriefcaseBusiness,items:[{label:'Events',page:'org-opportunities',Icon:CalendarDays},{label:'Volunteers',page:'volunteers',Icon:Users},{label:'Announcements',page:'announcements',Icon:Bell}]},
  {key:'activity',label:'Community',Icon:MessageCircle,items:[{label:'Chat with Moxie',page:'help',Icon:MessageCircle},{label:'Community help',page:'community-help',Icon:CircleHelp},{label:'FAQ',page:'faq',Icon:CircleHelp}]},
  {key:'profile',label:'Profile',Icon:Building2,items:[{label:'Organization profile',page:'profile',Icon:Building2}]}
];
const fmtDate = (value?: string) => value ? new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}) : 'Date to be announced';
const field = (row: Row | null, key: string, fallback = '') => row?.[key] == null ? fallback : String(row[key]);
const attendeeCount = (signup:Row) => {
 const count=Number(signup.group_size);
 return Number.isSafeInteger(count)&&count>0?count:1;
};
const sameOpportunityId = (left: unknown, right: unknown) =>
  left != null && right != null && String(left).trim() !== '' && String(left) === String(right);

export default function App() {
  const [user,setUser] = useState<MoxieUser|null>(null);
  const [authLoading,setAuthLoading] = useState(true);
  const [authIssue,setAuthIssue] = useState('');
  const [page,setPage] = useState<Page>('overview');
  const [profile,setProfile] = useState<Row|null>(null);
  const [mobileNav,setMobileNav] = useState(false);
  const [sidebarCollapsed,setSidebarCollapsed] = useState(false);
  const [mobileMenu,setMobileMenu] = useState<MobileMenu>(null);
  const [dark,setDark] = useState(false);
  const [toast,setToast] = useState('');
  const [installPrompt,setInstallPrompt] = useState<any>(null);
  const [signupOpportunity,setSignupOpportunity] = useState<Row|null>(null);
  const [signupBusy,setSignupBusy] = useState(false);
  const [signupError,setSignupError] = useState('');
  const [signupRevision,setSignupRevision] = useState(0);

  useEffect(()=>{ document.documentElement.dataset.theme = dark?'dark':'light'; },[dark]);
  useEffect(()=>{ const handler=(e:Event)=>{e.preventDefault();setInstallPrompt(e)}; window.addEventListener('beforeinstallprompt',handler); return ()=>window.removeEventListener('beforeinstallprompt',handler); },[]);
  useEffect(()=>{ (async()=>{ if(!configReady){setAuthLoading(false);return;} try{const auth=await account.get(); const found=await findUserByEmail(auth.email); if(found){const nextProfile=await getProfile(found);setUser(found);setProfile(nextProfile);}else{setAuthIssue('Your Appwrite account is signed in, but no matching Moxie profile was found. If registration was interrupted, use Sign Up with the same email and password to finish setup.');}}catch(error){if(!isUnauthorized(error))setAuthIssue(errorMessage(error));}finally{setAuthLoading(false);} })(); },[]);
  const notify = useCallback((message:string)=>{setToast(message);window.setTimeout(()=>setToast(''),3600)},[]);
  const onLogin = async (next:MoxieUser)=>{const nextProfile=await getProfile(next);setUser(next);setProfile(nextProfile);setPage('overview');notify('Welcome to Moxie!');};
  const onLogout = async()=>{try{await signOut();}catch{}setUser(null);setProfile(null);setSignupOpportunity(null);setSignupError('');setPage('overview');setMobileNav(false);};
  const submitGroupSignup=async(details:{groupSize:number;groupName:string;groupNotes:string})=>{
    if(!signupOpportunity||!user)return;
    setSignupBusy(true);setSignupError('');
    try{
      const {jwt}=await account.createJWT();
      const response=await fetch('/api/event-signups',{
        method:'POST',
        headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt}`},
        body:JSON.stringify({opportunityID:signupOpportunity.opportunityID,...details})
      });
      const text=await response.text();
      let result:{signup?:Row;error?:string}|null=null;
      try{result=text?JSON.parse(text) as {signup?:Row;error?:string}:null}catch{result=null}
      if(!result&&response.status===404)throw new Error('The /api/event-signups endpoint is unavailable. Use Vercel deployment or `vercel dev`; plain Vite does not run serverless API routes.');
      if(!result)throw new Error(`Signup service returned an invalid response (HTTP ${response.status}).`);
      if(!response.ok)throw new Error(result.error||'Could not complete the signup.');
      if(!result.signup)throw new Error('The signup service returned no registration record.');
      setSignupOpportunity(null);
      setSignupRevision(value=>value+1);
      notify(`You're registered with ${details.groupSize} ${details.groupSize===1?'attendee':'attendees'}.`);
    }catch(error){
      setSignupError(error instanceof Error?error.message:'Could not complete the signup.');
    }finally{setSignupBusy(false)}
  };
  const nav = user?.role==='org'?orgNav:volunteerNav;
  const mobileGroups = user?.role==='org'?orgMobileGroups:volunteerMobileGroups;

  if(authLoading) return <div className="loading-screen"><img src="/moxie-logo.png"/><span className="spinner"/>Preparing your Moxie space…</div>;
  if(!configReady) return <ConfigScreen/>;
  if(!user) return <AuthScreen onLogin={onLogin} notify={notify} initialError={authIssue}/>;

  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav?'sidebar-open':''} ${sidebarCollapsed?'sidebar-collapsed':''}`}>
      <div className="brand-row"><img src="/moxie-logo.png" alt="Moxie"/><button className="icon-btn mobile-close" onClick={()=>setMobileNav(false)}><X/></button></div>

      <div className="user-mini"><div className="avatar">{(profile?.first_name||profile?.org_name||user.email).toString().slice(0,1).toUpperCase()}</div><div className="user-mini-copy"><strong>{profile?.first_name?`${profile.first_name} ${field(profile,'last_name')}`:field(profile,'org_name',user.email.split('@')[0])}</strong><span>{user.role==='org'?'Organization':'Volunteer'}</span></div><ChevronDown size={15}/></div>
      <nav className="side-nav">{nav.map(group=><div className="nav-group" key={group.group}><div className="nav-group-title">{group.group}</div>{group.items.map(([label,key,Icon])=><button key={key} className={`nav-link ${page===key?'active':''}`} onClick={()=>{setPage(key as Page);setMobileNav(false)}}><Icon size={18}/><span>{label}</span>{key==='notifications'&&<NotificationDot user={user}/>}</button>)}</div>)}</nav>
      <div className="sidebar-bottom"><button className="nav-link" onClick={()=>setDark(v=>!v)}>{dark?<Sun size={18}/>:<Moon size={18}/>}<span>{dark?'Light appearance':'Dark appearance'}</span></button><button className="nav-link" onClick={onLogout}><LogOut size={18}/><span>Log out</span></button></div>
    </aside>
    {mobileNav&&<button className="scrim" aria-label="Close navigation" onClick={()=>setMobileNav(false)}/>}
    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><button className="icon-btn menu-btn" aria-label="Toggle navigation" onClick={()=>{if(window.matchMedia('(max-width: 760px)').matches)setMobileNav(true);else setSidebarCollapsed(value=>!value)}}><Menu/></button><div className="breadcrumb">Moxie <span>/</span> <b>{pageLabel(page)}</b></div></div><div className="topbar-actions"><button className="icon-btn" title="Notifications" onClick={()=>setPage('notifications')}><Bell size={19}/></button><button className="top-avatar" onClick={()=>setPage('profile')}>{(profile?.first_name||profile?.org_name||user.email).toString().slice(0,1).toUpperCase()}</button></div></header>
      <div className="page-wrap"><PageContent page={page} user={user} profile={profile} setProfile={setProfile} notify={notify} setPage={setPage} onRequestSignup={opportunity=>{setSignupError('');setSignupOpportunity(opportunity)}} signupRevision={signupRevision}/></div>
    </main>
    <MobileNavigation
      groups={mobileGroups}
      page={page}
      menu={mobileMenu}
      isOrganization={user.role==='org'}
      onToggle={setMobileMenu}
      onNavigate={nextPage=>{setPage(nextPage);setMobileMenu(null);setMobileNav(false)}}
    />
    {toast&&<div className="toast"><Check size={17}/>{toast}</div>}
    {installPrompt&&<div className="install-nudge"><span>Install Moxie on your phone for quick access.</span><button onClick={async()=>{await installPrompt.prompt();setInstallPrompt(null)}}>Install</button><button className="icon-btn" onClick={()=>setInstallPrompt(null)}><X size={16}/></button></div>}
    {signupOpportunity&&user.role==='volunteer'&&<GroupSignupDialog opportunity={signupOpportunity} busy={signupBusy} error={signupError} onClose={()=>{if(!signupBusy){setSignupOpportunity(null);setSignupError('')}}} onSubmit={submitGroupSignup}/>}
  </div>;
}
function LandingPage({onLogin,onSignUp}:{onLogin:()=>void;onSignUp:()=>void}){
 const photos=['bgpic1.jpg','bgpic2.jpg','bgpic3.jpg','bgpic4.jpg','bgpic5.jpg'];
 const [activePhoto,setActivePhoto]=useState(0);
 useEffect(()=>{
  const interval=window.setInterval(()=>setActivePhoto(current=>(current+1)%photos.length),6000);
  return ()=>window.clearInterval(interval);
 },[]);
 return <main className="landing-page">
  <div className="landing-photo-stack" aria-hidden="true">
   {photos.map((photo,index)=><div key={photo} className={`landing-photo ${index===activePhoto?'is-active':''}`} style={{backgroundImage:`url('/images/${photo}')`}}/>)}
  </div>
  <header className="landing-header"><img src="/moxie-logo.png" alt="Moxie"/></header>
  <section className="landing-content" aria-labelledby="landing-title">
   <div className="landing-kicker"><HeartHandshake size={16}/> COMMUNITY STARTS WITH YOU</div>
   <h1 id="landing-title">A little moxie goes a <em>long way.</em></h1>
   <p>Find your people, discover meaningful ways to help, and make good things happen in your community.</p>
   <div className="landing-actions">
    <button type="button" className="landing-login" onClick={onLogin}>Log in <ArrowRight size={17}/></button>
    <button type="button" className="landing-signup" onClick={onSignUp}>Sign Up <Sparkles size={16}/></button>
   </div>
  </section>
  <div className="landing-footer"><span>Good things happen together.</span><span>For volunteers and organizations</span></div>
 </main>;
}
function MobileNavigation({groups,page,menu,isOrganization,onToggle,onNavigate}:{groups:MobileMenuGroup[];page:Page;menu:MobileMenu;isOrganization:boolean;onToggle:(menu:MobileMenu)=>void;onNavigate:(page:Page)=>void}){
 const createItems:MobileMenuItem[]=isOrganization
  ?[{label:'Create an event',page:'org-opportunities',Icon:CalendarDays},{label:'Create an announcement',page:'announcements',Icon:Bell}]
  :[{label:'Sign up a group',page:'browse',Icon:Users},{label:'Join an organization',page:'organizations',Icon:Building2}];
 const selectedGroup=groups.find(group=>group.key===menu);
 const selectedItems=menu==='create'?createItems:selectedGroup?.items;
 const menuLabel=menu==='create'?'Quick actions':selectedGroup?.label;
 return <nav className="mobile-tab-bar" aria-label="Primary navigation">
  {menu&&<section className="mobile-tab-popover" id="mobile-navigation-menu" aria-label={menuLabel}>
   <div className="mobile-tab-popover-heading">{menuLabel}</div>
   <div className="mobile-tab-popover-items">{selectedItems?.map(({label,page:nextPage,Icon})=><button type="button" className="mobile-tab-option" key={label} onClick={()=>onNavigate(nextPage)}><Icon size={18}/><span>{label}</span><ArrowRight size={14}/></button>)}</div>
  </section>}
  {groups.slice(0,2).map(group=>{
   const active=group.items.some(item=>item.page===page)||(page==='opportunity'&&group.key==='discover');
   return <button type="button" key={group.key} className={`mobile-tab ${active?'active':''} ${menu===group.key?'menu-open':''}`} aria-label={group.label} aria-expanded={menu===group.key} aria-controls="mobile-navigation-menu" onClick={()=>onToggle(menu===group.key?null:group.key)}><group.Icon size={20} strokeWidth={active?2.4:1.9}/><span>{group.label}</span></button>;
  })}
  <button type="button" className={`mobile-tab mobile-tab-create ${menu==='create'?'menu-open':''}`} aria-label="Create" aria-expanded={menu==='create'} aria-controls="mobile-navigation-menu" onClick={()=>onToggle(menu==='create'?null:'create')}><Plus size={23}/></button>
  {groups.slice(2).map(group=>{
   const active=group.items.some(item=>item.page===page);
   return <button type="button" key={group.key} className={`mobile-tab ${active?'active':''} ${menu===group.key?'menu-open':''}`} aria-label={group.label} aria-expanded={menu===group.key} aria-controls="mobile-navigation-menu" onClick={()=>onToggle(menu===group.key?null:group.key)}><group.Icon size={20} strokeWidth={active?2.4:1.9}/><span>{group.label}</span></button>;
  })}
 </nav>;
}
function WelcomeBanner({name,isOrganization,onAction}:{name:string;isOrganization:boolean;onAction:()=>void}) {
 const photos=['bgpic1.jpg','bgpic2.jpg','bgpic3.jpg','bgpic4.jpg','bgpic5.jpg'];
 const [activePhoto,setActivePhoto]=useState(0);
 useEffect(()=>{
  const interval=window.setInterval(()=>setActivePhoto(current=>(current+1)%photos.length),6000);
  return ()=>window.clearInterval(interval);
 },[]);
 return <section className="welcome-banner">
  <div className="banner-photo-stack" aria-hidden="true">
   {photos.map((photo,index)=><img
    key={photo}
    src={`/images/${photo}`}
    alt=""
    className={index===activePhoto?'active':''}
    onError={event=>{event.currentTarget.style.display='none'}}
   />)}
  </div>
  <div className="welcome-banner-copy">
   <h2>{name?(isOrganization?`Welcome, ${name}!`:`Hello, ${name}!`):'Welcome to Moxie!'}</h2>
   <p>{isOrganization?'Ready to bring more helping hands to your next opportunity?':'Find something meaningful to do with the time you have.'}</p>
   <button className="banner-btn" onClick={onAction}>{isOrganization?'Manage opportunities':'Explore opportunities'}</button>
  </div>
  <div className="banner-art"><HeartHandshake size={112} strokeWidth={1}/><Sparkles className="sparkle-one"/><Sparkles className="sparkle-two"/></div>
 </section>;
}

function isUnauthorized(error:unknown){return typeof error==='object'&&error!==null&&'code' in error&&Number(error.code)===401}
function errorMessage(error:unknown){return error instanceof Error?error.message:'Unable to restore your saved session. Check your connection and Appwrite configuration.'}
function pageLabel(page:Page){return ({overview:'Dashboard',notifications:'Notifications',browse:'Browse Events',match:'Volunteer Match',bookmarks:'Bookmarks',calendar:'Calendar',events:'My Events',opportunity:'Opportunity details',organizations:'Organizations','my-organizations':'My Organizations',organization:'Organization details',help:'Chat with Moxie',faq:'FAQ','community-help':'Community Help',profile:'Profile', 'org-opportunities':'Events',volunteers:'Volunteers',reports:'Reports',announcements:'Announcements'} as Record<Page,string>)[page]}
function ConfigScreen(){return <div className="config-screen"><img src="/moxie-logo.png"/><div className="auth-card"><h1>Connect Moxie to Appwrite</h1><p>Copy <code>.env.example</code> to <code>.env</code> and add your Appwrite project ID. No admin API key belongs in this PWA.</p><ol><li>Set the Appwrite endpoint and project ID.</li><li>Keep database ID as <code>moxie</code>.</li><li>Add your deployed bootstrap Function ID to enable new registrations.</li></ol><p className="muted">Then restart the development server.</p></div></div>}
function GroupSignupDialog({opportunity,busy,error,onClose,onSubmit}:{opportunity:Row;busy:boolean;error:string;onClose:()=>void;onSubmit:(details:{groupSize:number;groupName:string;groupNotes:string})=>Promise<void>}){
 const [groupSize,setGroupSize]=useState('1');
 const [groupName,setGroupName]=useState('');
 const [groupNotes,setGroupNotes]=useState('');
 useEffect(()=>{
  const closeOnEscape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!busy)onClose()};
  window.addEventListener('keydown',closeOnEscape);
  return ()=>window.removeEventListener('keydown',closeOnEscape);
 },[busy,onClose]);
 const submit=async(event:React.FormEvent<HTMLFormElement>)=>{
  event.preventDefault();
  await onSubmit({groupSize:Number(groupSize),groupName,groupNotes});
 };
 return <div className="group-signup-overlay" onMouseDown={event=>{if(event.target===event.currentTarget&&!busy)onClose()}}>
  <section className="group-signup-dialog" role="dialog" aria-modal="true" aria-labelledby="group-signup-title">
   <button type="button" className="icon-btn group-signup-close" onClick={onClose} disabled={busy} aria-label="Close signup"><X size={18}/></button>
   <div className="eyebrow">VOLUNTEER REGISTRATION</div>
   <h2 id="group-signup-title">Sign up for {field(opportunity,'title','this opportunity')}</h2>
   <p className="muted">Register yourself or a group. Your account is the registration contact.</p>
   <form onSubmit={submit}>
    <label>How many people are attending?<input type="number" min="1" max="50" step="1" value={groupSize} onChange={event=>setGroupSize(event.target.value)} required/></label>
    <label>Group or team name <span className="muted">(optional)</span><input value={groupName} maxLength={100} onChange={event=>setGroupName(event.target.value)} placeholder="e.g. Northside Community Club"/></label>
    <label>Notes for the organizer <span className="muted">(optional)</span><textarea value={groupNotes} maxLength={500} rows={3} onChange={event=>setGroupNotes(event.target.value)} placeholder="Logistics or accessibility requests; please don't include sensitive personal information."/></label>
    {error&&<div className="error-box" role="alert">{error}</div>}
    <div className="group-signup-actions"><button type="button" className="outline-btn" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="primary-btn" disabled={busy}>{busy?'Registering…':'Confirm signup'}</button></div>
   </form>
  </section>
 </div>;
}
function AuthScreen({onLogin,notify,initialError}:{onLogin:(u:MoxieUser)=>void;notify:(s:string)=>void;initialError:string}){
 const activationRequested=new URLSearchParams(window.location.search).has('activate');
 const [mode,setMode]=useState<'login'|'register'|'activate'>(activationRequested?'activate':'login');
 const [showLanding,setShowLanding]=useState(!activationRequested);
 const [role,setRole]=useState<'volunteer'|'org'>('volunteer');
 const [name,setName]=useState('');
 const [email,setEmail]=useState('');
 const [password,setPassword]=useState('');
 const [code,setCode]=useState('');
 const [verified,setVerified]=useState<{email:string}|null>(null); const [busy,setBusy]=useState(false);
 const [verifying,setVerifying]=useState(false);
 const [error,setError]=useState('');
 const [welcomeSlide,setWelcomeSlide]=useState(0);
 useEffect(()=>{const rotation=window.setInterval(()=>setWelcomeSlide(current=>(current+1)%5),6000);return ()=>window.clearInterval(rotation)},[]);
 const changeMode=(next:'login'|'register'|'activate')=>{setMode(next);setError('');setVerified(null)};
 const submit=async(event:React.FormEvent)=>{
  event.preventDefault();setError('');setBusy(true);
  try{
   const result=mode==='login'?await signIn(email,password):await signUp({name,email,password,role});
   if(mode==='register'&&result.user.role!==role){
    await signOut();
    throw new Error(`This account is registered as ${result.user.role==='org'?'an organization':'a volunteer'}. Choose the matching account type.`);
   }
   await onLogin(result.user);
   notify(mode==='login'?'Signed in successfully.':'Your Moxie account is ready.');
  }catch(err){
   setError(err instanceof Error?err.message:'Something went wrong. Please try again.');
  }finally{setBusy(false)}
 };
 const verifyCode=async()=>{
  setError('');setVerified(null);setVerifying(true);
  try{
   const response=await fetch('/api/volunteer-activation',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'verify',email,code})
   });
   const text=await response.text();
   type VerificationResponse={verified?:boolean;email?:string;error?:string};   let result:VerificationResponse|null=null;
   try{result=text?JSON.parse(text) as VerificationResponse:null}catch{result=null}
   if(!result&&response.status===404)throw new Error('The activation service is unavailable. Use Vercel deployment or `vercel dev`; plain Vite does not run serverless API routes.');
   if(!result)throw new Error(`Activation service returned an invalid response (HTTP ${response.status}).`);
   if(!response.ok||!result.verified)throw new Error(result.error||'Could not verify this activation code.');
   const verifiedEmail=result.email||email.trim().toLowerCase();
   setEmail(verifiedEmail);
   setVerified({email:verifiedEmail});
  }catch(err){
   setError(err instanceof Error?err.message:'Could not verify this activation code.');
  }finally{setVerifying(false)}
 };
 const activate=async(event:React.FormEvent)=>{
  event.preventDefault();setError('');
  if(!verified){setError('Verify your invitation code before activating your account.');return}
  setBusy(true);
  try{
   const result=await signUp({name:name.trim(),email:verified.email,password,role:'volunteer'});
   if(result.user.role!=='volunteer'){
    await signOut();
    throw new Error('This email is linked to an organization account. Contact the organization that invited you.');
   }
   const {jwt}=await account.createJWT();
   const response=await fetch('/api/volunteer-activation',{
    method:'POST',
    headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt}`},
    body:JSON.stringify({action:'complete',email:verified.email,code})
   });
   const text=await response.text();
   type CompletionResponse={activated?:boolean;error?:string};
   let completion:CompletionResponse|null=null;
   try{completion=text?JSON.parse(text) as CompletionResponse:null}catch{completion=null}
   if(!completion&&response.status===404)throw new Error('The activation service is unavailable. Use Vercel deployment or `vercel dev`; plain Vite does not run serverless API routes.');
   if(!completion)throw new Error(`Activation service returned an invalid response (HTTP ${response.status}).`);
   if(!response.ok||!completion.activated)throw new Error(completion.error||'Your account was created, but the invitation could not be completed. Sign in with the same email and password to retry.');
   await onLogin(result.user);
   notify('Your volunteer account is activated. Welcome to Moxie!');
  }catch(err){
   setError(err instanceof Error?err.message:'Could not activate this account.');
  }finally{setBusy(false)}
 };
 return showLanding?<LandingPage onLogin={()=>{setMode('login');setShowLanding(false)}} onSignUp={()=>{setMode('register');setShowLanding(false)}}/>:<div className="auth-layout"><div className="auth-visual"><div className="auth-visual-slides" aria-hidden="true">{['bgpic1.jpg','bgpic2.jpg','bgpic3.jpg','bgpic4.jpg','bgpic5.jpg'].map((picture,index)=><div key={picture} className={`auth-visual-slide ${index===welcomeSlide?'is-active':''}`} style={{backgroundImage:`url('/images/${picture}')`}}/>)}</div><div className="auth-visual-logo"><img src="/moxie-logo.png" alt="Moxie"/></div></div><div className="auth-panel"><div className="auth-card"><div className="mobile-brand"><img src="/moxie-logo.png"/></div><button type="button" className="landing-back" onClick={()=>setShowLanding(true)} aria-label="Back to welcome page"><ArrowLeft size={16}/> Moxie home</button><div className="eyebrow">{mode==='activate'?'VOLUNTEER INVITATION':`WELCOME ${mode==='login'?'BACK':'TO MOXIE'}`}</div><h2>{mode==='login'?'Welcome Back':mode==='register'?'Create your account':'Activate your account'}</h2><p className="muted">{mode==='login'?'Log in to continue your volunteer journey.':mode==='register'?'A little moxie goes a long way.':'Enter the email and one-time code from your organization.'}</p>{initialError&&mode!=='activate'&&<div className="error-box">{initialError}</div>}
 {mode==='register'&&<div className="role-switch"><button className={role==='volunteer'?'selected':''} onClick={()=>setRole('volunteer')} type="button">Volunteer</button><button className={role==='org'?'selected':''} onClick={()=>setRole('org')} type="button">Organization</button></div>}
 {mode==='activate'?<form onSubmit={activate}>
  <label>Email address<input type="email" autoComplete="email" value={email} onChange={event=>{setEmail(event.target.value);setVerified(null)}} placeholder="you@example.com" required/></label>
  <p className="muted">Your invitation code is valid for 24 hours after it is sent. If it expires, ask your organization to send a new invitation.</p>
  <label>Invitation code<input autoComplete="one-time-code" value={code} inputMode="numeric" pattern="[0-9]{8}" onChange={event=>{setCode(event.target.value.replace(/\D/g,'').slice(0,8));setVerified(null)}} maxLength={8} placeholder="8-digit code" required/></label>
  <button type="button" className="outline-btn full" onClick={()=>void verifyCode()} disabled={verifying||busy}>{verifying?'Checking code…':'Verify invitation code'}</button>
  {verified&&<>
   <div className="org-form-success" role="status">
    Invitation verified for <strong>{verified.email}</strong>.
   </div>
   <label>
    Your full name
    <input
     type="text"
     autoComplete="name"
     value={name}
     onChange={event=>setName(event.target.value)}
     placeholder="First and last name"
     maxLength={100}
     required
    />
   </label>
   <label>
    Create password
    <input
     type="password"
     autoComplete="new-password"
     value={password}
     onChange={event=>setPassword(event.target.value)}
     minLength={8}
     placeholder="At least 8 characters"
     required
    />
   </label>
  </>}
  {error&&<div className="error-box" role="alert">{error}</div>}
  <button className="primary-btn full" disabled={busy||!verified||verifying}>{busy?'Activating…':'Activate and log in'}</button>
 </form>:<form onSubmit={submit}>
  {mode==='register'&&<label>Your name<input value={name} onChange={event=>setName(event.target.value)} placeholder={role==='org'?'Organization contact name':'First and last name'} required/></label>}
  <label>Email address<input type="email" autoComplete="email" value={email} onChange={event=>setEmail(event.target.value)} placeholder="you@example.com" required/></label>
  <label>Password<input type="password" autoComplete={mode==='login'?'current-password':'new-password'} value={password} onChange={event=>setPassword(event.target.value)} minLength={mode==='register'?8:undefined} placeholder={mode==='register'?'At least 8 characters':'Your password'} required/></label>
  {error&&<div className="error-box" role="alert">{error}</div>}
  <button className="primary-btn full" disabled={busy}>{busy?'Please wait…':mode==='login'?'Log In':'Create Account'}</button>
 </form>}
 <div className="auth-switch">{mode==='login'?"Don't have an account?":mode==='activate'?'Already activated?':'Already have an account?'} <button type="button" onClick={()=>changeMode(mode==='login'?'register':'login')}>{mode==='login'?'Sign up':'Log in'}</button>{mode!=='activate'&&<><span> · </span><button type="button" onClick={()=>changeMode('activate')}>Activate account</button></>}</div>
 <div className="auth-foot"><ShieldCheck size={14}/> Secure sign-in powered by Appwrite</div></div></div></div>
}
function NotificationDot({user}:{user:MoxieUser}){const [count,setCount]=useState(0);useEffect(()=>{let live=true;const load=async()=>{try{const rows=await getMyNotifications(user.userID);if(live)setCount(rows.filter(r=>!isNotificationRead(r)).length)}catch{}};load();const id=window.setInterval(load,45000);return()=>{live=false;window.clearInterval(id)}},[user.userID]);return count>0?<span className="nav-count">{count>9?'9+':count}</span>:null}
function PageContent({page,user,profile,setProfile,notify,setPage,onRequestSignup,signupRevision}:{page:Page;user:MoxieUser;profile:Row|null;setProfile:(p:Row|null)=>void;notify:(s:string)=>void;setPage:(p:Page)=>void;onRequestSignup:(opportunity:Row)=>void;signupRevision:number}){
 const [organizationsError,setOrganizationsError]=useState('');
 const [membershipError,setMembershipError]=useState('');
 const [organizationMemberships,setOrganizationMemberships]=useState<Row[]>([]);
 const [visibleVolunteerProfiles,setVisibleVolunteerProfiles]=useState<Row[]>([]);
 const [organizationSignups,setOrganizationSignups]=useState<Row[]>([]);
 const [volunteerAccessError,setVolunteerAccessError]=useState('');
 const [organizationSignupError,setOrganizationSignupError]=useState('');
 const [joiningOrganization,setJoiningOrganization]=useState(false);
 const [selectedOrganization,setSelectedOrganization]=useState<Row|null>(null);
 const [organizationReturnPage,setOrganizationReturnPage]=useState<Page>('organizations');
 const [loading,setLoading]=useState(true);const [opps,setOpps]=useState<Row[]>([]);const [notifications,setNotifications]=useState<Row[]>([]);const [signups,setSignups]=useState<Row[]>([]);const [bookmarks,setBookmarks]=useState<Row[]>([]);const [orgs,setOrgs]=useState<Row[]>([]);const [recommendationHistory,setRecommendationHistory]=useState<RecommendationSignal[]>([]);const [volunteerQuiz,setVolunteerQuiz]=useState<VolunteerQuizAnswers|null>(null);const [selectedOpportunity,setSelectedOpportunity]=useState<Row|null>(null);const [detailReturnPage,setDetailReturnPage]=useState<Page>('calendar');const [query,setQuery]=useState('');const [categoryFilter,setCategoryFilter]=useState('');const [startDate,setStartDate]=useState('');const [endDate,setEndDate]=useState('');const [attendanceFilter,setAttendanceFilter]=useState<OpportunityAttendanceFilter>('any');const [locationFilter,setLocationFilter]=useState('');const [origin,setOrigin]=useState<OpportunityGeoPoint|null>(null);const [radiusMiles,setRadiusMiles]=useState(25);const [locationError,setLocationError]=useState('');const [refresh,setRefresh]=useState(0);
 const load=useCallback(async()=>{
  setLoading(true);
  try{
   const [o,n,s,b]=await Promise.all([getOpportunities(100),getMyNotifications(user.userID),getMySignups(user.userID),getMyBookmarks(user.userID)]);
   setOpps(o);setNotifications(n);setSignups(s);setBookmarks(b);
   if(user.role==='volunteer'){
    try{
     setOrgs(await listRows(TABLE.organizations,[],300));
     setOrganizationsError('');
    }catch(error){
     const message=error instanceof Error?error.message:'Could not read the public organizations list.';
     setOrgs([]);setOrganizationsError(message);
     notify(`Organization directory could not load: ${message}`);
    }
    try{
     setOrganizationMemberships(await listRows(TABLE.orgMembers,[Query.equal('userID',[user.userID])],300));
     setMembershipError('');
    }catch(error){
     const message=error instanceof Error?error.message:'Could not read your organization memberships.';
     setOrganizationMemberships([]);setMembershipError(message);
     notify(`Your organization membership status could not load: ${message}`);
    }
   }else{
    setOrgs([]);setOrganizationMemberships([]);
    try{
     setVisibleVolunteerProfiles(await listRows(TABLE.volunteerProfiles,[],300));
     setVolunteerAccessError('');
    }catch(error){
     setVisibleVolunteerProfiles([]);
     setVolunteerAccessError(error instanceof Error?error.message:'Volunteer profiles are not readable for this organization.');
    }
    try{
     const {jwt}=await account.createJWT();
     const response=await fetch('/api/organization-signups',{headers:{Authorization:`Bearer ${jwt}`}});
     const text=await response.text();
     let result:{signups?:Row[];error?:string}|null=null;
     try{result=text?JSON.parse(text) as {signups?:Row[];error?:string}:null}catch{result=null}
     if(!result&&response.status===404)throw new Error('The /api/organization-signups endpoint is unavailable. Use Vercel deployment or `vercel dev`; plain Vite does not run serverless API routes.');
     if(!result)throw new Error(`Signup reporting returned an invalid response (HTTP ${response.status}).`);
     if(!response.ok)throw new Error(result.error||'Could not load organization signups.');
     if(!Array.isArray(result.signups))throw new Error('Signup reporting returned an invalid signup list.');
     setOrganizationSignups(result.signups.map(signup=>({...signup,$id:String(signup.signupID)})));
     setOrganizationSignupError('');
    }catch(error){
     setOrganizationSignups([]);
     setOrganizationSignupError(error instanceof Error?error.message:'Signup statistics are not readable for this organization.');
    }
   }
  }catch(e:any){notify(`Could not load some Moxie data: ${e.message||'check Appwrite permissions'}`)}
  finally{setLoading(false)}
 },[user,notify]);
 useEffect(()=>{load()},[load,refresh,signupRevision]);
 useEffect(()=>{
  if(page!=="notifications")return;
  let live=true;
  const refreshNotifications=async()=>{
   try{
    const rows=await getMyNotifications(user.userID);
    if(live)setNotifications(rows);
   }catch(error){
    if(live)notify(`Could not refresh notifications: ${error instanceof Error?error.message:"Unknown error."}`);
   }
  };
  void refreshNotifications();
  const timer=window.setInterval(refreshNotifications,15000);
  return()=>{live=false;window.clearInterval(timer)};
 },[page,user.userID,notify]);
 useEffect(()=>{
  setRecommendationHistory([]);
  try{setRecommendationHistory(loadRecommendationHistory(user.userID))}
  catch(error){notify(error instanceof Error?error.message:'Could not load recommendation history.')}
 },[user.userID,notify]);
  useEffect(()=>{
   setVolunteerQuiz(loadVolunteerQuiz(user.userID));
  },[user.userID]);
 const oppById=useMemo(()=>new Map(opps.map(o=>[String(o.opportunityID),o])),[opps]);
 const joinedOrganizations=useMemo(()=>{
  const joinedIds=new Set(organizationMemberships.map(member=>String(member.orgID)));
  return orgs.filter(organization=>organization.orgID!=null&&joinedIds.has(String(organization.orgID)));
 },[orgs,organizationMemberships]);
 const upcoming=useMemo(()=>filterOpportunities(opps,{search:'',category:'',startDate:'',endDate:'',attendance:'any',location:'',origin:null,radiusMiles:null}),[opps]);
 const organizationOpportunities=useMemo(()=>opps.filter(opportunity=>
  sameOpportunityId(opportunity.orgID,profile?.orgID??user.userID)||
  sameOpportunityId(opportunity.userID,user.userID)
 ),[opps,profile,user.userID]);
 const organizationOpportunityIds=useMemo(()=>new Set(organizationOpportunities.map(opportunity=>String(opportunity.opportunityID))),[organizationOpportunities]);
 const organizationOpportunitySignups=useMemo(()=>organizationSignups.filter(signup=>
  organizationOpportunityIds.has(String(signup.opportunityID))
 ),[organizationSignups,organizationOpportunityIds]);
 const suitableVolunteers=useMemo(()=>{
  const organizationContext={
   skills:[field(profile,'description'),...organizationOpportunities.map(opportunity=>[
    field(opportunity,'title'),field(opportunity,'description'),field(opportunity,'category')
   ].join(' '))].filter(Boolean).join(' ')
  };
  const volunteerListings=visibleVolunteerProfiles.map(volunteer=>({
   ...volunteer,
   title:[field(volunteer,'first_name'),field(volunteer,'last_name')].filter(Boolean).join(' ')||'Volunteer',
   description:[field(volunteer,'skills'),field(volunteer,'bio'),field(volunteer,'interests')].filter(Boolean).join(' '),
   category:field(volunteer,'career_cluster'),
   event_date:'2099-12-31'
  }));
  return recommendOpportunities(volunteerListings,organizationContext,[]).filter(match=>match.score>0).slice(0,30);
 },[visibleVolunteerProfiles,profile,organizationOpportunities]);
 const recommendationSignals=useMemo(()=>{
  const savedSignals=bookmarks.flatMap(bookmark=>{
   const opportunityId=opportunityRecommendationId(bookmark);
   const at=new Date(String(bookmark.created_at||bookmark.$createdAt||'')).getTime();
   return opportunityId&&Number.isFinite(at)?[{opportunityId,action:'bookmark' as const,at}]:[];
  });
  const signupSignals=signups.flatMap(signup=>{
   const opportunityId=opportunityRecommendationId(signup);
   const at=new Date(String(signup.signup_time||signup.$createdAt||'')).getTime();
   return opportunityId&&Number.isFinite(at)?[{opportunityId,action:'signup' as const,at}]:[];
  });
  return [...recommendationHistory,...savedSignals,...signupSignals];
 },[recommendationHistory,bookmarks,signups]);
  const quizProfile=useMemo(()=>volunteerQuiz ? volunteerQuizProfile(volunteerQuiz) : null,[volunteerQuiz]);
  const effectiveProfile=useMemo(()=>quizProfile ? {...(profile||{}),...quizProfile} : profile,[profile,quizProfile]);
  const recommendations=useMemo(()=>recommendOpportunities(upcoming,effectiveProfile,recommendationSignals),[upcoming,effectiveProfile,recommendationSignals]);
 const categories=useMemo(()=>Array.from(new Set(upcoming.map(o=>String(o.category||'').trim()).filter(Boolean))).sort((a,b)=>a.localeCompare(b)),[upcoming]);
 const filtered=useMemo(()=>filterOpportunities(opps,{search:query,category:categoryFilter,startDate,endDate,attendance:attendanceFilter,location:locationFilter,origin,radiusMiles:origin?radiusMiles:null}),[opps,query,categoryFilter,startDate,endDate,attendanceFilter,locationFilter,origin,radiusMiles]);
 const trackRecommendation=(opportunity:Row)=>{
  const opportunityId=opportunityRecommendationId(opportunity);
  if(!opportunityId)return;
  try{
   const next=appendRecommendationSignal(loadRecommendationHistory(user.userID),opportunityId,'view');
   saveRecommendationHistory(user.userID,next);
   setRecommendationHistory(next);
  }catch(error){notify(error instanceof Error?error.message:'Could not save recommendation activity.')}
 };
 const resetRecommendationHistory=()=>{
  try{clearRecommendationHistory(user.userID);setRecommendationHistory([]);notify('Recommendation view history cleared.')}
  catch(error){notify(error instanceof Error?error.message:'Could not clear recommendation activity.')}
 };
  const completeVolunteerQuiz=(answers:VolunteerQuizAnswers)=>{
   try{saveVolunteerQuiz(user.userID,answers);setVolunteerQuiz(answers);notify('Your Volunteer Match quiz is saved.')}
   catch(error){notify(error instanceof Error?error.message:'Could not save your Volunteer Match quiz.')}
  };
  const resetVolunteerQuiz=()=>{
   try{clearVolunteerQuiz(user.userID);setVolunteerQuiz(null);notify('Volunteer Match quiz cleared.')}
   catch(error){notify(error instanceof Error?error.message:'Could not clear your Volunteer Match quiz.')}
  };
 const resetOpportunityFilters=()=>{setQuery('');setCategoryFilter('');setStartDate('');setEndDate('');setAttendanceFilter('any');setLocationFilter('');setOrigin(null);setRadiusMiles(25);setLocationError('')};
 const useMyLocation=()=>{setLocationError('');if(!navigator.geolocation){setLocationError('Location is not available in this browser.');return}navigator.geolocation.getCurrentPosition(position=>setOrigin({latitude:position.coords.latitude,longitude:position.coords.longitude}),error=>setLocationError(error.code===error.PERMISSION_DENIED?'Location permission was denied. Allow it in your browser settings to use distance filtering.':error.code===error.POSITION_UNAVAILABLE?'Your current location could not be determined.':'Location request timed out. Try again.'),{enableHighAccuracy:false,timeout:10000,maximumAge:300000})};
 const markRead=async(n:Row)=>{try{const updated=await markNotificationRead(n);setNotifications(v=>v.map(x=>x.$id===n.$id?updated:x));}catch(e:any){notify(`Couldn't update notification: ${e instanceof Error?e.message:'Unknown error.'}`)}};
 const toggleBookmark=async(o:Row)=>{try{const existing=bookmarks.find(b=>Number(b.opportunityID)===Number(o.opportunityID));if(existing){await tables.deleteRow({databaseId,tableId:TABLE.bookmarks,rowId:existing.$id});setBookmarks(v=>v.filter(b=>b.$id!==existing.$id));notify('Removed from bookmarks.')}else{const row=await tables.createRow({databaseId,tableId:TABLE.bookmarks,rowId:ID.unique(),data:{bookmarkID:Date.now(),userID:user.userID,opportunityID:o.opportunityID,created_at:new Date().toISOString()},permissions:await currentUserPermissions()});setBookmarks(v=>[...v,row as Row]);notify('Saved to bookmarks.')}}catch(e:any){notify(`Bookmark update failed: ${e.message}`)}};
 const signup=(opportunity:Row)=>onRequestSignup(opportunity);
 const openOpportunity=(opportunity:Row|null,returnTo:Page)=>{if(!opportunity){notify('Opportunity details are unavailable. Try refreshing your events.');return}trackRecommendation(opportunity);setSelectedOpportunity(opportunity);setDetailReturnPage(returnTo);setPage('opportunity')};
 const openOrganization=(organization:Row,returnTo:Page)=>{setSelectedOrganization(organization);setOrganizationReturnPage(returnTo);setPage('organization')};
 const joinOrganization=async(organization:Row)=>{
  if(organization.orgID==null||String(organization.orgID).trim()===''){notify('This organization cannot be joined because it has no valid orgID.');return}
  const organizationId=Number(organization.orgID);
  if(!Number.isFinite(organizationId)){notify('This organization cannot be joined because it has no valid orgID.');return}
  if(membershipError){notify('Your membership status could not be verified. Fix org_members read permissions before joining.');return}
  if(organizationMemberships.some(member=>sameOpportunityId(member.orgID,organizationId))){notify('You are already a member of this organization.');return}
  setJoiningOrganization(true);
  try{
   const row=await tables.createRow({
    databaseId,
    tableId:TABLE.orgMembers,
    rowId:ID.unique(),
    data:{memberID:Date.now(),userID:user.userID,orgID:organizationId,member_role:'member'},
    permissions:await currentUserPermissions()
   });
   setOrganizationMemberships(current=>[...current,row as Row]);
   notify(`You joined ${field(organization,'org_name','the organization')}.`);
  }catch(error){
   const message=error instanceof Error?error.message:'Unknown Appwrite error.';
   notify(`Could not join organization: ${message}`);
  }finally{setJoiningOrganization(false)}
 };
 const updateProfile=async(e:React.FormEvent<HTMLFormElement>)=>{
  e.preventDefault();
  const fields=Object.fromEntries(new FormData(e.currentTarget).entries());
  try{
   const targetProfile=profile??(user.role==='org'?await ensureOrganizationProfile(String(fields.org_name??'')):null);
   if(!targetProfile){
    notify('No volunteer profile record is available to update. Contact support to restore your profile.');
    return;
   }
   const data=user.role==='volunteer'
    ?{first_name:fields.first_name,last_name:fields.last_name,city:fields.city,state:fields.state,bio:fields.bio,phone:fields.phone,high_school:fields.high_school,skills:fields.skills}
    :{
     org_name:fields.org_name,
     description:fields.description,
     accepting_volunteers:fields.accepting_volunteers==='on'?1:0,
     remote_friendly:fields.remote_friendly==='on'?1:0
    };
   const tableId=user.role==='volunteer'?TABLE.volunteerProfiles:TABLE.organizations;
   await tables.updateRow({databaseId,tableId,rowId:targetProfile.$id,data});
   setProfile({...targetProfile,...fields,...(user.role==='org'?data:{})});
   notify('Profile updated.');
  }catch(error){
   notify(`Profile save failed: ${error instanceof Error?error.message:'Unknown error.'}`);
  }
 };
 const signupRows: Array<Row & {opportunity: Row|null}>=signups.map(s=>({...s,opportunity:oppById.get(String(s.opportunityID)) ?? null}));
 const dashboardRecommendations=user.role==='volunteer'?recommendations.slice(0,3):[];
 const dashboardReasonLabel={profile:'Matches your profile',activity:'Based on your activity','profile-activity':'Profile + activity match',upcoming:'Recommended for you'};
 if(loading)return <div className="page-loading"><span className="spinner"/>Loading your Moxie data…</div>;
 if(page==='overview'&&user.role==='org')return <OrganizationDashboard
  organization={profile}
  opportunities={organizationOpportunities}
  signups={organizationOpportunitySignups}
  signupError={organizationSignupError}
  onEvents={()=>setPage('org-opportunities')}
  onVolunteers={()=>setPage('volunteers')}
 />;
 if(page==='overview')return <><WelcomeBanner
  name={profile?.first_name || profile?.org_name || ''}
  isOrganization={user.role==='org'}
  onAction={()=>setPage(user.role==='org'?'org-opportunities':'browse')}
/><div className="stats-grid"><Stat icon={CalendarDays} label="My signups" value={signups.length}/><Stat icon={Bell} label="Unread updates" value={notifications.filter(n=>!isNotificationRead(n)).length}/><Stat icon={Bookmark} label="Saved events" value={bookmarks.length}/><Stat icon={Clock3} label="Hours logged" value={signups.reduce((a,s)=>a+Number(s.hours_logged||0),0).toFixed(1)}/></div><div className="section-heading"><div><h2>{user.role==='org'?'Recent opportunities':'Recommended Opportunities'}</h2></div><button className="text-btn" onClick={()=>setPage(user.role==='org'?'org-opportunities':'match')}>{user.role==='org'?'View all':'See all matches'} </button></div>{user.role==='volunteer'?<div className="opportunity-grid recommendation-grid">{dashboardRecommendations.map(({item,reason})=><div key={item.$id}><span className="recommendation-reason">{dashboardReasonLabel[reason]}</span><OpportunityCard item={item} saved={bookmarks.some(b=>String(b.opportunityID)===String(item.opportunityID))} signedUp={signups.some(s=>sameOpportunityId(s.opportunityID,item.opportunityID))} onSave={()=>toggleBookmark(item)} onSignup={()=>signup(item)} onDetails={()=>openOpportunity(item,'overview')}/></div>)}</div>:<div className="opportunity-grid">{upcoming.slice(0,3).map(o=><OpportunityCard key={o.$id} item={o} saved={bookmarks.some(b=>Number(b.opportunityID)===Number(o.opportunityID))} signedUp={signups.some(s=>sameOpportunityId(s.opportunityID,o.opportunityID))} onSave={()=>toggleBookmark(o)} onSignup={()=>signup(o)} onDetails={()=>openOpportunity(o,'overview')}/>)}</div>}</>;
 if(page==='notifications')return <><PageHeading eyebrow="STAY IN THE LOOP" title="Notifications" subtitle="Updates about your opportunities, signups, and community." action={<button className="outline-btn" onClick={()=>setRefresh(v=>v+1)}><RefreshCw size={15}/> Refresh</button>}/><div className="list-panel">{notifications.length?notifications.map(n=><div className={`notification-row ${!isNotificationRead(n)?'unread':''}`} key={n.$id}><div className="notification-icon"><Bell size={18}/></div><div className="notification-copy"><b>{field(n,'message','Moxie update')}</b><span>{field(n,'type','Update')} · {fmtDate(n.created_at)}</span></div>{!isNotificationRead(n)&&<button className="small-text-btn" onClick={()=>void markRead(n)}>Mark read</button>}</div>):<Empty icon={Bell} title="You're all caught up" text="New updates will appear here."/>}</div></>;
 if(page==='org-opportunities'&&user.role==='org')return <OrganizationEvents user={user} organization={profile} opportunities={organizationOpportunities} signups={organizationOpportunitySignups} onCreated={()=>setRefresh(value=>value+1)}/>;
 if(page==='browse')return <><PageHeading eyebrow="FIND YOUR NEXT STEP" title="Explore opportunities" subtitle="Discover ways to contribute your time, skills, and energy." />{user.role==='volunteer'&&recommendations.length>0&&<section className="browse-recommendations"><div className="section-heading"><div><div className="eyebrow">HANDPICKED FOR YOU</div><h2>Recommended Opportunities</h2></div><button className="text-btn" onClick={()=>setPage('match')}>See all matches <ArrowRight size={15}/></button></div><div className="opportunity-grid recommendation-grid">{recommendations.slice(0,3).map(({item,reason})=>{const reasonLabel={profile:'Matches your profile',activity:'Based on your activity','profile-activity':'Profile + activity match',upcoming:'Recommended for you'}[reason];return <div key={item.$id}><span className="recommendation-reason">{reasonLabel}</span><OpportunityCard item={item} saved={bookmarks.some(b=>String(b.opportunityID)===String(item.opportunityID))} signedUp={signups.some(s=>sameOpportunityId(s.opportunityID,item.opportunityID))} onSave={()=>toggleBookmark(item)} onSignup={()=>signup(item)} onDetails={()=>openOpportunity(item,'browse')}/></div>})}</div></section>}<div className="search-row"><Search size={18}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search opportunities…"/></div><div className="opportunity-filters"><label className="opportunity-filter">Category<select value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="">All categories</option>{categories.map(category=><option key={category} value={category}>{category}</option>)}</select></label><label className="opportunity-filter">From<input type="date" value={startDate} max={endDate||undefined} onChange={e=>setStartDate(e.target.value)}/></label><label className="opportunity-filter">To<input type="date" value={endDate} min={startDate||undefined} onChange={e=>setEndDate(e.target.value)}/></label><label className="opportunity-filter">Type<select value={attendanceFilter} onChange={e=>setAttendanceFilter(e.target.value as OpportunityAttendanceFilter)}><option value="any">Remote or in person</option><option value="remote">Remote</option><option value="in-person">In person</option></select></label><label className="opportunity-filter">City, state, or location<input value={locationFilter} onChange={e=>setLocationFilter(e.target.value)} placeholder="e.g. Atlanta, GA"/></label><div className="opportunity-filter location-filter"><span>Distance</span><button type="button" className="outline-btn" onClick={useMyLocation}>{origin?'Update my location':'Use my location'}</button><select aria-label="Maximum distance" value={radiusMiles} disabled={!origin} onChange={e=>setRadiusMiles(Number(e.target.value))}><option value={5}>Within 5 miles</option><option value={10}>Within 10 miles</option><option value={25}>Within 25 miles</option><option value={50}>Within 50 miles</option><option value={100}>Within 100 miles</option></select></div><button type="button" className="text-btn clear-filters" onClick={resetOpportunityFilters}>Clear filters</button></div>{locationError&&<p className="filter-error" role="status">{locationError}</p>}{origin&&<p className="filter-help">Distance results include only opportunities with valid latitude and longitude.</p>}<div className="result-count">{filtered.length} opportunit{filtered.length===1?'y':'ies'}</div><div className="opportunity-grid">{filtered.map(o=><OpportunityCard key={o.$id} item={o} saved={bookmarks.some(b=>Number(b.opportunityID)===Number(o.opportunityID))} signedUp={signups.some(s=>sameOpportunityId(s.opportunityID,o.opportunityID))} onSave={()=>toggleBookmark(o)} onSignup={()=>signup(o)} onDetails={()=>openOpportunity(o,'browse')}/>)}</div>{!filtered.length&&<Empty icon={Compass} title="No opportunities found" text="Try adjusting or clearing your filters." action={resetOpportunityFilters} actionLabel="Clear filters"/>}</>;
 if(page==='bookmarks'){const saved=bookmarks.map(b=>oppById.get(String(b.opportunityID))).filter(Boolean) as Row[];const upcomingSaved=saved.filter(o=>upcoming.some(item=>item.$id===o.$id));return <><PageHeading eyebrow="KEEP THE GOOD ONES CLOSE" title="Bookmarks" subtitle="Opportunities you have saved for later."/><div className="opportunity-grid">{upcomingSaved.map(o=><OpportunityCard key={o.$id} item={o} saved signedUp={signups.some(s=>sameOpportunityId(s.opportunityID,o.opportunityID))} onSave={()=>toggleBookmark(o)} onSignup={()=>signup(o)} onDetails={()=>openOpportunity(o,'bookmarks')}/>)}</div>{!upcomingSaved.length&&<Empty icon={Bookmark} title="Nothing saved yet" text="Tap the bookmark on an opportunity to keep it here." action={()=>setPage('browse')} actionLabel="Browse opportunities"/>}</>}
 if(page==='calendar')return <MonthCalendar signups={signupRows} userId={user.userID} onBrowse={()=>setPage('browse')} onOpenOpportunity={opportunity=>openOpportunity(opportunity,'calendar')}/>;
 if(page==='opportunity'&&selectedOpportunity)return <OpportunityDetails item={selectedOpportunity} saved={bookmarks.some(b=>Number(b.opportunityID)===Number(selectedOpportunity.opportunityID))} signedUp={signups.some(s=>sameOpportunityId(s.opportunityID,selectedOpportunity.opportunityID))} onBack={()=>setPage(detailReturnPage)} onSave={()=>toggleBookmark(selectedOpportunity)} onSignup={()=>signup(selectedOpportunity)}/>;
 if(page==='opportunity')return <><PageHeading eyebrow="YOUR COMMITMENTS" title="Opportunity details" subtitle="This opportunity could not be loaded."/><button className="outline-btn" onClick={()=>setPage(detailReturnPage)}><ArrowLeft size={15}/> Go back</button></>;
 if(page==='events')return <><PageHeading eyebrow="YOUR COMMITMENTS" title="My Events" subtitle="Keep track of the opportunities you have joined."/><div className="list-panel">{signupRows.length?signupRows.map(s=><div className="event-list-row" key={s.$id}><div className="date-tile"><b>{s.opportunity?.event_date?new Date(s.opportunity.event_date).getDate():'—'}</b><span>{s.opportunity?.event_date?new Date(s.opportunity.event_date).toLocaleDateString(undefined,{month:'short'}):'TBD'}</span></div><div className="event-row-copy">{s.opportunity?<button type="button" className="event-detail-link" onClick={()=>openOpportunity(s.opportunity,'events')}>{field(s.opportunity,'title',`Opportunity #${s.opportunityID}`)}</button>:<b>{`Opportunity #${s.opportunityID}`}</b>}<span>{fmtDate(s.opportunity?.event_date)} · {field(s.opportunity,'city','Location to be announced')} · {attendeeCount(s)} {attendeeCount(s)===1?'attendee':'attendees'}</span>{field(s,'group_name')&&<small>Group: {field(s,'group_name')}</small>}{field(s,'group_notes')&&<small>Notes: {field(s,'group_notes')}</small>}<small className="status-pill">{field(s,'status','registered')}</small></div></div>):<Empty icon={CalendarDays} title="Your events list is empty" text="When you sign up for an opportunity, it will appear here." action={()=>setPage('browse')} actionLabel="Find opportunities"/>}</div></>;
 if(page==='organization'&&selectedOrganization){
  const isMember=organizationMemberships.some(member=>sameOpportunityId(member.orgID,selectedOrganization.orgID));
  return <OrganizationDetails item={selectedOrganization} joined={isMember} joining={joiningOrganization} membershipUnavailable={Boolean(membershipError)} onBack={()=>setPage(organizationReturnPage)} onJoin={()=>joinOrganization(selectedOrganization)}/>;
 }
 if(page==='organization')return <><PageHeading eyebrow="YOUR COMMUNITY" title="Organization details" subtitle="This organization could not be loaded."/><button className="outline-btn" onClick={()=>setPage(organizationReturnPage)}><ArrowLeft size={15}/> Go back</button></>;
 if(page==='organizations')return <><PageHeading eyebrow="YOUR COMMUNITY" title="Organizations" subtitle="Browse organizations sharing opportunities with the Moxie community."/>{membershipError&&<div className="error-box organization-directory-error" role="status">Membership status could not be checked, so joining is temporarily unavailable. Details: {membershipError}</div>}<div className="opportunity-grid">{orgs.map(o=>{const joined=organizationMemberships.some(member=>sameOpportunityId(member.orgID,o.orgID));return <div className="org-card" key={o.$id}><div className="org-mark"><Building2/></div><h3>{field(o,'org_name','Organization')}</h3><p>{field(o,'description','A community organization on Moxie.')}</p><span><MapPin size={14}/>{[field(o,'city'),field(o,'state')].filter(Boolean).join(', ')||'Location not listed'}</span><div className="org-card-actions"><button type="button" className="outline-btn" onClick={()=>openOrganization(o,'organizations')}>Details</button><button type="button" className="primary-btn org-join-button" disabled={joined||joiningOrganization||Boolean(membershipError)||o.orgID==null} onClick={()=>joinOrganization(o)}>{joined?'Joined':joiningOrganization?'Joining…':'Join'}</button></div></div>})}</div>{!orgs.length&&organizationsError?<div className="error-box organization-directory-error" role="alert">Could not load organizations. In Appwrite, grant read access to only organization rows and fields intended to be public. Details: {organizationsError}</div>:!orgs.length&&<Empty icon={Building2} title="No organizations listed yet" text="The public directory is empty. Add organization profiles in Appwrite to show them here."/>}</>;
 if(page==='my-organizations')return <><PageHeading eyebrow="YOUR COMMUNITY" title="My Organizations" subtitle="Organizations you have joined."/>{membershipError&&<div className="error-box organization-directory-error" role="alert">Could not load your memberships. Details: {membershipError}</div>}{organizationsError&&<div className="error-box organization-directory-error" role="status">Organization details could not load. Check public read access for the organizations table.</div>}<div className="opportunity-grid">{joinedOrganizations.map(o=><div className="org-card" key={o.$id}><div className="org-mark"><Building2/></div><h3>{field(o,'org_name','Organization')}</h3><p>{field(o,'description','A community organization on Moxie.')}</p><span><MapPin size={14}/>{[field(o,'city'),field(o,'state')].filter(Boolean).join(', ')||'Location not listed'}</span><div className="org-card-actions"><button type="button" className="outline-btn" onClick={()=>openOrganization(o,'my-organizations')}>Details</button><span className="status-pill">Joined</span></div></div>)}</div>{!membershipError&&!organizationsError&&!joinedOrganizations.length&&<Empty icon={Building2} title="No joined organizations yet" text="Join organizations from the Organizations directory to see them here." action={()=>setPage('organizations')} actionLabel="Browse organizations"/>}</>;
 if(page==='profile')return <><PageHeading eyebrow="MAKE IT YOURS" title={user.role==='org'?'Organization profile':'Profile & Settings'} subtitle={user.role==='org'?'Keep your public organization details up to date.':'Keep your information up to date.'}/><div className="form-panel"><div className="profile-head"><div className="profile-avatar">{field(profile,user.role==='org'?'org_name':'first_name',user.email).slice(0,1).toUpperCase()}</div><div><h3>{user.role==='org'?field(profile,'org_name',user.email.split('@')[0]):`${field(profile,'first_name',user.email.split('@')[0])} ${field(profile,'last_name')}`}</h3><p>{user.email}</p><span className="status-pill">{user.role==='org'?'Organization':'Volunteer'}</span></div></div>{user.role==='volunteer'?<form className="profile-form" onSubmit={updateProfile}><div className="form-grid"><label>First name<input name="first_name" defaultValue={field(profile,'first_name')}/></label><label>Last name<input name="last_name" defaultValue={field(profile,'last_name')}/></label><label>City<input name="city" defaultValue={field(profile,'city')}/></label><label>State<input name="state" defaultValue={field(profile,'state','GA')}/></label><label>High school<input name="high_school" defaultValue={field(profile,'high_school')}/></label><label>Phone<input name="phone" defaultValue={field(profile,'phone')}/></label><label className="span-two">Skills<input name="skills" defaultValue={field(profile,'skills')} placeholder="e.g. tutoring, event planning"/></label><label className="span-two">About me<textarea name="bio" rows={4} defaultValue={field(profile,'bio')}/></label></div><button className="primary-btn">Save changes <Check size={16}/></button></form>:<form className="profile-form" onSubmit={updateProfile}><div className="form-grid"><label className="span-two">Organization name<input name="org_name" defaultValue={field(profile,'org_name')} required maxLength={150}/></label><label className="span-two">Description<textarea name="description" rows={4} defaultValue={field(profile,'description')}/></label></div><label className="org-remote-option"><input type="checkbox" name="accepting_volunteers" defaultChecked={Number(field(profile,'accepting_volunteers','1'))!==0}/> Accepting volunteers</label><label className="org-remote-option"><input type="checkbox" name="remote_friendly" defaultChecked={Number(field(profile,'remote_friendly','0'))!==0}/> Open to remote volunteers</label><button className="primary-btn">Save organization profile <Check size={16}/></button></form>}</div></>;
 if(page==='match')return user.role==='volunteer'
  ?<VolunteerMatchQuiz answers={volunteerQuiz} recommendations={recommendations} bookmarks={bookmarks} signups={signups} onComplete={completeVolunteerQuiz} onSave={toggleBookmark} onSignup={signup} onDetails={opportunity=>openOpportunity(opportunity,'match')}/>
  :<OrganizationVolunteerMatches user={user} volunteers={suitableVolunteers} accessError={volunteerAccessError} organizationName={field(profile,'org_name','your organization')}/>;
 if(page==='community-help')return <CommunityHelp user={user}/>;
 if(page==='announcements')return <Announcements user={user} notify={notify}/>;
 if(page==='volunteers'&&user.role==='org')return <><VolunteerImportPanel user={user}/><OrganizationVolunteerMatches user={user} volunteers={suitableVolunteers} accessError={volunteerAccessError} organizationName={field(profile,'org_name','your organization')}/></>;
 if(page==='volunteers'||page==='reports')return <><PageHeading eyebrow="ORGANIZATION TOOLS" title={page==='volunteers'?'Volunteers':'Reports'} subtitle="Organization management tools for your Moxie workspace."/><Empty icon={page==='volunteers'?Users:Activity} title="This workspace is being connected" text="The desktop app has more detailed volunteer-management and reporting workflows. These are being ported to the PWA after the core data and permissions are verified."/></>;
 if(page==='help')return <MoxieChat user={user}/>;
 if(page==='faq')return <><PageHeading eyebrow="HERE TO HELP" title="Frequently Asked Questions" subtitle="A few quick answers to help you get moving."/><div className="faq-list"><details open><summary>How do I find volunteer opportunities?</summary><p>Open Browse Events to search the opportunities currently listed in Moxie. You can save an opportunity or sign up from its card.</p></details><details><summary>How do notifications work?</summary><p>Moxie notifications are stored in your account and appear in the Notifications page. This PWA refreshes them while the app is open. Background phone push requires the separate push-delivery setup described in SETUP.md.</p></details><details><summary>Can I use the same account on desktop and phone?</summary><p>Yes. The desktop and PWA versions are designed to use the same Appwrite Auth account and Moxie database.</p></details><details><summary>How do I install Moxie?</summary><p>Open the deployed HTTPS site in your phone browser and choose Add to Home Screen or Install.</p></details></div></>;
 return <PageHeading eyebrow="MOXIE" title="Coming soon" subtitle="This section is part of the next PWA integration milestone."/>;
}
function PageHeading({title,action}:{eyebrow?:string;title:string;subtitle?:string;action?:React.ReactNode}){return <div className="page-heading"><div><h1>{title}</h1></div>{action}</div>}
function OrganizationDashboard({organization,opportunities,signups,signupError,onEvents,onVolunteers}:{organization:Row|null;opportunities:Row[];signups:Row[];signupError:string;onEvents:()=>void;onVolunteers:()=>void}){
 const upcoming=opportunities.filter(opportunity=>!opportunity.event_date||new Date(String(opportunity.event_date)).getTime()>=Date.now());
 const signupCount=opportunities.reduce((total,opportunity)=>total+signups.filter(signup=>String(signup.opportunityID)===String(opportunity.opportunityID)).reduce((count,signup)=>count+attendeeCount(signup),0),0);
 const hours=signups.reduce((total,signup)=>total+Number(signup.hours_logged||0),0);
 return <><WelcomeBanner name={field(organization,'org_name','')} isOrganization onAction={onEvents}/>
  <div className="org-dashboard-stats">
   <Stat icon={BriefcaseBusiness} label="Published opportunities" value={opportunities.length}/>
   <Stat icon={CalendarDays} label="Upcoming events" value={upcoming.length}/>
   <Stat icon={Users} label="Volunteer signups" value={signupError?'—':signupCount}/>
   <Stat icon={Clock3} label="Volunteer hours logged" value={signupError?'—':hours.toFixed(1)}/>
  </div>
  {signupError&&<p className="filter-help" role="status">Signup totals are unavailable. {signupError}</p>}
  <div className="org-dashboard-columns">
   <section className="org-dashboard-section"><div className="section-heading"><div><div className="eyebrow">YOUR PROGRAMS</div><h2>Upcoming events</h2></div><button type="button" className="text-btn" onClick={onEvents}>Manage events <ArrowRight size={15}/></button></div>
    {upcoming.slice(0,4).length?<div className="org-dashboard-event-list">{upcoming.slice(0,4).map(opportunity=><div className="org-dashboard-event" key={opportunity.$id}><div className="date-tile"><b>{opportunity.event_date?new Date(String(opportunity.event_date)).getDate():'—'}</b><span>{opportunity.event_date?new Date(String(opportunity.event_date)).toLocaleDateString(undefined,{month:'short'}):'TBD'}</span></div><div><strong>{field(opportunity,'title','Volunteer event')}</strong><span>{field(opportunity,'category','Community')} · {field(opportunity,'city',opportunity.is_remote?'Remote':'Location TBD')}</span></div></div>)}</div>:<Empty icon={CalendarDays} title="No upcoming events" text="Create your first volunteer opportunity to get started." action={onEvents} actionLabel="Create an event"/>}
   </section>
   <section className="org-dashboard-cta"><div className="notification-icon"><Users size={20}/></div><h2>Manage volunteers</h2><p>Import an existing volunteer roster or find suitable volunteers based on the skills and interests they share.</p><button type="button" className="primary-btn org-dashboard-create" onClick={onVolunteers}><Upload size={15}/> Import volunteer roster</button><button type="button" className="outline-btn" onClick={onVolunteers}>View volunteer matches <ArrowRight size={15}/></button></section>
  </div>
 </>;
}
function OrganizationEvents({user,organization,opportunities,signups,onCreated}:{user:MoxieUser;organization:Row|null;opportunities:Row[];signups:Row[];onCreated:()=>void}){
 const [title,setTitle]=useState('');
 const [description,setDescription]=useState('');
 const [category,setCategory]=useState('');
 const [eventDate,setEventDate]=useState('');
 const [city,setCity]=useState(field(organization,'city'));
 const [state,setState]=useState(field(organization,'state'));
 const [isRemote,setIsRemote]=useState(false);
 const [posting,setPosting]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const submit=async(event:React.FormEvent<HTMLFormElement>)=>{
  event.preventDefault();setPosting(true);setError('');setNotice('');
  try{
   const {jwt}=await account.createJWT();
   const response=await fetch('/api/opportunities',{
    method:'POST',
    headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt}`},
    body:JSON.stringify({title,description,category,eventDate,city,state,isRemote})
   });
   const text=await response.text();
   let result:{opportunity?:Row;error?:string}|null=null;
   try{result=text?JSON.parse(text) as {opportunity?:Row;error?:string}:null}catch{result=null}
   if(!result&&response.status===404)throw new Error('The /api/opportunities endpoint is unavailable. Use Vercel deployment or `vercel dev`; plain Vite does not run serverless API routes.');
   if(!result)throw new Error(`Event service returned an invalid response (HTTP ${response.status}). Check the deployed Vercel API route.`);
   if(!response.ok)throw new Error(result.error||'Could not publish the event.');
   if(!result.opportunity)throw new Error('The event service returned no opportunity record.');
   setTitle('');setDescription('');setCategory('');setEventDate('');
   setNotice('Your event is published and visible to Moxie volunteers.');
   onCreated();
  }catch(submitError){
   setError(submitError instanceof Error?submitError.message:'Could not publish the event.');
  }finally{setPosting(false)}
 };
 return <><PageHeading eyebrow="ORGANIZATION TOOLS" title="Events" subtitle="Create volunteer opportunities and manage your organization's upcoming events."/>
  <form className="org-event-form" onSubmit={submit}>
   <div><div className="eyebrow">GROW YOUR TEAM</div><h2>Create a volunteer event</h2><p>Publish an opportunity for volunteers to discover and sign up.</p></div>
   <div className="form-grid">
    <label className="span-two">Event title<input value={title} onChange={event=>setTitle(event.target.value)} maxLength={150} required placeholder="e.g. Community garden workday"/></label>
    <label>Category<input value={category} onChange={event=>setCategory(event.target.value)} maxLength={80} required placeholder="e.g. Environment"/></label>
    <label>Date<input type="date" value={eventDate} onChange={event=>setEventDate(event.target.value)}/></label>
    <label>City<input value={city} onChange={event=>setCity(event.target.value)} maxLength={120} disabled={isRemote}/></label>
    <label>State<input value={state} onChange={event=>setState(event.target.value)} maxLength={80} disabled={isRemote}/></label>
    <label className="span-two">Description<textarea value={description} onChange={event=>setDescription(event.target.value)} maxLength={5000} required rows={4} placeholder="What will volunteers do, and what should they know?"/></label>
   </div>
   <label className="org-remote-option"><input type="checkbox" checked={isRemote} onChange={event=>setIsRemote(event.target.checked)}/> This is a remote opportunity</label>
   {error&&<div className="error-box" role="alert">{error}</div>}
   {notice&&<div className="org-form-success" role="status">{notice}</div>}
   <button type="submit" className="primary-btn" disabled={posting}>{posting?'Publishing…':'Publish event'} <ArrowRight size={15}/></button>
  </form>
  <div className="section-heading org-events-list-heading"><div><div className="eyebrow">YOUR ORGANIZATION</div><h2>Published opportunities</h2></div><span className="status-pill">{opportunities.length} total</span></div>
  <div className="org-owned-events">{opportunities.length?opportunities.map(opportunity=>{
   const eventSignups=signups.filter(signup=>String(signup.opportunityID)===String(opportunity.opportunityID));
   const count=eventSignups.reduce((total,signup)=>total+attendeeCount(signup),0);
   return <article className="org-owned-event" key={opportunity.$id}><div className="org-owned-event-icon"><CalendarDays size={20}/></div><div className="org-owned-event-copy"><span className="eyebrow">{field(opportunity,'category','Community')} · {fmtDate(field(opportunity,'event_date'))}</span><h3>{field(opportunity,'title','Volunteer event')}</h3><p>{field(opportunity,'description')}</p><span>{field(opportunity,'city',opportunity.is_remote?'Remote':'Location TBD')} · {count} {count===1?'attendee':'attendees'}</span>{eventSignups.length>0&&<div className="org-event-signups"><strong>Signup details</strong>{eventSignups.map(signup=><div className="org-event-signup" key={signup.$id}><span>{attendeeCount(signup)} {attendeeCount(signup)===1?'attendee':'attendees'}{field(signup,'group_name')?` · ${field(signup,'group_name')}`:''}</span>{field(signup,'signup_time')&&<small>Registered {fmtDate(field(signup,'signup_time'))}</small>}{field(signup,'group_notes')&&<small>Notes: {field(signup,'group_notes')}</small>}</div>)}</div>}</div><span className="status-pill">{opportunity.is_remote?'Remote':'In person'}</span></article>;
  }):<Empty icon={CalendarDays} title="No published events yet" text="Create an event above to invite volunteers to your organization."/>}</div>
 </>;
}
function OrganizationVolunteerMatches({user,volunteers,accessError,organizationName}:{user:MoxieUser;volunteers:Array<{item:Row;score:number;reason:'profile'|'activity'|'profile-activity'|'upcoming'}>;accessError:string;organizationName:string}){
 const [members,setMembers]=useState<Array<{id:string;name:string}>>([]);
 const [membersLoading,setMembersLoading]=useState(true);
 const [membersError,setMembersError]=useState('');
 useEffect(()=>{
  let active=true;
  const loadMembers=async()=>{
   setMembersLoading(true);
   setMembersError('');
   try{
    const {jwt}=await account.createJWT();
    const response=await fetch('/api/organization-volunteers',{headers:{Authorization:`Bearer ${jwt}`}});
    const text=await response.text();
    let result:{members?:Array<{id:string;name:string}>;error?:string}|null=null;
    try{result=text?JSON.parse(text) as {members?:Array<{id:string;name:string}>;error?:string}:null}catch{result=null}
    if(!result&&response.status===404)throw new Error('Joined volunteer names require Vercel deployment or `vercel dev`; plain Vite does not run serverless API routes.');
    if(!result)throw new Error(`Member service returned an invalid response (HTTP ${response.status}).`);
    if(!response.ok)throw new Error(result.error||'Could not load joined volunteers.');
    if(!Array.isArray(result.members))throw new Error('Member service returned an invalid member list.');
    if(active)setMembers(result.members);
   }catch(error){
    if(active)setMembersError(error instanceof Error?error.message:'Could not load joined volunteers.');
   }finally{
    if(active)setMembersLoading(false);
   }
  };
  loadMembers();
  return ()=>{active=false};
 },[user.userID]);
 return <><PageHeading eyebrow="VOLUNTEER DISCOVERY" title="Volunteer matches" subtitle={`People whose visible skills and interests may fit ${organizationName}'s opportunities.`}/><section className="org-members-panel"><div className="section-heading"><div><div className="eyebrow">YOUR COMMUNITY</div><h2>Volunteers who joined</h2></div><span className="status-pill">{members.length}</span></div>{membersError?<div className="error-box" role="alert">{membersError}</div>:membersLoading?<p className="muted">Loading joined volunteers…</p>:members.length?<div className="org-members-list">{members.map(member=><div className="org-member-chip" key={member.id}><span className="org-volunteer-avatar">{member.name.slice(0,1).toUpperCase()}</span><strong>{member.name}</strong></div>)}</div>:<p className="muted">Volunteers who join your organization will appear here by name.</p>}</section>{accessError?<div className="error-box org-volunteer-access-error" role="alert">Volunteer profiles are not available under this organization's current Appwrite permissions. No private profiles are exposed. Grant this organization read access only to volunteer profiles intended to be discoverable. Details: {accessError}</div>:volunteers.length?<div className="org-volunteer-grid">{volunteers.map(({item,score})=><article className="org-volunteer-card" key={item.$id}><div className="org-volunteer-avatar">{field(item,'first_name','V').slice(0,1).toUpperCase()}</div><div className="eyebrow">POTENTIAL MATCH{score>0?' · PROFILE ALIGNMENT':''}</div><h2>{field(item,'first_name','Volunteer')} {field(item,'last_name')}</h2>{field(item,'career_cluster')&&<span className="status-pill">{field(item,'career_cluster')}</span>}<p>{field(item,'bio','This volunteer has not added a bio.')}</p><div><b>Skills & interests</b><span>{field(item,'skills',field(item,'interests','Not listed'))}</span></div>{[field(item,'city'),field(item,'state')].filter(Boolean).join(', ')&&<small>{[field(item,'city'),field(item,'state')].filter(Boolean).join(', ')}</small>}</article>)}</div>:<Empty icon={Users} title="No volunteer matches yet" text="Suitable volunteers appear here when their profiles are readable by your organization. Add skills to volunteer profiles and describe your opportunities to improve matches."/>}</>;
}
function VolunteerImportPanel({user}:{user:MoxieUser}){
 const [parsed,setParsed]=useState<ParsedVolunteerImport|null>(null);
 const [fileName,setFileName]=useState('');
 const [reading,setReading]=useState(false);
 const [uploading,setUploading]=useState(false);
 const [error,setError]=useState('');
 const [result,setResult]=useState<{sentCount:number;failed:Array<{row:number;email:string;error:string}>;expiryHours?:number}|null>(null);
 const selectFile=async(event:React.ChangeEvent<HTMLInputElement>)=>{
  const file=event.target.files?.[0];
  if(!file)return;
  setError('');setResult(null);setParsed(null);setFileName(file.name);setReading(true);
  try{setParsed(await readVolunteerImport(file))}
  catch(readError){setError(readError instanceof Error?readError.message:'Could not read this roster file.')}
  finally{setReading(false);event.target.value=''}
 };
 const downloadTemplate=()=>{
  const url=URL.createObjectURL(new Blob([volunteerCsvTemplate()],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;link.download='moxie-volunteer-template.csv';link.click();
  URL.revokeObjectURL(url);
 };
 const upload=async()=>{
  if(!parsed?.volunteers.length)return;
  setError('');setResult(null);setUploading(true);
  try{
   const {jwt}=await account.createJWT();
   const response=await fetch('/api/volunteer-import',{
    method:'POST',
    headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt}`},
    body:JSON.stringify({volunteers:parsed.volunteers})
   });
   const text=await response.text();
   type ImportResponse={sentCount?:number;failed?:Array<{row:number;email:string;error:string}>;expiryHours?:number;error?:string};
   let body:ImportResponse|null=null;
   try{body=text?JSON.parse(text) as ImportResponse:null}catch{body=null}
   if(!body&&response.status===404)throw new Error('The /api/volunteer-import endpoint is unavailable. Use Vercel deployment or `vercel dev`; plain Vite does not run serverless API routes.');
   if(!body)throw new Error(`Volunteer import returned an invalid response (HTTP ${response.status}).`);
   if(!response.ok)throw new Error(body.error||'Could not import this volunteer roster.');
   setResult({sentCount:body.sentCount||0,failed:body.failed||[],expiryHours:body.expiryHours||24});
  }catch(uploadError){
   setError(uploadError instanceof Error?uploadError.message:'Could not import this volunteer roster.');
  }finally{setUploading(false)}
 };
 return <section className="org-import-panel">
  <div className="org-import-heading"><div className="org-import-icon"><FileSpreadsheet size={20}/></div><div><div className="eyebrow">BULK VOLUNTEER ONBOARDING</div><h2>Import volunteer roster</h2><p>Upload a CSV or Excel file. Each volunteer receives a unique 8-digit activation code by email, valid for 24 hours.</p></div></div>
  <div className="org-import-actions"><label className="outline-btn org-import-file"><Upload size={15}/>{reading?'Reading file…':'Upload volunteer roster'}<input type="file" accept=".csv,.xlsx" onChange={event=>void selectFile(event)} disabled={reading||uploading}/></label><button type="button" className="text-btn" onClick={downloadTemplate}><Download size={15}/> Download template</button></div>
  <p className="org-import-hint">Each activation code expires 24 hours after the invitation email is sent. Volunteers can then create a password and join your organization. Required columns: <strong>Name</strong> and <strong>Email</strong> (or <strong>First Name</strong>, <strong>Last Name</strong>, and <strong>Email</strong>). Up to 250 volunteers per file; files must be under 5 MB.</p>
  {fileName&&<p className="org-import-filename">{fileName}</p>}
  {parsed&&<div className="org-import-summary" role="status">{parsed.volunteers.length} valid volunteer{parsed.volunteers.length===1?'':'s'} ready to invite.</div>}
  {parsed?.issues.map((issue,index)=><div className="org-import-issue" key={`${issue.row}-${index}`}>{issue.row?`Row ${issue.row}: `:''}{issue.message}</div>)}
  {error&&<div className="error-box" role="alert">{error}</div>}
  {result&&<div className="org-import-result" role="status"><strong>{result.sentCount} invitation{result.sentCount===1?'':'s'} sent.</strong>{result.sentCount>0&&<p>Activation codes expire {result.expiryHours||24} hours after each email is sent.</p>}{result.failed.length>0&&<div>{result.failed.map((item,index)=><p key={`${item.row}-${index}`}>Row {item.row}{item.email?` (${item.email})`:''}: {item.error}</p>)}</div>}</div>}
  <button type="button" className="primary-btn org-import-submit" onClick={()=>void upload()} disabled={uploading||reading||!parsed?.volunteers.length}>{uploading?'Sending invitations…':`Send ${parsed?.volunteers.length||0} invitation${parsed?.volunteers.length===1?'':'s'}`}</button>
 </section>;
}
function RecommendationPanel({user,recommendations,bookmarks,signups,onSave,onSignup,onDetails,onClearHistory,onBrowse}:{user:MoxieUser;recommendations:Array<{item:Row;score:number;reason:'profile'|'activity'|'profile-activity'|'upcoming'}>;bookmarks:Row[];signups:Row[];onSave:(item:Row)=>void;onSignup:(item:Row)=>void;onDetails:(item:Row)=>void;onClearHistory:()=>void;onBrowse:()=>void}){
 const reasonLabel={profile:'Matches your profile',activity:'Based on your activity','profile-activity':'Profile + activity match',upcoming:'Upcoming opportunity'};
 return <><PageHeading eyebrow="GOOD THINGS ALIGN" title={user.role==='org'?'Recommendations':'Volunteer Match'} subtitle="Opportunities ranked by your profile and activity." action={<button type="button" className="outline-btn" onClick={onClearHistory}>Clear view history</button>}/><div className="opportunity-grid recommendation-grid">{recommendations.map(({item,reason})=><div key={item.$id}><span className="recommendation-reason">{reasonLabel[reason]}</span><OpportunityCard item={item} saved={bookmarks.some(bookmark=>String(bookmark.opportunityID)===String(item.opportunityID))} signedUp={signups.some(signup=>sameOpportunityId(signup.opportunityID,item.opportunityID))} onSave={()=>onSave(item)} onSignup={()=>onSignup(item)} onDetails={()=>onDetails(item)}/></div>)}</div>{!recommendations.length&&<Empty icon={Sparkles} title="No upcoming opportunities yet" text="New listings will appear here when organizations add them." action={onBrowse} actionLabel="Browse opportunities"/>}</>;
}
function VolunteerMatchQuiz({answers,recommendations,bookmarks,signups,onComplete,onSave,onSignup,onDetails}:{answers:VolunteerQuizAnswers|null;recommendations:Array<{item:Row;score:number;reason:'profile'|'activity'|'profile-activity'|'upcoming'}>;bookmarks:Row[];signups:Row[];onComplete:(answers:VolunteerQuizAnswers)=>void;onSave:(item:Row)=>void;onSignup:(item:Row)=>void;onDetails:(item:Row)=>void}){
 const [open,setOpen]=useState(!answers);
 const [step,setStep]=useState(0);
 const [draft,setDraft]=useState<Partial<VolunteerQuizAnswers>>(answers||{});
 useEffect(()=>{if(answers)setOpen(false)},[answers]);
 const questions:Array<{key:keyof VolunteerQuizAnswers;title:string;options:{label:string;value:string}[]}>=[
  {key:'cause',title:'What cause matters most to you?',options:[
   {label:'Environment',value:'environment nature conservation parks wildlife'},
   {label:'Education',value:'education tutoring reading students school'},
   {label:'Community & hunger',value:'community food pantry meals hunger housing'},
   {label:'Health & wellness',value:'health wellness seniors healthcare hospital'},
   {label:'Animals',value:'animals pets animal rescue shelter'}
  ]},
  {key:'contribution',title:'How do you want to help?',options:[
   {label:'Hands-on work',value:'hands-on outdoor cleanup packing setup'},
   {label:'Teaching or mentoring',value:'teaching mentoring tutoring reading coaching'},
   {label:'Planning & organizing',value:'organizing events planning coordination teamwork'},
   {label:'Remote or digital help',value:'remote online digital writing virtual'},
   {label:'Fundraising',value:'fundraising donations marketing outreach'}
  ]},
  {key:'availability',title:'When are you usually available?',options:[
   {label:'Weekday daytime',value:'weekday daytime'},
   {label:'Weekday evenings',value:'weekday evening'},
   {label:'Weekends',value:'weekend'},
   {label:'My schedule is flexible',value:'flexible anytime'}
  ]},
  {key:'setting',title:'Where would you prefer to volunteer?',options:[
   {label:'In person',value:'in person local'},
   {label:'Remote',value:'remote virtual online'},
   {label:'Either',value:'in person remote flexible'}
  ]},
  {key:'impact',title:'What kind of impact energizes you?',options:[
   {label:'Help people directly',value:'direct service people'},
   {label:'Support behind the scenes',value:'operations behind scenes logistics'},
   {label:'Lead a group',value:'leadership team captain coordination'},
   {label:'Speak up for a cause',value:'advocacy awareness outreach'}
  ]}
 ];
 const current=questions[step];
 const choose=(value:string)=>{
  const next={...draft,[current.key]:value};
  setDraft(next);
  if(step===questions.length-1){
   onComplete(next as VolunteerQuizAnswers);
   setOpen(false);
   setStep(0);
  }else setStep(value=>value+1);
 };
 return <><PageHeading eyebrow="GOOD THINGS ALIGN" title="Volunteer Match" subtitle="Answer a few quick questions to find opportunities that fit you."/><section className="match-quiz">{answers&&!open?<><div className="match-quiz-heading"><div className="match-quiz-icon"><Sparkles size={22}/></div><div><div className="eyebrow">YOUR TOP MATCHES</div><h2>Three opportunities picked for you</h2><p>Based on your quiz answers and Moxie activity.</p></div><button type="button" className="outline-btn" onClick={()=>{setDraft(answers);setStep(0);setOpen(true)}}>Retake quiz</button></div><div className="opportunity-grid recommendation-grid">{recommendations.slice(0,3).map(({item,reason})=><div key={item.$id}><span className="recommendation-reason">{reason==='upcoming'?'Recommended for you':reason==='profile-activity'?'Quiz + activity match':reason==='activity'?'Based on your activity':'Quiz match'}</span><OpportunityCard item={item} saved={bookmarks.some(bookmark=>String(bookmark.opportunityID)===String(item.opportunityID))} signedUp={signups.some(signup=>sameOpportunityId(signup.opportunityID,item.opportunityID))} onSave={()=>onSave(item)} onSignup={()=>onSignup(item)} onDetails={()=>onDetails(item)}/></div>)}</div>{!recommendations.length&&<Empty icon={Sparkles} title="No opportunities to recommend yet" text="Check back when new volunteer opportunities are listed."/>}</>:<><div className="match-quiz-heading"><div className="match-quiz-icon"><Sparkles size={22}/></div><div><div className="eyebrow">PERSONALIZED MATCH QUIZ</div><h2>Find your best fit</h2><p>Answer five quick questions to get three tailored options.</p></div></div><div className="quiz-card"><div className="quiz-progress"><span>Question {step+1} of {questions.length}</span><div><i style={{width:`${((step+1)/questions.length)*100}%`}}/></div></div><h3>{current.title}</h3><div className="quiz-options">{current.options.map(option=><button type="button" key={option.value} onClick={()=>choose(option.value)}>{option.label}</button>)}</div>{step>0&&<button type="button" className="text-btn quiz-back" onClick={()=>setStep(value=>value-1)}><ArrowLeft size={15}/> Back</button>}</div></>}</section></>;
}
function Stat({icon:Icon,label,value}:{icon:any;label:string;value:string|number}){return <div className="stat-card"><div className="stat-icon"><Icon size={19}/></div><div><strong>{value}</strong><span>{label}</span></div></div>}
function safeExternalUrl(value:string) {
 const candidate=/^https?:\/\//i.test(value)?value:`https://${value}`;
 try{const parsed=new URL(candidate);return ['http:','https:'].includes(parsed.protocol)&&parsed.hostname.includes('.')?parsed.toString():''}catch{return ''}
}
function opportunityLinks(item:Row) {
 const fields:Array<[string,string[]]>=[
  ['Register', ['registration_url','signup_url','sign_up_url','application_url','registration_link']],
  ['Event information', ['event_url','website_url','website','external_url','external_link','url']]
 ];
 const links:Array<{label:string;url:string}>=[];
 const seen=new Set<string>();
 for(const [label,keys] of fields){
  const value=keys.map(key=>field(item,key).trim()).find(Boolean);
  if(!value)continue;
  const url=safeExternalUrl(value);
  if(url&&!seen.has(url)){links.push({label,url});seen.add(url)}
 }
 return links;
}
function OpportunityDetails({item,saved,signedUp,onBack,onSave,onSignup}:{item:Row;saved:boolean;signedUp:boolean;onBack:()=>void;onSave:()=>void;onSignup:()=>void}){
 const title=field(item,'title','Volunteer opportunity');
 const description=field(item,'description','More information about this opportunity has not been provided yet.');
 const category=field(item,'category','Community');
 const remote=item.is_remote===true||item.is_remote===1||item.is_remote==='true';
 const location=[field(item,'address'),field(item,'location'),field(item,'city'),field(item,'state')].filter(Boolean).join(', ');
 const links=opportunityLinks(item);
 const contactEmail=field(item,'contact_email');
 const emailIsValid=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail);
 const mapUrl=location&&!remote?`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`:'';
 const startTime=field(item,'start_time',field(item,'event_time'));
 const endTime=field(item,'end_time');
 const extraDetails=[
  ['Organization',field(item,'organization_name',field(item,'org_name'))],
  ['Eligibility',field(item,'eligibility')],
  ['What to bring',field(item,'what_to_bring')],
  ['Additional information',field(item,'additional_info',field(item,'instructions'))]
 ].filter(([,value])=>value);
 const imageUrl=field(item,'img_url').trim()||'/discover.jpg';
 return <div className="opportunity-detail-page">
  <button type="button" className="outline-btn" onClick={onBack}><ArrowLeft size={15}/> Back</button>
  <article className="opportunity-detail">
   <div className="opportunity-detail-image"><img src={imageUrl} alt="" onError={event=>{if(!event.currentTarget.src.endsWith('/discover.jpg'))event.currentTarget.src='/discover.jpg'}}/></div>
   <div className="opportunity-detail-content">
    <div className="eyebrow">{category}</div>
    <h1>{title}</h1>
    <div className="opportunity-detail-actions">
     <button type="button" className="outline-btn" onClick={onSave}><Bookmark size={15} fill={saved?'currentColor':'none'}/>{saved?'Saved':'Save opportunity'}</button>
     <button type="button" className="primary-btn detail-signup" onClick={onSignup} disabled={signedUp}>{signedUp?"You're signed up":'Sign up'} {!signedUp}</button>
    </div>
    <div className="opportunity-detail-facts">
     <div><CalendarDays size={17}/><span>{fmtDate(item.event_date)}</span></div>
     {startTime&&<div><Clock3 size={17}/><span>{startTime}{endTime?` – ${endTime}`:''}</span></div>}
     <div><MapPin size={17}/><span>{remote?'Remote opportunity':location||'Location to be announced'}</span></div>
    </div>
    <section className="opportunity-detail-section"><h2>About this opportunity</h2><p>{description}</p></section>
    {extraDetails.length>0&&<section className="opportunity-detail-section"><h2>More details</h2><dl>{extraDetails.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>}
    {(links.length>0||emailIsValid||mapUrl)&&<section className="opportunity-detail-section"><h2>Links & contact</h2><div className="opportunity-detail-links">
     {links.map(link=><a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer">{link.label}<ExternalLink size={14}/></a>)}
     {emailIsValid&&<a href={`mailto:${contactEmail}`}>Contact organizer <Mail size={14}/></a>}
     {mapUrl&&<a href={mapUrl} target="_blank" rel="noopener noreferrer">Get directions <ExternalLink size={14}/></a>}
    </div></section>}
   </div>
  </article>
 </div>
}
function OrganizationDetails({item,joined,joining,membershipUnavailable,onBack,onJoin}:{item:Row;joined:boolean;joining:boolean;membershipUnavailable:boolean;onBack:()=>void;onJoin:()=>void}){
  const name=field(item,'org_name','Organization');
  const websiteValue=['website_url','website','url'].map(key=>field(item,key).trim()).find(Boolean)||'';
  const website=websiteValue?safeExternalUrl(websiteValue):'';
  const email=field(item,'contact_email');
  const validEmail=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const location=[field(item,'address'),field(item,'city'),field(item,'state')].filter(Boolean).join(', ');
  return <div className="opportunity-detail-page">
   <button type="button" className="outline-btn" onClick={onBack}><ArrowLeft size={15}/> Back to organizations</button>
   <article className="organization-detail">
    <div className="organization-detail-mark"><Building2 size={30}/></div>
    <div className="eyebrow">MOXIE COMMUNITY ORGANIZATION</div>
    <h1>{name}</h1>
    <p className="organization-detail-description">{field(item,'description','This organization has not added a description yet.')}</p>
    <button type="button" className="primary-btn org-join-button" disabled={joined||joining||membershipUnavailable||item.orgID==null} onClick={onJoin}>
     {joined?'You are a member':joining?'Joining…':membershipUnavailable?'Join unavailable':'Join organization'}
    </button>
    {membershipUnavailable&&<p className="organization-membership-note" role="status">Your membership status could not be verified. Check org_members read permissions before joining.</p>}
    <div className="organization-detail-information">
     {location&&<div><MapPin size={16}/><span>{location}</span></div>}
     {website&&<div><ExternalLink size={16}/><a href={website} target="_blank" rel="noopener noreferrer">Organization website</a></div>}
     {validEmail&&<div><Mail size={16}/><a href={`mailto:${email}`}>{email}</a></div>}
     {field(item,'phone')&&<div><span className="organization-phone-label">Phone</span><a href={`tel:${field(item,'phone')}`}>{field(item,'phone')}</a></div>}
    </div>
    {field(item,'mission')&&<section className="opportunity-detail-section"><h2>Mission</h2><p>{field(item,'mission')}</p></section>}
   </article>
  </div>
}
function OpportunityCard({item,saved,signedUp,onSave,onSignup,onDetails}:{item:Row;saved:boolean;signedUp:boolean;onSave:()=>void;onSignup:()=>void;onDetails:()=>void}){
 const imageUrl=field(item,'img_url').trim()||'/discover.jpg';
 return <article className="op-card"><div className="op-card-image"><img src={imageUrl} alt="" style={{width:'100%',height:'100%',objectFit:'cover',display:'block'}} onError={event=>{if(!event.currentTarget.src.endsWith('/discover.jpg'))event.currentTarget.src='/discover.jpg'}}/><div aria-hidden="true" style={{position:'absolute',inset:0,background:'linear-gradient(0deg,rgba(45,26,62,.42),transparent)',pointerEvents:'none'}}/><span className="category-pill">{field(item,'category','Community')}</span><button className={`save-btn ${saved?'saved':''}`} onClick={onSave} aria-label={saved?'Remove bookmark':'Bookmark'}><Bookmark size={17} fill={saved?'currentColor':'none'}/></button></div><div className="op-card-body"><h3>{field(item,'title','Volunteer opportunity')}</h3><p>{field(item,'description','Make a difference in your community.').slice(0,112)}{field(item,'description').length>112?'…':''}</p><div className="op-meta"><span><CalendarDays size={14}/>{fmtDate(item.event_date)}</span><span><MapPin size={14}/>{field(item,'city',item.is_remote?'Remote':'Location TBD')}</span></div><div className="op-card-footer"><span className="remote-tag">{item.is_remote?'Remote-friendly':'In person'}</span><div className="op-card-actions"><button type="button" className="card-details-button" onClick={onDetails}>Details</button><button type="button" className="card-signup-button" onClick={onSignup} disabled={signedUp}>{signedUp?'Signed up':'Sign up'}</button></div></div></div></article>
}
function Empty({icon:Icon,title,text,action,actionLabel}:{icon:any;title:string;text:string;action?:()=>void;actionLabel?:string}){return <div className="empty-state"><div className="empty-icon"><Icon size={25}/></div><h3>{title}</h3><p>{text}</p>{action&&<button className="outline-btn" onClick={action}>{actionLabel||'Continue'}</button>}</div>}
function Announcements({user,notify}:{user:MoxieUser;notify:(message:string)=>void}){
 const [items,setItems]=useState<Row[]>([]);
 const [busy,setBusy]=useState(true);
 const [posting,setPosting]=useState(false);
 const [error,setError]=useState('');
 const [loadError,setLoadError]=useState('');
 const [deliveryReport,setDeliveryReport]=useState<{sent:number;members:number;warning:string}|null>(null);
 const [title,setTitle]=useState('');
 const [body,setBody]=useState('');
 const load=useCallback(async()=>{
  setBusy(true);setLoadError('');
  try{
   // Announcements are scoped to the organizations relevant to this account.
   // Organization accounts see only their own posts; volunteers see posts
   // from organizations they have joined.
   let allowedOrgIDs = new Set<number>();

   if(user.role==='org'){
    const profiles=await listRows(
     TABLE.organizations,
     [Query.equal('userID',[user.userID])],
     2
    );
    const orgID=Number(profiles[0]?.orgID);
    if(!Number.isSafeInteger(orgID)||orgID<=0){
     throw new Error('No valid organization profile is linked to this account.');
    }
    allowedOrgIDs.add(orgID);
   }else{
    const memberships=await listRows(
     TABLE.orgMembers,
     [Query.equal('userID',[user.userID])],
     300
    );
    allowedOrgIDs=new Set(
     memberships
      .map(member=>Number(member.orgID))
      .filter(orgID=>Number.isSafeInteger(orgID)&&orgID>0)
    );
   }

   if(allowedOrgIDs.size===0){
    setItems([]);
   }else{
    // Filter by authorized organization IDs in the client. This avoids
    // requiring a new composite Appwrite index just for the announcement feed.
    const allRows=await listRows(
     TABLE.announcements,
     [Query.orderDesc('created_at')],
     500
    );
    setItems(allRows.filter(row=>allowedOrgIDs.has(Number(row.orgID))));
   }
  }catch(loadError){
   const message=loadError instanceof Error?loadError.message:'Could not load announcements.';
   setItems([]);
   setLoadError(message);
  }finally{setBusy(false)}
 },[user.role,user.userID]);
 useEffect(()=>{void load()},[load]);
 const submit=async(event:React.FormEvent<HTMLFormElement>)=>{
  event.preventDefault();setError('');setPosting(true);
  try{
   const {jwt}=await account.createJWT();
   const response=await fetch('/api/announcements',{
    method:'POST',
    headers:{'Content-Type':'application/json',Authorization:`Bearer ${jwt}`},
    body:JSON.stringify({title,body})
   });
   const text=await response.text();
   let result:{announcement?:Row;error?:string;notificationsSent?:number;membersFound?:number;notificationWarning?:string}|null=null;
   try{result=text?JSON.parse(text) as {announcement?:Row;error?:string;notificationsSent?:number;membersFound?:number;notificationWarning?:string}:null}catch{result=null}
   if(!result&&response.status===404)throw new Error('The /api/announcements endpoint is unavailable. Use Vercel deployment or `vercel dev`; plain Vite does not run serverless API routes.');
   if(!result)throw new Error(`Announcement service returned an invalid response (HTTP ${response.status}). Check the deployed Vercel API route.`);
   if(!response.ok)throw new Error(result.error||'Could not publish the announcement.');
   if(!result.announcement)throw new Error('Announcement was published but the server returned no announcement record.');
   const announcement=result.announcement;
   setItems(current=>[announcement,...current]);
   const sent=Number.isFinite(result.notificationsSent)?Number(result.notificationsSent):0;
   const members=Number.isFinite(result.membersFound)?Number(result.membersFound):0;
   const warning=typeof result.notificationWarning==='string'?result.notificationWarning:'';
   setDeliveryReport({sent,members,warning});
   setTitle('');setBody('');
   if(warning) notify(`Announcement published, but only ${sent} notification(s) were sent. See the delivery report.`);
   else notify(`Announcement published. ${sent} member notification(s) sent.`);
  }catch(submitError){
   setError(submitError instanceof Error?submitError.message:'Could not publish the announcement.');
  }finally{setPosting(false)}
 };
 return <><PageHeading eyebrow="COMMUNITY UPDATES" title="Announcements" subtitle="News and updates shared by organizations."/>
  {user.role==='org'&&<form className="announcement-form" onSubmit={submit}>
   <div className="eyebrow">SHARE AN UPDATE</div>
   <h2>Make an announcement</h2>
   <label>Title<input value={title} onChange={event=>setTitle(event.target.value)} maxLength={120} required placeholder="A short headline"/></label>
   <label>Announcement<textarea value={body} onChange={event=>setBody(event.target.value)} maxLength={2000} required rows={4} placeholder="Share an update with the Moxie community."/></label>
   {error&&<div className="error-box" role="alert">{error}</div>}
   {deliveryReport&&<div className={`announcement-delivery ${deliveryReport.warning?"warning":"success"}`} role="status"><strong>Notification delivery: {deliveryReport.sent} sent</strong>{deliveryReport.warning?<p>{deliveryReport.warning}</p>:<p>{deliveryReport.members===0?'There are no organization members to notify.':`Notifications were created for all ${deliveryReport.members} organization member(s).`}</p>}</div>}
   <button type="submit" className="primary-btn" disabled={posting}>{posting?'Publishing…':'Publish announcement'} <ArrowRight size={15}/></button>
  </form>}
  {loadError&&<div className="error-box" role="alert">{loadError}</div>}
  <div className="section-heading announcement-list-heading"><div><div className="eyebrow">LATEST NEWS</div><h2>Community announcements</h2></div><button type="button" className="outline-btn" onClick={()=>void load()} disabled={busy}><RefreshCw size={15}/> Refresh</button></div>
  {busy?<div className="page-loading"><span className="spinner"/>Loading announcements…</div>:loadError?null:<div className="list-panel">{items.length?items.map(item=><div className="announcement-row" key={item.$id}><div className="eyebrow">{fmtDate(field(item,'created_at',item.$createdAt||''))}</div><h3>{field(item,'title','Announcement')}</h3><p>{field(item,'body')}</p></div>):<Empty icon={Bell} title="No announcements yet" text="New community updates will appear here."/>}</div>}
 </>;
}
