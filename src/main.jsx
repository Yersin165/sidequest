import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDownToLine, ArrowLeftRight, ArrowRight, ArrowUpRight, Check, ChevronDown, CircleHelp, Coffee, Compass, Download, Map, MapPin, Mountain, Plus, Search, ShoppingBag, SlidersHorizontal, Utensils, Wallet, Users, X } from 'lucide-react';
import './styles.css';
import { LandingPage, TripsPage, PlanPage, VotePage } from './pages.jsx';
import { api } from './api.js';
import { tripPhotos } from './tripPhotos.js';

const avatarColors = ['blue','navy','teal','purple'];
const money = (n) => `${Number(n).toLocaleString('en-US',{maximumFractionDigits:2})} ₸`;
const maxPhotoBytes = 4 * 1024 * 1024;
function readPhotoFile(file) {
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))return Promise.reject(new Error('Choose a JPG, PNG, or WebP image.'));
  if(file.size>maxPhotoBytes)return Promise.reject(new Error('Choose an image smaller than 4 MB.'));
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(new Error('The selected image could not be read.'));
    reader.readAsDataURL(file);
  });
}

function Avatar({ person, size = 'md' }) {
  return <span className={`avatar ${person.color} ${size}`} title={person.name}>{person.initials}</span>;
}
function Button({ children, kind = 'secondary', onClick, icon: Icon }) {
  return <button className={`button ${kind}`} onClick={onClick}>{Icon && <Icon size={17}/>}<span>{children}</span></button>;
}
function AuthPage({mode,setMode,onBack,onSubmit,onResend,onGuest,busy,error,info,actionUrl,isGuest=false,initialName=''}) {
  const title={login:'Welcome back',register:'Make plans together',forgot:'Reset your password',reset:'Choose a new password'}[mode];
  const description=isGuest&&mode==='register'?'Create an account to keep your trips and planning data.':{login:'Sign in to pick up where your group left off.',register:'Create an account to start planning with your people.',forgot:'We’ll send a secure reset link if that email is registered.',reset:'Choose a new password for your Sidequest account.'}[mode];
  return <main className="auth-shell"><section className="auth-card">
    <div className="auth-brand"><span className="brand-mark"><Compass size={20}/></span><b>sidequest</b></div><span className="eyebrow">GOOD TIMES. FAIR SPLITS.</span><h1>{title}</h1><p>{description}</p>
    {error&&<div className="auth-error" role="alert">{error}{((mode==='login'&&error.includes('Confirm your email'))||(mode==='register'&&error.includes('confirmation email'))) &&<button type="button" onClick={onResend}>Send another confirmation link</button>}</div>}
    {info&&<div className="auth-info" role="status">{info}{actionUrl&&<a href={actionUrl}>Continue securely</a>}</div>}
    {mode==='login'&&!isGuest&&<button type="button" className="button primary auth-submit" onClick={onGuest} disabled={busy}>Try the full app without registering <ArrowRight size={16}/></button>}
    <form onSubmit={onSubmit}>
      {mode==='register'&&<label>Your name<input name="name" autoComplete="name" defaultValue={initialName==='Guest'?'':initialName} required minLength="2" maxLength="80" placeholder="How should we call you?"/></label>}
      {mode!=='reset'&&<label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@example.com"/></label>}
      {!['forgot'].includes(mode)&&<label>{mode==='reset'?'New password':'Password'}<input name="password" type="password" autoComplete={mode==='login'?'current-password':'new-password'} minLength={['register','reset'].includes(mode)?12:1} maxLength="128" required placeholder={['register','reset'].includes(mode)?'At least 12 characters':'Your password'}/></label>}
      <button className={`button ${mode==='login'?'secondary':'primary'} auth-submit`} disabled={busy}>{busy?'Please wait…':mode==='login'?'Sign in':mode==='register'?'Create account':mode==='forgot'?'Send reset link':'Update password'} <ArrowRight size={16}/></button>
    </form>
    {mode==='login'&&<button className="auth-switch" onClick={()=>setMode('forgot')}>Forgot your password?</button>}
    {mode!=='login'&&<button className="auth-switch" onClick={isGuest&&mode==='register'?onBack:()=>setMode('login')}>{isGuest&&mode==='register'?'Back to your trip':'Back to sign in'}</button>}
    {mode==='login'&&<button className="auth-switch" onClick={()=>setMode('register')}>New to Sidequest? Create an account</button>}
    {mode==='register'&&<button className="auth-switch" onClick={()=>setMode('login')}>Already have an account? Sign in</button>}
    {isGuest&&mode==='login'&&<button className="auth-switch" onClick={onBack}>Back to your trip</button>}
  </section></main>;
}
function App() {
  const [page, setPage] = useState(() => { const value=window.location.hash.slice(1); return value==='day2'?'plan':['home','trips','plan','vote','expenses'].includes(value)?value:'home'; });
  const [account, setAccount] = useState(null);
  const [guestAuthOpen, setGuestAuthOpen] = useState(()=>['/login','/register','/forgot'].includes(window.location.pathname));
  const [authMode, setAuthMode] = useState(()=>{
    const params=new URLSearchParams(window.location.search);
    if(params.has('reset'))return 'reset';
    if(window.location.pathname === '/register')return 'register';
    if(window.location.pathname === '/forgot')return 'forgot';
    return 'login';
  });
  const [authToken, setAuthToken] = useState(()=>new URLSearchParams(window.location.search).get('reset')||'');
  const [authInfo, setAuthInfo] = useState('');
  const [authActionUrl, setAuthActionUrl] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState('');
  const [flowModal, setFlowModal] = useState('');
  const [selectedPlace, setSelectedPlace] = useState(null);
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [routeEstimate, setRouteEstimate] = useState(null);
  const [routeEstimateError, setRouteEstimateError] = useState('');
  const [routeMinutes, setRouteMinutes] = useState('');
  const [routeLoading, setRouteLoading] = useState(false);
  const [tripName, setTripName] = useState('My trip');
  const [trips, setTrips] = useState([]);
  const [activeTripId, setActiveTripId] = useState(null);
  const [activeTrip, setActiveTrip] = useState(null);
  const [selectedPlanDay, setSelectedPlanDay] = useState(() => window.location.hash.slice(1)==='day2'?2:1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [places, setPlaces] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [day, setDay] = useState('All days');
  const [person, setPerson] = useState('All people');
  const [personOpen, setPersonOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(false);
  const [notice, setNotice] = useState('');
  const [people, setPeople] = useState([]);
  const periodLabel = day === 'All days' ? 'All days' : `Day ${day}`;
  const expensesInPeriod = useMemo(() => expenses.filter(expense => day === 'All days' || expense.day === Number(day)), [expenses, day]);
  const placesInPeriod = useMemo(() => places.filter(place => day === 'All days' || place.day === Number(day)), [places, day]);
  const total = expensesInPeriod.reduce((sum, expense) => sum + Number(expense.amount), 0);
  const estimatedTotal = placesInPeriod.reduce((sum, place) => sum + Number(place.cost || 0), 0);
  const estimatedPerPerson = estimatedTotal / Math.max(people.length, 1);
  const settlements = useMemo(() => {
    if(!people.length)return [];
    const wholeTotal=Math.round(total);const baseShare=Math.floor(wholeTotal/people.length);const remaining=wholeTotal%people.length;
    const balances=people.map((p,index)=>({name:p.name,balance:expensesInPeriod.filter(e=>e.person===p.name).reduce((n,e)=>n+Number(e.amount),0)-baseShare-(index<remaining?1:0)}));
    const debtors=balances.filter(p=>p.balance<0).map(p=>({...p,amount:-p.balance}));
    const creditors=balances.filter(p=>p.balance>0).map(p=>({...p,amount:p.balance}));
    const result=[];let i=0,j=0;
    while(i<debtors.length&&j<creditors.length){const amount=Math.min(debtors[i].amount,creditors[j].amount);result.push({from:debtors[i].name,to:creditors[j].name,amount});debtors[i].amount-=amount;creditors[j].amount-=amount;if(debtors[i].amount<=0)i++;if(creditors[j].amount<=0)j++;}
    return result;
  },[expensesInPeriod,people,total]);
  const settlementTotal = settlements.reduce((sum,item)=>sum+item.amount,0);
  useEffect(()=>{if(selectedPlanDay>Number(activeTrip?.days||1))setSelectedPlanDay(1)},[activeTrip?.id,activeTrip?.days,selectedPlanDay]);
  useEffect(()=>{if(day!=='All days'&&Number(day)>Number(activeTrip?.days||1))setDay('All days')},[activeTrip?.id,activeTrip?.days,day]);
  useEffect(() => {
    const params=new URLSearchParams(window.location.search);const verification=params.get('verify');const invite=params.get('invite');
    const initialize=verification?api(`/auth/verify?token=${encodeURIComponent(verification)}`):api('/me');
    initialize.then(({user})=>enterApp(user,invite)).catch(error=>{if(verification){setAuthMode('login');setLoadError(error.message);window.history.replaceState({},'',window.location.pathname)}else if(!error.message.includes('sign in'))setLoadError(error.message)}).finally(()=>setLoading(false));
  }, []);
  async function enterApp(user,inviteCode=null) {
    setAccount(user);
    if(inviteCode){const {trip}=await api('/join',{method:'POST',body:{code:inviteCode}});acceptTrip(trip);setPage('plan');window.history.replaceState({},'','#plan');}
    else {await loadTrips(user);setPage('trips');if(new URLSearchParams(window.location.search).has('verify'))window.history.replaceState({},'',window.location.pathname);}
  }
  async function startGuest() {
    setAuthBusy(true);
    try {
      const {user}=await api('/auth/guest',{method:'POST',body:{}});
      await enterApp(user,new URLSearchParams(window.location.search).get('invite'));
      setGuestAuthOpen(false);
      setLoadError('');
    } catch(error) { setLoadError(error.message); }
    finally { setAuthBusy(false); }
  }
  async function loadTrips(currentAccount=account) {
    const {trips:loaded}=await api('/trips');setTrips(loaded);
    const selected=loaded.find(t=>t.id===activeTripId)||loaded[0]||null;
    if(selected){setActiveTripId(selected.id);setActiveTrip(selected);setTripName(selected.name);setPlaces(selected.places);setExpenses(selected.expenses);setPeople(selected.people.map((p,i)=>({name:p.name,initials:p.name.slice(0,1).toUpperCase(),color:avatarColors[i%avatarColors.length]})));}
    else {setActiveTrip(null);setActiveTripId(null);setPlaces([]);setExpenses([]);setPeople(currentAccount?[{name:currentAccount.name,initials:currentAccount.name.slice(0,1).toUpperCase(),color:'blue'}]:[]);}
    setLoadError('');
  }
  async function submitAuth(event) {
    event.preventDefault();setAuthBusy(true);const form=new FormData(event.currentTarget);
    try{
      if(authMode==='forgot'){
        const result=await api('/auth/forgot-password',{method:'POST',body:{email:form.get('email')}});setAuthInfo(result.message);setAuthActionUrl(result.reset_url||'');
      } else if(authMode==='reset') {
        const result=await api('/auth/reset-password',{method:'POST',body:{token:authToken,password:form.get('password')}});setAuthInfo(result.message);setAuthMode('login');setAuthToken('');setAuthActionUrl('');window.history.replaceState({},'',window.location.pathname);
      } else if(authMode==='register') {
        const result=await api('/auth/register',{method:'POST',body:{name:form.get('name'),email:form.get('email'),password:form.get('password'),invite:new URLSearchParams(window.location.search).get('invite')}});
        if(result.user){await enterApp(result.user,new URLSearchParams(window.location.search).get('invite'));setGuestAuthOpen(false);setAuthInfo('');setLoadError('')}
        else {setAuthInfo(result.message);setAuthActionUrl(result.verification_url||'')}
      } else {
        const {user}=await api('/auth/login',{method:'POST',body:{email:form.get('email'),password:form.get('password')}});await enterApp(user,new URLSearchParams(window.location.search).get('invite'));setGuestAuthOpen(false);setLoadError('');
      }
    } catch(error){setLoadError(error.message)}finally{setAuthBusy(false)}
  }
  async function resendConfirmation(event){event.preventDefault();setAuthBusy(true);const email=new FormData(event.currentTarget.closest('.auth-card').querySelector('form')).get('email');try{const result=await api('/auth/resend-verification',{method:'POST',body:{email,invite:new URLSearchParams(window.location.search).get('invite')}});setAuthInfo(result.message);setAuthActionUrl(result.verification_url||'')}catch(error){setLoadError(error.message)}finally{setAuthBusy(false)}}
  async function saveAccountSettings(event) {
    event.preventDefault();const form=new FormData(event.currentTarget);setAccountBusy(true);setAccountError('');
    try {
      const {user}=await api('/auth/account',{method:'POST',body:{
        name:form.get('name'),email:form.get('email'),currentPassword:form.get('currentPassword'),newPassword:form.get('newPassword'),
      }});
      setAccount(user);setFlowModal('');flash('Account details updated.');
      try { await loadTrips(user); } catch(error) { setLoadError(error.message); }
    } catch(error) { setAccountError(error.message); }
    finally { setAccountBusy(false); }
  }
  async function signOut(){
    try{await api('/auth/logout',{method:'POST',body:{}})}catch{}
    setAccount(null);setTrips([]);setActiveTrip(null);setActiveTripId(null);setPlaces([]);setExpenses([]);setPeople([]);
    setFlowModal('');setPage('home');setAuthMode('login');setGuestAuthOpen(false);setAuthInfo('');setAuthActionUrl('');setLoadError('');
    window.history.replaceState({},'',window.location.pathname === '/login' || window.location.pathname === '/register' || window.location.pathname === '/forgot'
      ? '/'
      : window.location.pathname+window.location.search);
  }
  function acceptTrip(trip) {
    setActiveTrip(trip); setActiveTripId(trip.id); setTripName(trip.name);
    setPlaces(trip.places || []); setExpenses(trip.expenses || []);
    setPeople((trip.people||[]).map((p,i)=>({name:p.name,initials:p.name.slice(0,1).toUpperCase(),color:avatarColors[i%avatarColors.length]})));
    setTrips(current => [trip, ...current.filter(item => item.id !== trip.id)]);
  }
  function acceptTripResponse(response) { if (response?.trip) acceptTrip(response.trip); }
  function resetExpenseFilters(){setDay('All days');setPerson('All people');setPersonOpen(false);setQuery('')}
  const shown = useMemo(() => expensesInPeriod.filter(e => (person === 'All people' || e.person === person) && `${e.name} ${e.place} ${e.category} ${e.person}`.toLowerCase().includes(query.toLowerCase())), [expensesInPeriod, person, query]);
  function go(next) { setPage(next); window.history.replaceState({}, '', `#${next}`); window.scrollTo({top:0,behavior:'smooth'}); }
  function flash(message) { setNotice(message); window.setTimeout(() => setNotice(''), 2600); }
  function startTrip(){setTripName('My trip');setFlowModal('createTrip')}
  function exportSummary() {
    const rows = [['Expense','Place','Day','Paid by','Amount'], ...shown.map(e => [e.name,e.place,`Day ${e.day}`,e.person,e.amount])];
    const csv=rows.map(row=>row.map(value=>{const text=String(value??'');const safe=/^[=+\-@]/.test(text)?`'${text}`:text;return `"${safe.replaceAll('"','""')}"`}).join(',')).join('\r\n');
    const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); link.download = `sidequest-expenses-${day==='All days'?'all-days':`day-${day}`}.csv`; link.click(); window.setTimeout(()=>URL.revokeObjectURL(link.href),1000); flash('The visible expenses were exported.');
  }
  async function addExpense(e) {
    e.preventDefault(); const form = new FormData(e.currentTarget);
    const expenseDay=Number(form.get('day'));
    try {
      const response = await api(`/trips/${activeTripId}/expenses`, {method:'POST',body:{name:form.get('name'),place:form.get('place')||'Trip expense',day:expenseDay,category:form.get('category'),person:form.get('person'),amount:Number(form.get('amount'))}});
      acceptTripResponse(response); setDay(String(expenseDay)); setModal(false); flash(`Expense saved to Day ${expenseDay}.`);
    } catch (error) { flash(error.message); }
  }
  async function addDay(){
    try{const {trip}=await api(`/trips/${activeTripId}/days`,{method:'POST',body:{}});acceptTrip(trip);setSelectedPlanDay(trip.days);flash(`Day ${trip.days} added to your trip.`)}catch(error){flash(error.message)}
  }
  async function saveTripChanges(changes) {
    try {
      const {trip}=await api(`/trips/${activeTripId}`,{method:'PUT',body:{
        name:activeTrip.name,destination:activeTrip.destination,startDate:activeTrip.start_date,
        days:activeTrip.days,cover:activeTrip.cover,...changes,
      }});
      acceptTrip(trip);
      return true;
    } catch(error) { flash(error.message);return false; }
  }
  async function savePlaceChanges(event) {
    event.preventDefault();const form=new FormData(event.currentTarget);
    try {
      const file=form.get('photo');
      const photoDataUrl=file?.size?await readPhotoFile(file):undefined;
      const response=await api(`/places/${selectedPlace.id}`,{method:'PUT',body:{
        name:form.get('name'),note:form.get('note'),category:form.get('category'),
        cost:Number(form.get('cost')||0),day:Number(form.get('day')),time:form.get('time'),photoDataUrl,
      }});
      acceptTripResponse(response);setFlowModal('');flash('Itinerary stop updated.');
    } catch(error) { flash(error.message); }
  }
  async function addPlaceWithPhoto(event) {
    event.preventDefault();const form=new FormData(event.currentTarget);
    try {
      const file=form.get('photo');
      const photoDataUrl=file?.size?await readPhotoFile(file):undefined;
      const response=await api(`/trips/${activeTripId}/places`,{method:'POST',body:{
        name:form.get('place'),note:form.get('note'),category:form.get('category'),cost:form.get('cost'),
        time:form.get('time'),day:selectedPlanDay,photoDataUrl,
      }});
      acceptTripResponse(response);setFlowModal('');flash(`${form.get('place')} saved to Day ${selectedPlanDay}.`);
    } catch(error) { flash(error.message); }
  }
  async function uploadTripPhoto(file) {
    try {
      const dataUrl=await readPhotoFile(file);
      const response=await api(`/trips/${activeTripId}/photo`,{method:'POST',body:{dataUrl}});
      acceptTripResponse(response);setFlowModal('');flash('Trip photo updated.');
    } catch(error) { flash(error.message); }
  }
  async function clearPlacePhoto(place) {
    try {
      const response=await api(`/places/${place.id}/photo`,{method:'DELETE'});
      acceptTripResponse(response);setFlowModal('');flash('Stop photo removed.');
    } catch(error) { flash(error.message); }
  }
  async function editRoute(from,to) {
    const current=(activeTrip?.routes||[]).find(route=>route.from_place_id===from.id&&route.to_place_id===to.id);
    setSelectedRoute({from,to});setRouteEstimate(null);setRouteEstimateError('');
    setRouteMinutes(current?String(current.travel_minutes):'');setFlowModal('editRoute');setRouteLoading(true);
    try {
      const query=new URLSearchParams({from:from.id,to:to.id});
      const {estimate}=await api(`/trips/${activeTripId}/route-estimate?${query}`);
      setRouteEstimate(estimate);
      if(!current)setRouteMinutes(value=>value||String(estimate.minutes));
    } catch(error) { setRouteEstimateError(error.message); }
    finally { setRouteLoading(false); }
  }
  async function saveRoute(event) {
    event.preventDefault();const form=new FormData(event.currentTarget);
    try {
      const response=await api(`/trips/${activeTripId}/routes`,{method:'PUT',body:{
        fromPlaceId:selectedRoute.from.id,toPlaceId:selectedRoute.to.id,travelMinutes:Number(form.get('travelMinutes')),
        estimatedMinutes:routeEstimate?.minutes??null,distanceMeters:routeEstimate?.distance_meters??null,
      }});
      acceptTripResponse(response);setFlowModal('');setSelectedRoute(null);flash('Navigation route saved.');
    } catch(error) { flash(error.message); }
  }
  async function deletePlace(place) {
    if(!window.confirm(`Delete ${place.name} from the itinerary? Votes and comments on this place will also be removed.`))return;
    try {
      const response=await api(`/places/${place.id}`,{method:'DELETE'});
      acceptTripResponse(response);flash(`${place.name} removed from the itinerary.`);
    } catch(error) { flash(error.message); }
  }
  async function deleteTrip() {
    if(!window.confirm(`Delete "${activeTrip.name}" and all of its itinerary, votes, expenses, and comments? This cannot be undone.`))return;
    try {
      await api(`/trips/${activeTripId}`,{method:'DELETE'});
      setTrips(current=>current.filter(trip=>trip.id!==activeTripId));setActiveTrip(null);setActiveTripId(null);
      setPlaces([]);setExpenses([]);setPeople([]);setSelectedPlace(null);setSelectedPlanDay(1);setFlowModal('');
      go('trips');flash('Trip deleted.');
    } catch(error) { flash(error.message); }
  }
  if(loading)return <main className="auth-shell"><div className="auth-card">Loading your Sidequest…</div></main>;
  if(!account||(account.is_guest&&guestAuthOpen))return <AuthPage mode={authMode} setMode={mode=>{setAuthMode(mode);setLoadError('');setAuthInfo('');setAuthActionUrl('')}} onBack={()=>{setAuthMode('login');setGuestAuthOpen(false);setLoadError('');setAuthInfo('');setAuthActionUrl('')}} onSubmit={submitAuth} onResend={resendConfirmation} onGuest={startGuest} busy={authBusy} error={loadError} info={authInfo} actionUrl={authActionUrl} isGuest={account?.is_guest} initialName={account?.name}/>;
  return <div className="app-shell">
      <header className="topbar">
      <button className="brand" onClick={()=>go('home')} aria-label="Sidequest home"><span className="brand-mark"><Compass size={20}/></span><span>sidequest</span></button>
      <nav className="desktop-nav" aria-label="Main navigation"><button className={page==='trips'?'active':''} onClick={()=>go('trips')}>My trips</button><button className={page==='plan'?'active':''} onClick={()=>go('plan')}>Plan</button><button className={page==='vote'?'active':''} onClick={()=>go('vote')}>Vote</button><button className={page==='expenses'?'active':''} onClick={()=>go('expenses')}>Expenses</button></nav>
      <div className="online"><i/>{people.length} {people.length===1?'person':'people'}</div>{account.is_guest?<button className="account-menu" onClick={()=>{setGuestAuthOpen(true);setAuthMode('register');setLoadError('');setAuthInfo('');setAuthActionUrl('')}} title="Create an account to keep your trips"><Avatar person={people.find(p=>p.name===account.name)||{name:account.name,initials:account.name.slice(0,1).toUpperCase(),color:'purple'}} size="sm"/><span>Save my trip</span></button>:<button className="account-menu" onClick={()=>{setAccountError('');setFlowModal('accountSettings')}} title="Account settings"><Avatar person={people.find(p=>p.name===account.name)||{name:account.name,initials:account.name.slice(0,1).toUpperCase(),color:'purple'}} size="sm"/><span>Account</span></button>}
    </header>
    <main className="workspace">
      {['plan','vote'].includes(page)&&!activeTrip&&<section className="subpage"><h1>Pick a trip first.</h1><p>Create a trip or join with your friends’ invite code to see its plans.</p><button className="button primary" onClick={()=>go('trips')}>Go to my trips <ArrowRight size={16}/></button></section>}
      {page==='expenses'&&!activeTrip&&<section className="subpage"><h1>Start or join a trip to track expenses.</h1><button className="button primary" onClick={()=>go('trips')}>Go to my trips <ArrowRight size={16}/></button></section>}
      {loading&&<div className="toast">Connecting to your trip…</div>}
      {loadError&&<div className="toast" role="status">{loadError} Start the app with <code>npm start</code>.</div>}
      {page==='home'&&<LandingPage onStart={startTrip} onTrips={()=>go('trips')} onHow={()=>setFlowModal('how')} onAccess={()=>setFlowModal('access')}/>}
      {page==='trips'&&<TripsPage trips={trips} onStart={(mode)=>mode==='join'?setFlowModal('joinTrip'):startTrip()} onOpen={(trip)=>{if(trip)acceptTrip(trip);resetExpenseFilters();setSelectedPlanDay(1);setSelectedPlace(null);go('plan')}}/>}
      {page==='plan'&&activeTrip&&<PlanPage trip={activeTrip} day={selectedPlanDay} onDayChange={setSelectedPlanDay} onAddDay={addDay} places={places} isOrganizer={activeTrip.owner_id===account.id} onEditTrip={()=>setFlowModal('editTrip')} onChangePhoto={()=>setFlowModal('changePhoto')} onDeleteTrip={deleteTrip} onEditPlace={place=>{setSelectedPlace(place);setFlowModal('editPlace')}} onDeletePlace={deletePlace} onEditRoute={editRoute} onAddPlace={()=>setFlowModal('addPlace')} onVote={place=>{if(place)setSelectedPlace(place);go('vote')}} onPlaceDetail={place=>{setSelectedPlace(place);setFlowModal('placeDetail')}}/>}
      {page==='vote'&&activeTrip&&<VotePage trip={activeTrip} initialDay={selectedPlanDay} initialPlaceId={selectedPlace?.id} accountId={account.id} places={places} onVote={async(place,choice)=>{try{const r=await api(`/places/${place.id}/vote`,{method:'PUT',body:{choice}});acceptTripResponse(r);flash('Your vote was saved for the group.')}catch(error){flash(error.message)}}} onDiscuss={async(place,message)=>{try{const r=await api(`/trips/${activeTripId}/comments`,{method:'POST',body:{placeId:place.id,message}});acceptTripResponse(r);flash(`Comment added to ${place.name}.`);return true}catch(error){flash(error.message);return false}}} onDeleteComment={async(comment)=>{if(!window.confirm('Delete your comment? This cannot be undone.'))return;try{const r=await api(`/comments/${comment.id}`,{method:'DELETE'});acceptTripResponse(r);flash('Comment deleted.')}catch(error){flash(error.message)}}}/>}
      {page==='expenses'&&activeTrip&&<>
      <section className="page-heading expenses-heading">
        <div className="heading-copy"><div className="eyebrow">{activeTrip?.name||'YOUR TRIP'} <span>/</span> {activeTrip?.destination||'SIDEQUEST'} <span>/</span> {activeTrip?.start_date||'DATES TO COME'}</div><h1>Trip costs, clearly split.</h1><p>{periodLabel} view · Estimates come from planned places; actual payments and balances use recorded expenses.</p></div>
        <div className="heading-actions"><div className="avatar-stack">{people.map(p=><Avatar key={p.name} person={p}/>)}</div><Button icon={Download} onClick={exportSummary}>Export expenses</Button><Button kind="primary" icon={Plus} onClick={()=>setModal(true)}>Add expense</Button></div>
      </section>
      <section className="metrics" aria-label="Trip cost summary">
        <article className="metric featured"><div className="metric-label">Planned place costs · {periodLabel} <MapPin size={19}/></div><strong>{money(estimatedTotal)}</strong><small>{placesInPeriod.length} itinerary place{placesInPeriod.length===1?'':'s'} · estimated group total</small></article>
        <article className="metric"><div className="metric-label">Estimated per person · {periodLabel} <Users size={19}/></div><strong>{money(estimatedPerPerson)}</strong><small>Equal share across {people.length} trip member{people.length===1?'':'s'}</small></article>
        <article className="metric"><div className="metric-label">Recorded spending · {periodLabel} <Wallet size={19}/></div><strong>{money(total)}</strong><small>{expensesInPeriod.length} actual expense{expensesInPeriod.length===1?'':'s'} recorded</small></article>
      </section>
      <section className="content-grid expenses-grid">
        <article className="panel ledger expenses-ledger">
          <div className="panel-heading"><div><h2>Recorded expenses · {periodLabel}</h2><p className="panel-subtitle">Actual payments entered by your group for this period.</p></div><div className="filters">
            <label className="expense-day-filter">Trip day<select value={day} onChange={e=>setDay(e.target.value)}><option value="All days">All days</option>{Array.from({length:Math.max(1,Number(activeTrip?.days)||1)},(_,i)=><option key={i+1} value={String(i+1)}>Day {i+1}</option>)}</select></label>
            <div className="select-wrap"><button className="select-button" onClick={()=>setPersonOpen(!personOpen)}>{person}<ChevronDown size={14}/></button>{personOpen&&<div className="select-menu"><button onClick={()=>{setPerson('All people');setPersonOpen(false)}}>All people</button>{people.map(p=><button key={p.name} onClick={()=>{setPerson(p.name);setPersonOpen(false)}}>{p.name}</button>)}</div>}</div>
          </div></div>
          <div className="searchbox"><Search size={16}/><input placeholder="Search expenses" value={query} onChange={e=>setQuery(e.target.value)}/><SlidersHorizontal size={15}/></div>
          <div className="table-head"><span>EXPENSE / ATTACHED EVENT</span><span>PAID BY</span><span>SPLIT</span><span>AMOUNT</span></div>
          <div className="expense-list">{shown.map((expense,i)=>{const Icon=({Food:Utensils,Activities:Mountain,Shopping:ShoppingBag,Transport:ArrowLeftRight,'Food & drink':Coffee})[expense.category]||Wallet;const payer=people.find(p=>p.name===expense.person)||people[0];return <div className="expense-row" key={expense.id||`${expense.name}-${i}`}><div className="expense-info"><div className={`expense-icon ${expense.color||'blue'}`}><Icon size={18}/></div><div><b>{expense.name}</b><small>{expense.place} <span>·</span> Day {expense.day}</small></div></div><div className="payer"><Avatar person={payer} size="xs"/><span>{payer.name}</span></div><span className="split"><b>{people.length} people</b><small>{money(Number(expense.amount)/Math.max(people.length,1))} each</small></span><b className="amount">{money(expense.amount)}</b></div>})}{shown.length===0&&<div className="empty">No expenses match those filters.</div>}</div>
          <button className="add-row" onClick={()=>setModal(true)}><Plus size={17}/> Add another expense</button>
        </article>
        <aside className="side-column">
          <article className="panel balance-panel estimate-panel"><div className="panel-heading"><div><h2>Estimated equal split · {periodLabel}</h2><p className="panel-subtitle">Place costs from this period’s itinerary, divided evenly.</p></div><MapPin size={19}/></div>
            <div className="estimate-callout"><span>Estimated share per person</span><strong>{money(estimatedPerPerson)}</strong><small>{money(estimatedTotal)} for {periodLabel.toLowerCase()} across {placesInPeriod.length} planned place{placesInPeriod.length===1?'':'s'}</small></div>
            {people.length?<div className="paid-list">{people.map(p=><div key={p.name}><span>{p.name}</span><b>{money(estimatedPerPerson)}</b></div>)}</div>:<p className="settlement-foot">Join a trip with your group to see each person’s share.</p>}
            {!placesInPeriod.length&&<p className="settlement-foot">Add estimated group costs to places in this period to build this estimate.</p>}
          </article>
          <article className="panel category-panel"><div className="panel-heading"><div><h2>Actual payments · {periodLabel}</h2><p className="panel-subtitle">Recorded expenses and balances for this period.</p></div></div>
            <div className="paid-list">{people.map(p=><div key={p.name}><span>{p.name} paid</span><b>{money(expensesInPeriod.filter(e=>e.person===p.name).reduce((sum,e)=>sum+Number(e.amount),0))}</b></div>)}</div>
            <div className="balance-callout actual-balance"><span className="callout-icon"><ArrowLeftRight size={17}/></span><div><b>{settlements.length?`${settlements.length} transfer${settlements.length===1?'':'s'} to settle`:total?'All even':'No payments yet'}</b><small>{total?'Based on recorded expenses split equally':'Add actual expenses to calculate balances'}</small></div><strong>{money(settlementTotal)}</strong></div>
            <div className="settlement-list">{settlements.map(s=><div className="settlement" key={s.from}><div className="settlement-copy"><b>{s.from} <span>→</span> {s.to}</b><small>{s.from} owes {s.to}</small><div className="settle-track"><i style={{width:`${Math.min(100,Math.round(s.amount/Math.max(total,1)*100))}%`}}/></div></div><strong>{money(s.amount)}</strong></div>)}</div>
          </article>
          <div className="trip-note"><MapPin size={15}/><span>Estimates come from places; balances use recorded payments.</span><button className="trip-note-link" onClick={()=>go('plan')}>Open plan <ArrowUpRight size={12}/></button></div>
        </aside>
      </section>
      </>}
    </main>
    <nav className="mobile-nav" aria-label="Mobile navigation"><button className={page==='trips'?'active':''} onClick={()=>go('trips')}><Compass/><span>Trips</span></button><button className={page==='plan'?'active':''} onClick={()=>go('plan')}><Map/><span>Plan</span></button><button className={page==='vote'?'active':''} onClick={()=>go('vote')}><Users/><span>Vote</span></button><button className={page==='expenses'?'active':''} onClick={()=>go('expenses')}><Wallet/><span>Expenses</span></button></nav>
    {notice&&<div className="toast"><Check size={16}/>{notice}</div>}
    {modal&&<div className="modal-backdrop" onClick={()=>setModal(false)}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">{activeTrip?.name||'YOUR TRIP'}</span><h2 id="modal-title">Add an expense</h2></div><button className="icon-button" aria-label="Close" onClick={()=>setModal(false)}><X/></button></div><form onSubmit={addExpense}><label>What was it for?<input name="name" required placeholder="e.g. Dinner at the market"/></label><div className="form-pair"><label>Amount paid (₸)<input name="amount" required type="number" min="1" placeholder="0"/></label><label>Paid by<select name="person">{people.map(p=><option key={p.name}>{p.name}</option>)}</select></label></div><div className="form-pair"><label>Category<select name="category"><option>Food</option><option>Activities</option><option>Shopping</option><option>Transport</option></select></label><label>Trip day<select name="day" defaultValue={page==='plan'?selectedPlanDay:(day==='All days'?1:Number(day))}>{Array.from({length:Math.max(1,Number(activeTrip?.days)||1)},(_,i)=><option key={i+1} value={i+1}>Day {i+1}</option>)}</select></label></div><label>Place <span className="optional">(optional)</span><input name="place" placeholder="Add a place"/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setModal(false)}>Cancel</button><button className="button primary" type="submit"><Plus size={17}/>Add expense</button></div></form></section></div>}
    {flowModal&&!['accountSettings','editTrip','editPlace','changePhoto','editRoute'].includes(flowModal)&&<div className="modal-backdrop" onClick={()=>setFlowModal('')}><section className="modal" role="dialog" aria-modal="true" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">SIDEQUEST</span><h2>{flowModal==='createTrip'?'Start a sidequest':flowModal==='joinTrip'?'Join a trip':flowModal==='addPlace'?'Add a place':flowModal==='how'?'How Sidequest works':flowModal==='access'?'Pick your pace':flowModal==='expenseSummary'?'Trip cost summary':flowModal==='placeDetail'?(selectedPlace?.name||'Place details'):'Group discussion'}</h2><p className="panel-subtitle">{flowModal==='createTrip'?'Give your group a name and a first destination.':flowModal==='addPlace'?'Save a place for the group to explore.':flowModal==='joinTrip'?'Paste the invite link or code. You can join as a guest and register later.':flowModal==='access'?'Simple plans for spontaneous weekends.':flowModal==='expenseSummary'?'Everyone’s share, without the spreadsheet.':'Make the plan together, one small step at a time.'}</p></div><button className="icon-button" aria-label="Close" onClick={()=>setFlowModal('')}><X/></button></div>
      {flowModal==='createTrip'?<form onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{const r=await api('/trips',{method:'POST',body:{name:f.get('name'),destination:f.get('destination'),startDate:f.get('startDate'),days:f.get('days')}});acceptTripResponse(r);resetExpenseFilters();setSelectedPlanDay(1);setSelectedPlace(null);setFlowModal('');go('plan');flash('Trip created. Invite code: '+r.trip.invite_code)}catch(error){flash(error.message)}}}><label>Trip name<input name="name" value={tripName} onChange={e=>setTripName(e.target.value)} required/></label><label>Destination<input name="destination" required maxLength="100" placeholder="City or place you want to explore"/></label><div className="form-pair"><label>Start date<input name="startDate" type="date" defaultValue={new Date(Date.now()+7*86400000).toISOString().slice(0,10)}/></label><label>Trip length in days<input name="days" type="number" min="1" max="9999" defaultValue="1"/></label></div><div className="modal-actions"><button className="button secondary" type="button" onClick={()=>setFlowModal('')}>Cancel</button><button className="button primary" type="submit">Create trip <ArrowUpRight size={16}/></button></div></form>:flowModal==='joinTrip'?<form onSubmit={async e=>{e.preventDefault();let code=new FormData(e.currentTarget).get('code').trim();if(code.includes('/')||code.includes('?')){try{code=new URL(code,window.location.origin).searchParams.get('invite')||code}catch{}}try{const r=await api('/join',{method:'POST',body:{code}});acceptTripResponse(r);resetExpenseFilters();setSelectedPlanDay(1);setSelectedPlace(null);setFlowModal('');go('plan');flash('You joined '+r.trip.name)}catch(error){flash(error.message)}}}><label>Invite code or link<input name="code" required placeholder="Paste your trip invite"/></label><div className="modal-actions"><button className="button secondary" type="button" onClick={()=>setFlowModal('')}>Cancel</button><button className="button primary" type="submit">Join trip <ArrowUpRight size={16}/></button></div></form>:flowModal==='addPlace'?<form onSubmit={addPlaceWithPhoto}><label>Place name<input name="place" required placeholder="e.g. Kok-Tobe"/></label><label>Note for the group<input name="note" placeholder="What should everyone know?"/></label><label>Add a photo<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" /></label><div className="form-pair"><label>Start time<input name="time" type="time" defaultValue={selectedPlanDay>1?'10:00':'09:00'} required/></label><label>Category<select name="category"><option>Food & drink</option><option>Culture</option><option>Nature</option><option>Nightlife</option></select></label><label>Estimated group cost (₸)<input name="cost" type="number" min="0" placeholder="0"/></label></div><div className="modal-actions"><button className="button secondary" type="button" onClick={()=>setFlowModal('')}>Cancel</button><button className="button primary" type="submit">Add to plan <Plus size={16}/></button></div></form>:flowModal==='how'?<div className="how-steps"><p><b>01 · Add places</b><span>Collect the spots everyone wants to visit.</span></p><p><b>02 · Vote together</b><span>Choose the group’s favorites without endless chat.</span></p><p><b>03 · Follow the plan</b><span>See the route, time and shared costs in one place.</span></p><button className="button primary" onClick={startTrip}>Start a trip <ArrowRight size={16}/></button></div>:flowModal==='access'?<div className="how-steps"><p><b>Plans are coming soon</b><span>Trip planning is available here. Payments and advertising will be connected before a public launch.</span></p><button className="button primary" onClick={()=>{setFlowModal('');go('trips')}}>Explore your trips <ArrowRight size={16}/></button></div>:flowModal==='expenseSummary'?<div className="summary-modal"><div className="summary-total"><span>Recorded spending</span><b>{money(total)}</b></div>{people.map(p=><div key={p.name}><span>{p.name} paid</span><b>{money(expensesInPeriod.filter(e=>e.person===p.name).reduce((n,e)=>n+Number(e.amount),0))}</b></div>)}<button className="button primary" onClick={exportSummary}><Download size={16}/> Download expense summary</button></div>:flowModal==='placeDetail'?<div className="how-steps"><p><b>{selectedPlace?.time||'Time not set'} · {selectedPlace?.category||'Place'}</b><span>{selectedPlace?.note||'Your group has added this place to the itinerary.'}</span></p><p><b>Estimated group cost</b><span>{Number(selectedPlace?.cost||0).toLocaleString()} ₸ for this place, split across {people.length} trip members</span></p><button className="button primary" onClick={()=>{setFlowModal('');go('vote')}}>Vote on this place <ArrowRight size={16}/></button></div>:<div className="how-steps"><label>Message the group<input id="discussion-message" placeholder="Share what you think…"/></label>{(activeTrip?.comments||[]).map(c=><p key={c.id}><b>{c.person}</b><span>{c.message}</span></p>)}<button className="button primary" onClick={async()=>{const input=document.getElementById('discussion-message');try{const r=await api(`/trips/${activeTripId}/comments`,{method:'POST',body:{message:input.value}});acceptTripResponse(r);setFlowModal('');flash('Message saved to the trip.')}catch(error){flash(error.message)}}}>Post message <ArrowRight size={16}/></button></div>}</section></div>}
    {flowModal==='editTrip'&&<div className="modal-backdrop" onClick={()=>setFlowModal('')}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="edit-trip-title" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">{activeTrip?.name||'YOUR TRIP'}</span><h2 id="edit-trip-title">Edit trip</h2><p className="panel-subtitle">Update the trip details and planned duration.</p></div><button className="icon-button" aria-label="Close" onClick={()=>setFlowModal('')}><X/></button></div><form onSubmit={async e=>{e.preventDefault();const f=new FormData(e.currentTarget);const saved=await saveTripChanges({name:f.get('name'),destination:f.get('destination'),startDate:f.get('startDate'),days:Number(f.get('days'))});if(saved){setFlowModal('');flash('Trip details updated.')}}}><label>Trip name<input name="name" defaultValue={activeTrip?.name} required maxLength="100"/></label><label>Destination<input name="destination" defaultValue={activeTrip?.destination} required maxLength="100"/></label><div className="form-pair"><label>Start date<input name="startDate" type="date" defaultValue={activeTrip?.start_date} required/></label><label>Trip length in days<input name="days" type="number" min="1" max="9999" defaultValue={activeTrip?.days} required/></label></div><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setFlowModal('')}>Cancel</button><button className="button primary" type="submit">Save trip</button></div></form></section></div>}
    {flowModal==='editPlace'&&<div className="modal-backdrop" onClick={()=>setFlowModal('')}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="edit-place-title" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">EDIT ITINERARY</span><h2 id="edit-place-title">{selectedPlace?.name||'Edit stop'}</h2><p className="panel-subtitle">Change the place, timing, day, notes, cost, or photo.</p></div><button className="icon-button" aria-label="Close" onClick={()=>setFlowModal('')}><X/></button></div><form onSubmit={savePlaceChanges}><label>Place name<input name="name" defaultValue={selectedPlace?.name} required maxLength="120"/></label><label>Note for the group<input name="note" defaultValue={selectedPlace?.note||''} maxLength="500"/></label><div className="form-pair"><label>Start time<input name="time" type="time" defaultValue={selectedPlace?.time||'09:00'} required/></label><label>Trip day<select name="day" defaultValue={selectedPlace?.day||1}>{Array.from({length:Math.max(1,Number(activeTrip?.days)||1)},(_,i)=><option key={i+1} value={i+1}>Day {i+1}</option>)}</select></label><label>Category<input name="category" defaultValue={selectedPlace?.category||'Food & drink'} required maxLength="40"/></label><label>Estimated group cost (₸)<input name="cost" type="number" min="0" max="100000000" defaultValue={selectedPlace?.cost||0}/></label></div><label>Add or replace photo<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"/></label><small className="file-hint">JPG, PNG, or WebP · maximum 4 MB</small>{selectedPlace?.photo_url&&<button type="button" className="button secondary remove-photo" onClick={()=>clearPlacePhoto(selectedPlace)}>Remove uploaded photo</button>}<div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setFlowModal('')}>Cancel</button><button className="button primary" type="submit">Save stop</button></div></form></section></div>}
    {flowModal==='changePhoto'&&<div className="modal-backdrop" onClick={()=>setFlowModal('')}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="change-photo-title" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">{activeTrip?.name||'YOUR TRIP'}</span><h2 id="change-photo-title">Choose a trip photo</h2><p className="panel-subtitle">Pick a gallery image or upload your own. New trips get a random photo.</p></div><button className="icon-button" aria-label="Close" onClick={()=>setFlowModal('')}><X/></button></div><label className="upload-photo-input">Upload a photo from your device<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.target.files?.[0];if(file)uploadTripPhoto(file);e.target.value='';}}/><small>JPG, PNG, or WebP · maximum 4 MB</small></label><div className="trip-photo-options">{tripPhotos.map(photo=><button type="button" className={photo.id===activeTrip?.cover&&!activeTrip?.photo_url?'selected':''} key={photo.id} onClick={async()=>{if(await saveTripChanges({cover:photo.id,clearPhoto:true})){setFlowModal('');flash('Trip photo updated.')}}}><img src={photo.url} alt="" referrerPolicy="no-referrer"/><span>{photo.name}</span></button>)}</div></section></div>}
    {flowModal==='editRoute'&&selectedRoute&&<div className="modal-backdrop" onClick={()=>setFlowModal('')}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="edit-route-title" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">DAY {selectedRoute.from.day} · DRIVING ROUTE</span><h2 id="edit-route-title">{selectedRoute.from.name} → {selectedRoute.to.name}</h2><p className="panel-subtitle">OpenStreetMap provides a suggested time. Adjust it to match your group’s plan.</p></div><button className="icon-button" aria-label="Close" onClick={()=>setFlowModal('')}><X/></button></div>{routeLoading&&<p className="route-estimate-message">Getting a driving-time estimate from the map…</p>}{routeEstimate&&<p className="route-estimate-message">Map estimate: {routeEstimate.minutes} min · {(routeEstimate.distance_meters/1000).toFixed(1)} km</p>}{routeEstimateError&&<p className="route-estimate-error">{routeEstimateError} You can still enter the time manually.</p>}<form onSubmit={saveRoute}><label>Travel time (minutes)<input name="travelMinutes" type="number" min="1" max="1440" value={routeMinutes} onChange={e=>setRouteMinutes(e.target.value)} required/></label><div className="modal-actions"><button type="button" className="button secondary" onClick={()=>setFlowModal('')}>Cancel</button><button className="button primary" type="submit">Save route</button></div></form></section></div>}
    {flowModal==='accountSettings'&&<div className="modal-backdrop" onClick={()=>setFlowModal('')}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="account-settings-title" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">YOUR ACCOUNT</span><h2 id="account-settings-title">Account settings</h2><p className="panel-subtitle">Update your profile and sign-in details.</p></div><button className="icon-button" aria-label="Close" onClick={()=>setFlowModal('')}><X/></button></div>{accountError&&<div className="auth-error" role="alert">{accountError}</div>}<form onSubmit={saveAccountSettings}><label>Your name<input name="name" defaultValue={account.name} autoComplete="name" minLength="2" maxLength="80" required/></label><label>Email address<input name="email" type="email" defaultValue={account.email} autoComplete="email" maxLength="254" required/></label><label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required/></label><label>New password <span className="optional">(leave blank to keep current)</span><input name="newPassword" type="password" autoComplete="new-password" minLength="12" maxLength="128" placeholder="At least 12 characters"/></label><small className="file-hint">Your current password is required to save changes. Changing your email or password signs out other sessions.</small><div className="modal-actions"><button type="button" className="button danger" onClick={signOut}>Sign out</button><button type="button" className="button secondary" onClick={()=>setFlowModal('')}>Cancel</button><button className="button primary" type="submit" disabled={accountBusy}>{accountBusy?'Saving…':'Save changes'}</button></div></form></section></div>}
  </div>;
}

createRoot(document.getElementById('root')).render(<App/>);
